import test from "node:test";
import assert from "node:assert/strict";
import { formatPlannerSchedule, getPlannerWeekNumber, getPlannerWeekStart, getPlannerWibDate } from "../src/lib/work-task-period.ts";

test("planner weeks begin on Monday and include dates from adjacent months", () => {
  assert.equal(getPlannerWeekStart("2026-11-01"), "2026-10-26");
  assert.equal(getPlannerWeekStart("2026-11-08"), "2026-11-02");
  assert.equal(getPlannerWeekStart("2026-11-09"), "2026-11-09");
});

test("planner week number is attributed by the due date's calendar month", () => {
  assert.equal(getPlannerWeekNumber("2026-11-01"), 1);
  assert.equal(getPlannerWeekNumber("2026-11-02"), 2);
  assert.equal(getPlannerWeekNumber("2026-11-30"), 6);
  assert.equal(getPlannerWeekNumber("2027-01-01"), 1);
});

test("planner period helpers reject malformed or impossible dates", () => {
  assert.throws(() => getPlannerWeekStart("2026-02-30"), /valid YYYY-MM-DD date/);
  assert.throws(() => getPlannerWeekNumber("not-a-date"), /valid YYYY-MM-DD date/);
});

test("production schedule display uses the Asia/Jakarta calendar date and time", () => {
  assert.equal(getPlannerWibDate("2026-11-11T18:00:00.000Z"), "2026-11-12");
  assert.equal(
    formatPlannerSchedule("2026-11-11T18:00:00.000Z", "2026-11-11T19:30:00.000Z"),
    "Nov 12, 2026, 1:00 AM – Nov 12, 2026, 2:30 AM WIB",
  );
  assert.throws(() => getPlannerWibDate("not-a-date"), /valid date and time/);
  assert.throws(() => formatPlannerSchedule("not-a-date", "2026-11-11T19:30:00.000Z"), /valid production schedule range/);
  assert.throws(() => formatPlannerSchedule("2026-11-11T19:30:00.000Z", "2026-11-11T18:00:00.000Z"), /valid production schedule range/);
});
