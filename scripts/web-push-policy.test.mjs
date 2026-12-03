import assert from "node:assert/strict";
import { test } from "node:test";

import { isPushDeliveryEnabled } from "../src/lib/web-push-policy.mjs";

const enabledPreferences = {
  push_enabled: true,
  approval_updates: true,
  task_assignment: true,
  task_status_updates: true,
  collaborator_updates: true,
  deadline_reminders: true,
  push_high_priority: true,
  push_normal_priority: true,
  push_low_priority: true,
  category_invoice: true,
  category_purchase_order: true,
  category_sales: true,
  category_inventory: true,
  category_system: true,
  category_announcements: true,
};

test("unknown categories fail closed", () => {
  assert.equal(isPushDeliveryEnabled(enabledPreferences, "unknown", "normal"), false);
});

test("unknown priorities fail closed", () => {
  assert.equal(isPushDeliveryEnabled(enabledPreferences, "system", "unknown"), false);
});

test("missing preferences fail closed", () => {
  assert.equal(isPushDeliveryEnabled(null, "system", "normal"), false);
});

test("disabled category fail closed", () => {
  assert.equal(isPushDeliveryEnabled({ ...enabledPreferences, category_system: false }, "system", "normal"), false);
});

test("disabled priority fail closed", () => {
  assert.equal(isPushDeliveryEnabled({ ...enabledPreferences, push_normal_priority: false }, "system", "normal"), false);
});

test("supported enabled task category is allowed", () => {
  assert.equal(isPushDeliveryEnabled(enabledPreferences, "task", "normal"), true);
});
