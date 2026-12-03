import assert from "node:assert/strict";
import test from "node:test";
import {
  formatWeeklyPlannerMonth,
  parseWeeklyPlannerMonth,
} from "../src/lib/weekly-planner-date.ts";

test("planner month labels use Indonesian and convert back to the correct month key", () => {
  const label = formatWeeklyPlannerMonth("2026-12-01");

  assert.equal(label, "Desember 2026");
  assert.equal(parseWeeklyPlannerMonth(label), "2026-12");
});

test("planner month keys preserve year boundaries", () => {
  assert.equal(parseWeeklyPlannerMonth(formatWeeklyPlannerMonth("2027-01-15")), "2027-01");
});

test("planner month parsing accepts labels already in use before localization", () => {
  assert.equal(parseWeeklyPlannerMonth("December 2026"), "2026-12");
});

test("planner month parsing rejects labels outside the supported month formats", () => {
  assert.throws(() => parseWeeklyPlannerMonth("bulan tidak dikenal 2026"), /Bulan planner tidak valid/);
});
