import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { beforeEach, mock, test } from "node:test";
import { createPushSubscriptionPayload } from "../src/lib/push-subscription-payload.ts";

const authenticatedUser = { id: "00000000-0000-4000-8000-000000000001" };
let activeSupabase;
const sourceDirectory = new URL("../src/", import.meta.url);

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      return nextResolve(new URL(`${specifier.slice(2)}.ts`, sourceDirectory).href, context);
    }
    return nextResolve(specifier, context);
  },
});

mock.module(new URL("../src/lib/supabase/server.ts", import.meta.url).href, {
  exports: {
    createClient: async () => activeSupabase,
  },
});
mock.module(new URL("../src/lib/push-subscription-payload.ts", import.meta.url).href, {
  exports: {
    createPushSubscriptionPayload,
  },
});

const { POST } = await import("../src/app/api/push/subscriptions/route.ts");

function createSupabaseMock({
  user = authenticatedUser,
  subscriptionResult = { error: null },
  preferenceResult = { error: null },
} = {}) {
  const calls = { from: [], upserts: [] };
  const supabase = {
    auth: {
      async getUser() {
        return { data: { user } };
      },
    },
    from(table) {
      calls.from.push(table);
      return {
        async upsert(payload, options) {
          calls.upserts.push({ table, payload, options });
          return table === "push_subscriptions" ? subscriptionResult : preferenceResult;
        },
      };
    },
  };
  return { supabase, calls };
}

function validPayload(overrides = {}) {
  return {
    endpoint: "https://push.example/subscription",
    keys: {
      p256dh: "p256dh-key-with-valid-schema-length",
      auth: "auth-key-valid",
    },
    ...overrides,
  };
}

function post(payload) {
  return POST(new Request("http://localhost/api/push/subscriptions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }));
}

beforeEach(() => {
  activeSupabase = createSupabaseMock().supabase;
});

test("rejects unauthenticated requests without any database operation", async () => {
  const mockClient = createSupabaseMock({ user: null });
  activeSupabase = mockClient.supabase;

  const response = await post(validPayload());

  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "unauthorized" });
  assert.deepEqual(mockClient.calls.from, []);
  assert.deepEqual(mockClient.calls.upserts, []);
});

test("rejects invalid subscription payloads before database writes", async () => {
  const invalidPayloads = [
    validPayload({ endpoint: "http://push.example/subscription" }),
    validPayload({ endpoint: "" }),
    validPayload({ endpoint: `https://push.example/${"a".repeat(2050)}` }),
    validPayload({ keys: { p256dh: "", auth: "auth-key-valid" } }),
    validPayload({ keys: { p256dh: "p256dh-key-with-valid-schema-length", auth: "short" } }),
  ];

  for (const payload of invalidPayloads) {
    const mockClient = createSupabaseMock();
    activeSupabase = mockClient.supabase;

    const response = await post(payload);

    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "invalid_subscription" });
    assert.deepEqual(mockClient.calls.from, []);
    assert.deepEqual(mockClient.calls.upserts, []);
  }
});

test("persists a valid subscription and enables preferences with only allowed subscription columns", async () => {
  const mockClient = createSupabaseMock();
  activeSupabase = mockClient.supabase;

  const response = await post(validPayload());

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.deepEqual(mockClient.calls.upserts, [
    {
      table: "push_subscriptions",
      payload: {
        member_id: authenticatedUser.id,
        endpoint: "https://push.example/subscription",
        p256dh: "p256dh-key-with-valid-schema-length",
        auth: "auth-key-valid",
      },
      options: { onConflict: "endpoint" },
    },
    {
      table: "notification_preferences",
      payload: { member_id: authenticatedUser.id, push_enabled: true },
      options: { onConflict: "member_id" },
    },
  ]);
  assert.equal("updated_at" in mockClient.calls.upserts[0].payload, false);
});

test("uses the authenticated user id instead of a member_id supplied in the request", async () => {
  const mockClient = createSupabaseMock();
  activeSupabase = mockClient.supabase;

  const response = await post(validPayload({
    member_id: "00000000-0000-4000-8000-000000000099",
  }));

  assert.equal(response.status, 200);
  assert.equal(mockClient.calls.upserts[0].payload.member_id, authenticatedUser.id);
  assert.notEqual(
    mockClient.calls.upserts[0].payload.member_id,
    "00000000-0000-4000-8000-000000000099",
  );
});

test("returns a safe error and skips preferences when subscription persistence fails", async () => {
  const mockClient = createSupabaseMock({
    subscriptionResult: {
      error: { code: "42501", message: "private database diagnostic and endpoint data" },
    },
  });
  activeSupabase = mockClient.supabase;
  const errorCalls = [];
  const log = mock.method(console, "error", (...args) => errorCalls.push(args));

  try {
    const response = await post(validPayload());

    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: "subscription_save_failed" });
    assert.deepEqual(mockClient.calls.from, ["push_subscriptions"]);
    assert.equal(mockClient.calls.upserts.length, 1);
    assert.equal(errorCalls.length, 1);
    assert.match(errorCalls[0][0], /push_subscription_save_failed/);
    assert.match(errorCalls[0][0], /42501/);
    assert.doesNotMatch(errorCalls[0][0], /private database diagnostic|endpoint data/);
  } finally {
    log.mock.restore();
  }
});

test("returns a safe error when saving preferences fails after saving the subscription", async () => {
  const mockClient = createSupabaseMock({
    preferenceResult: {
      error: { code: "42501", message: "private preference diagnostic" },
    },
  });
  activeSupabase = mockClient.supabase;
  const errorCalls = [];
  const log = mock.method(console, "error", (...args) => errorCalls.push(args));

  try {
    const response = await post(validPayload());

    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: "preference_save_failed" });
    assert.deepEqual(mockClient.calls.from, ["push_subscriptions", "notification_preferences"]);
    assert.equal(mockClient.calls.upserts.length, 2);
    assert.equal(errorCalls.length, 1);
    assert.match(errorCalls[0][0], /push_subscription_preference_save_failed/);
    assert.match(errorCalls[0][0], /42501/);
    assert.doesNotMatch(errorCalls[0][0], /private preference diagnostic/);
  } finally {
    log.mock.restore();
  }
});
