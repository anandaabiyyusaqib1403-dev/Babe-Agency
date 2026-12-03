import assert from "node:assert/strict";
import {
  currentJakartaDate,
  nextReportDate,
  reportPeriodValue,
  reportPeriodTimestamp,
  resolveReportPeriod,
} from "../src/lib/report-period.ts";

assert.deepEqual(resolveReportPeriod("daily", "2024-02-29"), {
  type: "daily", value: "2024-02-29", start: "2024-02-29", end: "2024-02-29",
});
assert.deepEqual(resolveReportPeriod("weekly", "2026-W01"), {
  type: "weekly", value: "2026-W01", start: "2025-12-29", end: "2026-01-04",
});
assert.deepEqual(resolveReportPeriod("weekly", "2026-W53"), {
  type: "weekly", value: "2026-W53", start: "2026-12-28", end: "2027-01-03",
});
assert.deepEqual(resolveReportPeriod("monthly", "2024-02"), {
  type: "monthly", value: "2024-02", start: "2024-02-01", end: "2024-02-29",
});
assert.equal(resolveReportPeriod("weekly", "2025-W53"), null);
assert.equal(resolveReportPeriod("daily", "2024-02-30"), null);
assert.equal(resolveReportPeriod("monthly", "2024-13"), null);
assert.equal(reportPeriodValue("weekly", "2025-12-29"), "2026-W01");
assert.equal(reportPeriodValue("monthly", "2024-02-29"), "2024-02");
assert.equal(nextReportDate("2024-02-29"), "2024-03-01");
assert.equal(reportPeriodTimestamp("2026-03-02"), "2026-03-02T00:00:00+07:00");
assert.equal(currentJakartaDate(new Date("2026-03-01T17:00:00.000Z")), "2026-03-02");

console.log("Report period boundaries and Asia/Jakarta date handling passed.");
