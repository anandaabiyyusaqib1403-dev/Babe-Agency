import assert from "node:assert/strict";
import test from "node:test";
import { createPushSubscriptionPayload } from "../src/lib/push-subscription-payload.ts";

test("upsert payload contains only columns writable by an authenticated subscription owner", () => {
  assert.deepEqual(createPushSubscriptionPayload(
    "00000000-0000-4000-8000-000000000001",
    "https://push.example/subscription",
    { p256dh: "p256dh-key", auth: "auth-key" },
  ), {
    member_id: "00000000-0000-4000-8000-000000000001",
    endpoint: "https://push.example/subscription",
    p256dh: "p256dh-key",
    auth: "auth-key",
  });
});
