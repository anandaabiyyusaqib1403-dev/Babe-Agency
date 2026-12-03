import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createECDH } from "node:crypto";
import { test } from "node:test";
import { checkWebPushConfiguration, safeCheckReport } from "./check-web-push-config.mjs";
import {
  createValidatedWorkerClient,
  loadStagingWorkerEnvironment,
  validateWorkerEnvironment,
  WorkerEnvironmentError,
} from "./worker-environment.mjs";

function fixture(overrides = {}) {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const publicKey = ecdh.getPublicKey().toString("base64url");
  const privateKey = ecdh.getPrivateKey().toString("base64url");
  return {
    SUPABASE_URL: "https://akccoktxlrgqixtmqamd.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "test-service-role-secret-do-not-print",
    NEXT_PUBLIC_APP_URL: "https://staging.babe-agency.test",
    WEB_PUSH_VAPID_PUBLIC_KEY: publicKey,
    WEB_PUSH_VAPID_PRIVATE_KEY: privateKey,
    WEB_PUSH_SUBJECT: "mailto:staging@example.invalid",
    NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY: publicKey,
    ...overrides,
  };
}

function envText(values) {
  return Object.entries(values).map(([key, value]) => `${key}=${value}`).join("\n");
}

function assertCode(code, action) {
  assert.throws(action, error => error instanceof WorkerEnvironmentError && error.code === code);
}

test("requires an explicit worker environment", () => {
  assertCode("worker_environment_required_set_babe_worker_env_to_staging", () => validateWorkerEnvironment(undefined, fixture()));
});

test("rejects unknown and production environment selections", () => {
  assertCode("worker_environment_rejected_only_staging_is_allowed", () => validateWorkerEnvironment("development", fixture()));
  assertCode("worker_environment_rejected_only_staging_is_allowed", () => validateWorkerEnvironment("production", fixture()));
});

test("rejects the production project even when staging was selected", () => {
  assertCode("production_supabase_project_rejected", () => validateWorkerEnvironment("staging", fixture({ SUPABASE_URL: "https://mmtymicfcqirppfpljnp.supabase.co" })));
});

test("accepts only the verified staging project", () => {
  const result = validateWorkerEnvironment("staging", fixture());
  assert.equal(result.projectRef, "akccoktxlrgqixtmqamd");
  assert.equal(result.environment, "staging");
  assert.equal(result.checks.vapidKeyPairValid, true);
});

test("rejects invalid and unapproved Supabase URLs", () => {
  assertCode("invalid_supabase_url", () => validateWorkerEnvironment("staging", fixture({ SUPABASE_URL: "not-a-url" })));
  assertCode("unapproved_supabase_project_rejected", () => validateWorkerEnvironment("staging", fixture({ SUPABASE_URL: "https://otherproject.supabase.co" })));
});

test("rejects missing service-role and VAPID configuration", () => {
  assertCode("missing_or_placeholder_supabase_service_role_key", () => validateWorkerEnvironment("staging", fixture({ SUPABASE_SERVICE_ROLE_KEY: "" })));
  assertCode("missing_or_placeholder_web_push_vapid_private_key", () => validateWorkerEnvironment("staging", fixture({ WEB_PUSH_VAPID_PRIVATE_KEY: "" })));
});

test("validates the project and secrets before a Supabase client can be created", () => {
  let calls = 0;
  const createClient = () => { calls++; return {}; };
  assertCode("production_supabase_project_rejected", () => createValidatedWorkerClient({
    selection: "staging",
    contents: envText(fixture({ SUPABASE_URL: "https://mmtymicfcqirppfpljnp.supabase.co" })),
    createClient,
  }));
  assert.equal(calls, 0);
  const result = createValidatedWorkerClient({ selection: "staging", contents: envText(fixture()), createClient });
  assert.equal(result.projectRef, "akccoktxlrgqixtmqamd");
  assert.equal(calls, 1);
});

test("worker environment loader ignores ambient Supabase variables and requires the staging file", () => {
  const previousUrl = process.env.SUPABASE_URL;
  const previousKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_URL = "https://mmtymicfcqirppfpljnp.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "ambient-production-secret-do-not-print";
  try {
    const result = loadStagingWorkerEnvironment({ selection: "staging", contents: envText(fixture()) });
    assert.equal(result.projectRef, "akccoktxlrgqixtmqamd");
    assert.equal(result.config.SUPABASE_SERVICE_ROLE_KEY, "test-service-role-secret-do-not-print");
    assertCode("staging_configuration_unavailable_create_env_staging_local", () => loadStagingWorkerEnvironment({
      selection: "staging",
      cwd: "C:\\path-that-does-not-exist",
    }));
  } finally {
    if (previousUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = previousKey;
  }
});

test("configuration checker has no network path and never prints secrets", async () => {
  const values = fixture();
  const previousFetch = globalThis.fetch;
  let networkCalls = 0;
  globalThis.fetch = async () => { networkCalls++; throw new Error("network_forbidden"); };
  try {
    const validated = checkWebPushConfiguration({ selection: "staging", contents: envText(values) });
    const safeOutput = safeCheckReport(validated).join("\n");
    assert.equal(networkCalls, 0);
    assert.equal(safeOutput.includes(values.SUPABASE_SERVICE_ROLE_KEY), false);
    assert.equal(safeOutput.includes(values.WEB_PUSH_VAPID_PRIVATE_KEY), false);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("worker entry rejects a missing environment before startup", () => {
  const child = spawnSync(process.execPath, ["scripts/background-worker.mjs"], {
    cwd: process.cwd(),
    env: {
      PATH: process.env.PATH ?? "",
      SystemRoot: process.env.SystemRoot ?? "",
      BABE_WORKER_ENV: "",
      NODE_ENV: "production",
      SUPABASE_URL: "https://mmtymicfcqirppfpljnp.supabase.co",
      NEXT_PUBLIC_SUPABASE_URL: "https://mmtymicfcqirppfpljnp.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "production-secret-do-not-print",
    },
    encoding: "utf8",
  });
  assert.notEqual(child.status, 0);
  assert.match(child.stderr, /worker_environment_required/);
  assert.doesNotMatch(child.stdout + child.stderr, /worker_started|production-secret-do-not-print/);
});

test("checker rejects missing selection without loading inherited Production settings", () => {
  const child = spawnSync(process.execPath, ["scripts/check-web-push-config.mjs"], {
    cwd: process.cwd(),
    env: {
      PATH: process.env.PATH ?? "",
      SystemRoot: process.env.SystemRoot ?? "",
      NODE_ENV: "production",
      SUPABASE_URL: "https://mmtymicfcqirppfpljnp.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "production-secret-do-not-print",
    },
    encoding: "utf8",
  });
  assert.notEqual(child.status, 0);
  assert.match(child.stderr, /worker_environment_required/);
  assert.doesNotMatch(child.stdout + child.stderr, /production-secret-do-not-print|mmtymicfcqirppfpljnp/);
});
