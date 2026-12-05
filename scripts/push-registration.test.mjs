import assert from "node:assert/strict";
import { createECDH } from "node:crypto";
import test from "node:test";
import {
  awaitActivePushServiceWorker,
  decodeVapidPublicKey,
  getOrCreatePushSubscription,
  getPushApiFailureCode,
  getPushSubscriptionFailureCode,
  requestPushPermission,
} from "../src/lib/push-registration.ts";

function validVapidPublicKey() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return ecdh.getPublicKey().toString("base64url");
}

test("waits for the active root-scoped service worker before subscribing", async () => {
  const scope = "https://babe-agency.test/";
  const registration = { scope, active: { state: "activated" } };
  let ready = false;
  const result = await awaitActivePushServiceWorker(
    Promise.resolve().then(() => {
      ready = true;
      return registration;
    }),
    scope,
    100,
  );

  assert.equal(ready, true);
  assert.equal(result, registration);
});

test("waits for an activating Service Worker to reach the activated state", async () => {
  const scope = "https://babe-agency.test/";
  const worker = new EventTarget();
  worker.state = "activating";
  const registration = { scope, active: worker };
  setTimeout(() => {
    worker.state = "activated";
    worker.dispatchEvent(new Event("statechange"));
  }, 5);
  const result = await awaitActivePushServiceWorker(Promise.resolve(registration), scope, 100);

  assert.equal(result, registration);
  assert.equal(worker.state, "activated");
});

test("reports service-worker activation timeout and scope mismatch", async () => {
  await assert.rejects(
    awaitActivePushServiceWorker(new Promise(() => {}), "https://babe-agency.test/", 5),
    { code: "service_worker_activation_failed" },
  );
  await assert.rejects(
    awaitActivePushServiceWorker(
      Promise.resolve({ scope: "https://babe-agency.test/app/", active: {} }),
      "https://babe-agency.test/",
      100,
    ),
    { code: "service_worker_activation_failed" },
  );
});

test("validates the VAPID public key before passing it to PushManager", async () => {
  const key = new Uint8Array(await decodeVapidPublicKey(validVapidPublicKey()));
  assert.equal(key.length, 65);
  assert.equal(key[0], 4);
  await assert.rejects(decodeVapidPublicKey("not-a-vapid-key"), { code: "invalid_vapid_public_key" });
  await assert.rejects(
    decodeVapidPublicKey(Buffer.alloc(65, 1).toString("base64url")),
    { code: "invalid_vapid_public_key" },
  );
  const invalidPoint = Buffer.alloc(65);
  invalidPoint[0] = 4;
  await assert.rejects(
    decodeVapidPublicKey(invalidPoint.toString("base64url")),
    { code: "invalid_vapid_public_key" },
  );
});

test("classifies a rejected browser permission request separately from subscription failure", async () => {
  await assert.rejects(
    requestPushPermission(async () => {
      throw new Error("permission request unavailable");
    }),
    { code: "notification_permission_failed" },
  );
  assert.equal(await requestPushPermission(async () => "granted"), "granted");
});

test("reuses the existing subscription instead of creating a duplicate", async () => {
  const existing = { endpoint: "https://push.example/device" };
  let subscribeCalls = 0;
  const result = await getOrCreatePushSubscription({
    getSubscription: async () => existing,
    subscribe: async () => {
      subscribeCalls += 1;
      return { endpoint: "https://push.example/new-device" };
    },
  }, new ArrayBuffer(65));

  assert.equal(result, existing);
  assert.equal(subscribeCalls, 0);
});

test("classifies the browser push-service failure separately from other subscription failures", () => {
  assert.equal(
    getPushSubscriptionFailureCode(new Error("Registration failed - push service error")),
    "push_service_unavailable",
  );
  assert.equal(getPushSubscriptionFailureCode(new Error("InvalidStateError")), "push_subscription_failed");
});

test("distinguishes expired authentication from subscription persistence failures", () => {
  assert.equal(getPushApiFailureCode(401, "unauthorized"), "authentication_required");
  assert.equal(getPushApiFailureCode(500, "subscription_save_failed"), "subscription_persistence_failed");
  assert.equal(getPushApiFailureCode(400, "invalid_subscription"), "push_subscription_failed");
  assert.equal(getPushApiFailureCode(500, "subscription_status_unavailable", "status"), "subscription_status_unavailable");
});
