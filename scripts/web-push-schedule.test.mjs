import assert from "node:assert/strict";
import test from "node:test";
import { nextQuietEnd, quietNow, shouldDeferForQuietHours } from "../src/lib/web-push-schedule.mjs";

test("quiet hours follow the selected weekday across midnight in the account timezone", () => {
  const selectedTuesday = [2];
  assert.equal(quietNow(new Date("2026-11-11T07:30:00Z"), "America/Los_Angeles", "22:00", "07:00", selectedTuesday), true);
  assert.equal(quietNow(new Date("2026-11-11T09:00:00Z"), "America/Los_Angeles", "22:00", "07:00", selectedTuesday), true);
  assert.equal(quietNow(new Date("2026-11-12T07:00:00Z"), "America/Los_Angeles", "22:00", "07:00", selectedTuesday), false);
  assert.equal(quietNow(new Date("2026-11-11T19:00:00Z"), "America/Los_Angeles", "22:00", "07:00", selectedTuesday), false);
});

test("non-midnight quiet windows apply only to selected local weekdays", () => {
  assert.equal(quietNow(new Date("2026-11-11T06:00:00Z"), "Asia/Jakarta", "09:00", "17:00", [3]), true);
  assert.equal(quietNow(new Date("2026-11-12T09:00:00Z"), "Asia/Jakarta", "09:00", "17:00", [3]), false);
});

test("quiet-hour deferral resolves the end time across a daylight-saving transition", () => {
  const deferredTo = nextQuietEnd(new Date("2026-03-08T06:30:00Z"), "America/New_York", "03:30");
  assert.equal(deferredTo, "2026-03-08T07:30:00.000Z");
});

test("only explicitly authorized high-priority notifications bypass quiet hours", () => {
  assert.equal(shouldDeferForQuietHours("high", true, true), false);
  assert.equal(shouldDeferForQuietHours("high", false, true), true);
  assert.equal(shouldDeferForQuietHours("normal", true, true), true);
  assert.equal(shouldDeferForQuietHours("low", true, true), true);
  assert.equal(shouldDeferForQuietHours("high", true, false), false);
});
