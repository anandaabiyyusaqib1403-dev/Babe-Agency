import assert from "node:assert/strict";
import { unzipSync, strFromU8 } from "fflate";
import { createReportExport } from "../src/lib/report-exports.mjs";

const periodStart = "2026-11-01";
const periodEnd = "2026-11-30";
const monthlySnapshot = {
  reportType: "monthly",
  period_type: "monthly",
  client: { brand_name: "Client Alpha" },
  period: { start: periodStart, end: periodEnd },
  narrative: { work_summary: "Monthly activity", evaluation: "On track", challenges: "", next_plan: "Continue" },
  report_details: {
    report_title: "November activity report",
    executive_summary: "Actual month summary",
    achievements: "Completed client review",
    challenges: "Late approval",
    next_plan: "Confirm the schedule",
  },
  contents: [],
  schedules: [],
  tasks: [],
  work_tasks: [],
  projects: [],
};
const metadata = {
  reportType: "monthly",
  periodType: "monthly",
  periodStart,
  periodEnd,
  client: "Client Alpha",
  generatedAt: "2026-12-01T04:00:00.000Z",
  preparedBy: "Agency Member",
  snapshot: monthlySnapshot,
};
const monthlyColumns = ["Date", "Client", "Activity", "Category", "PIC", "Collaborators", "Status", "Description"];

function parseCsv(input) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let index = input.charCodeAt(0) === 0xFEFF ? 1 : 0; index < input.length; index += 1) {
    const character = input[index];
    if (quoted) {
      if (character === '"' && input[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (character === '"') quoted = false;
      else cell += character;
    } else if (character === '"') quoted = true;
    else if (character === ",") {
      row.push(cell);
      cell = "";
    } else if (character === "\n") {
      row.push(cell.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      cell = "";
    } else cell += character;
  }
  if (cell || row.length) {
    row.push(cell.replace(/\r$/, ""));
    rows.push(row);
  }
  return rows;
}

function decodeXml(value) {
  return value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}

function worksheetRows(xml) {
  return [...xml.matchAll(/<row r="\d+"[^>]*>([\s\S]*?)<\/row>/g)].map(([, row]) => {
    const values = [];
    for (const [, cell] of row.matchAll(/<c\b[^>]*>([\s\S]*?)<\/c>/g)) {
      const value = cell.match(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/)?.[1]
        ?? cell.match(/<v>([\s\S]*?)<\/v>/)?.[1]
        ?? "";
      values.push(decodeXml(value));
    }
    return values;
  });
}

function exportMonthly(snapshot = monthlySnapshot, generatedAt = metadata.generatedAt) {
  const options = { ...metadata, generatedAt, snapshot };
  const csv = createReportExport({ ...options, format: "csv" });
  const xlsx = createReportExport({ ...options, format: "xlsx" });
  return { csv, xlsx, csvRows: parseCsv(csv.body), workbook: unzipSync(xlsx.body) };
}

function activityRowsFromCsv(rows) {
  const header = rows.findIndex(row => row.join("|") === monthlyColumns.join("|"));
  assert.notEqual(header, -1, "Monthly Activity header is present");
  return rows.slice(header + 1).filter(row => row.some(Boolean));
}

function metricMap(rows, sectionHeader) {
  const header = rows.findIndex(row => row[0] === sectionHeader);
  assert.notEqual(header, -1, `${sectionHeader} section is present`);
  const result = new Map();
  for (const row of rows.slice(header + 1)) {
    if (!row[0]) break;
    result.set(row[0], row[1]);
  }
  return result;
}

const emptyExport = exportMonthly();
const emptyActivityRows = activityRowsFromCsv(emptyExport.csvRows);
const emptyExecutiveRows = worksheetRows(strFromU8(emptyExport.workbook["xl/worksheets/sheet1.xml"]));
const emptyMetrics = metricMap(emptyExecutiveRows, "Executive Summary");
const emptyBreakdown = worksheetRows(strFromU8(emptyExport.workbook["xl/worksheets/sheet3.xml"]));

assert.equal(emptyExport.csv.extension, "csv");
assert.equal(emptyExport.csv.body.charCodeAt(0), 0xFEFF);
assert.ok(emptyExport.csvRows.every(row => row.length === monthlyColumns.length));
assert.ok(emptyExport.csvRows.some(row => row[0] === "Tanggal laporan dibuat"));
assert.deepEqual(emptyExport.csvRows.find(row => row[0] === "Monthly Activity"), ["Monthly Activity", "", "", "", "", "", "", ""]);
assert.equal(emptyActivityRows.length, 0);
assert.equal(emptyMetrics.get("Total clients"), "1");
assert.equal(emptyMetrics.get("Total activities"), "0");
assert.equal(emptyMetrics.get("Content production"), "0");
assert.equal(emptyMetrics.get("Total publications"), "0");
assert.equal(emptyMetrics.get("Approval pending"), "Not available in the finalized snapshot");
assert.equal(emptyBreakdown[1][0], "Client Alpha");
assert.deepEqual(emptyBreakdown[1].slice(1), ["0", "0", "0", "0", "0", "0"]);
assert.match(strFromU8(emptyExport.workbook["xl/workbook.xml"]), /Executive Summary/);
assert.match(strFromU8(emptyExport.workbook["xl/workbook.xml"]), /Monthly Activity/);
assert.match(strFromU8(emptyExport.workbook["xl/workbook.xml"]), /Client Breakdown/);
assert.doesNotMatch(strFromU8(emptyExport.workbook["xl/workbook.xml"]), /Team Performance/);

const populatedSnapshot = {
  ...monthlySnapshot,
  contents: [
    { id: "c1", title: "Completed content", content_type: "Post", status: "completed", created_at: "2026-10-31T17:00:00.000Z" },
    { id: "c1", title: "Duplicate content row", content_type: "Post", status: "completed", created_at: "2026-10-31T17:00:00.000Z" },
    { id: "c2", title: "Last day content", content_type: "Story", status: "in_production", created_at: "2026-11-30T16:59:59.000Z" },
    { id: "c3", title: "Outside period", status: "published", created_at: "2026-11-30T17:00:00.000Z" },
  ],
  schedules: [
    { id: "s1", content_id: "c1", platform: "Instagram", status: "published", published_at: "2026-11-30T16:59:59.000Z" },
    { id: "s2", content_id: "c1", platform: "TikTok", status: "published", published_at: "2026-11-29T04:00:00.000Z" },
  ],
  tasks: [
    { id: "t1", title: "Completed task", status: "done", due_date: "2026-11-30", completed_at: "2026-11-30T16:59:59.000Z" },
    { id: "t1", title: "Duplicate task row", status: "done", due_date: "2026-11-30", completed_at: "2026-11-30T16:59:59.000Z" },
    { id: "t2", title: "Open task", status: "todo", due_date: "2026-11-02", completed_at: null },
  ],
  work_tasks: [
    { id: "t2", title: "Planner task", status: "review", due_date: "2026-11-02", description: "Source description", assigned_to: "member-001" },
  ],
  projects: [
    { id: "p1", name: "Brand refresh", description: "Project overview", starts_on: "2026-10-25", ends_on: "2026-11-15" },
    { id: "p2", name: "December project", starts_on: "2026-12-01", ends_on: "2026-12-10" },
  ],
};

const populated = exportMonthly(populatedSnapshot, "2026-12-02T03:00:00.000Z");
const populatedCsvActivities = activityRowsFromCsv(populated.csvRows);
const populatedSheetActivities = worksheetRows(strFromU8(populated.workbook["xl/worksheets/sheet2.xml"])).slice(1);
const populatedMetrics = metricMap(worksheetRows(strFromU8(populated.workbook["xl/worksheets/sheet1.xml"])), "Executive Summary");
assert.deepEqual(populatedSheetActivities, populatedCsvActivities);
assert.equal(populatedCsvActivities.length, 8);
assert.equal(populatedMetrics.get("Total activities"), "8");
assert.equal(populatedMetrics.get("Completed activities"), "4");
assert.equal(populatedMetrics.get("Pending activities"), "3");
assert.equal(populatedMetrics.get("Unclassified activities"), "1");
assert.equal(populatedMetrics.get("Total tasks"), "3");
assert.equal(populatedMetrics.get("Content production"), "2");
assert.equal(populatedMetrics.get("Total publications"), "2");
assert.equal(populatedMetrics.get("Published content"), "1");
assert.equal(populatedMetrics.get("Project overview"), "1: Brand refresh");
assert.equal(populatedCsvActivities.filter(row => row[2] === "Duplicate content row").length, 0);
assert.equal(populatedCsvActivities.filter(row => row[2] === "Outside period").length, 0);
assert.ok(populatedCsvActivities.some(row => row[0] === "25 Okt 2026 – 15 Nov 2026" && row[3] === "Project"));

const openPeriodSnapshot = {
  ...monthlySnapshot,
  contents: [
    { id: "c1", title: "Future content", status: "in_production", created_at: "2026-11-20T03:00:00.000Z" },
    { id: "c2", title: "Same day after generation", status: "approved", created_at: "2026-11-10T09:00:00.000Z" },
    { id: "c3", title: "Actual content", status: "completed", created_at: "2026-11-08T03:00:00.000Z" },
  ],
  schedules: [
    { id: "s1", content_id: "c1", platform: "Instagram", status: "published", published_at: "2026-11-21T03:00:00.000Z" },
    { id: "s2", content_id: "c2", platform: "TikTok", status: "scheduled", scheduled_at: "2026-11-08T03:00:00.000Z" },
  ],
  tasks: [
    { id: "t1", title: "Future task", status: "todo", due_date: "2026-11-30", completed_at: null },
    { id: "t2", title: "Actual task", status: "done", due_date: "2026-11-09", completed_at: "2026-11-09T03:00:00.000Z" },
  ],
  work_tasks: [],
  projects: [{ id: "p1", name: "Upcoming project", starts_on: "2026-11-20", ends_on: "2026-11-28" }],
};
const openPeriod = exportMonthly(openPeriodSnapshot, "2026-11-10T08:00:00.000Z");
const openActivities = activityRowsFromCsv(openPeriod.csvRows);
const openExecutiveRows = worksheetRows(strFromU8(openPeriod.workbook["xl/worksheets/sheet1.xml"]));
const openInfo = metricMap(openExecutiveRows, "Report information");
const openMetrics = metricMap(openExecutiveRows, "Executive Summary");
assert.match(openInfo.get("Period status"), /In progress/);
assert.match(openInfo.get("Generated date"), /10 Nov 2026/);
assert.match(openPeriod.csvRows.find(row => row[0] === "Period status")[1], /In progress/);
assert.match(openPeriod.csvRows.find(row => row[0] === "Tanggal laporan dibuat")[1], /10 Nov 2026/);
assert.equal(openMetrics.get("Total activities"), "8");
assert.equal(openMetrics.get("Completed activities"), "2");
assert.equal(openMetrics.get("Pending activities"), "5");
assert.equal(openMetrics.get("Upcoming activities"), "5");
assert.ok(openActivities.filter(row => row[6].startsWith("Upcoming ·")).length === 5);
assert.ok(openActivities.some(row => row[2] === "Future content" && row[6] === "Upcoming · in_production"));
assert.ok(openActivities.some(row => row[2] === "Instagram" || row[2] === "Future content · Instagram"));
assert.ok(openActivities.some(row => row[2] === "Future task" && row[6] === "Upcoming · todo"));

const specialSnapshot = {
  ...monthlySnapshot,
  work_tasks: [{
    id: "special",
    title: "Title, with comma",
    status: "todo",
    due_date: "2026-11-12",
    description: 'First line, with "quotes"\nSecond line',
  }],
};
const special = exportMonthly(specialSnapshot);
const specialActivity = activityRowsFromCsv(special.csvRows)[0];
assert.equal(specialActivity[2], "Title, with comma");
assert.equal(specialActivity[7], 'First line, with "quotes"\nSecond line');
assert.deepEqual(worksheetRows(strFromU8(special.workbook["xl/worksheets/sheet2.xml"])).slice(1), activityRowsFromCsv(special.csvRows));

const incompleteSnapshot = { ...monthlySnapshot };
delete incompleteSnapshot.work_tasks;
const incomplete = exportMonthly(incompleteSnapshot);
const incompleteRows = worksheetRows(strFromU8(incomplete.workbook["xl/worksheets/sheet1.xml"]));
const incompleteMetrics = metricMap(incompleteRows, "Executive Summary");
const incompleteBreakdown = worksheetRows(strFromU8(incomplete.workbook["xl/worksheets/sheet3.xml"]));
assert.equal(incompleteMetrics.get("Total activities"), "Not available");
assert.equal(incompleteMetrics.get("Total tasks"), "Not available");
assert.match(incompleteMetrics.get("Data source coverage"), /Weekly Work Planner/);
assert.equal(incompleteBreakdown[1][1], "Not available");

const socialCsv = createReportExport({
  ...metadata,
  format: "csv",
  reportType: "social",
  periodType: "daily",
  periodStart: "2026-11-04",
  periodEnd: "2026-11-04",
  snapshot: {
    ...monthlySnapshot,
    reportType: "social",
    period_type: "daily",
    metrics: { reach: 120, impressions: null, interactions: 8, engagement_rate_by_reach: 6.67 },
    report_details: { target_reach: "100", target_engagement: "10" },
    items: [{ content_title: "=SUM(A1:A2)", platform: "Instagram", reach: 120, interactions: 8, engagement_rate_by_reach: 6.67 }],
  },
});
assert.match(socialCsv.body, /Laporan media sosial/);
assert.match(socialCsv.body, /6\.67%/);
assert.match(socialCsv.body, /"'\=SUM\(A1:A2\)"/);
assert.ok(parseCsv(socialCsv.body).every(row => row.length === 13));

const socialXlsx = createReportExport({
  ...metadata,
  format: "xlsx",
  reportType: "social",
  periodType: "daily",
  periodStart: "2026-11-04",
  periodEnd: "2026-11-04",
  snapshot: {
    ...monthlySnapshot,
    reportType: "social",
    period_type: "daily",
    metrics: { reach: 120, impressions: null, views: 30, interactions: 8, engagement_rate_by_reach: 6.67 },
    report_details: { target_reach: "100", target_engagement: "10" },
    items: [],
  },
});
const socialWorkbook = unzipSync(socialXlsx.body);
assert.match(strFromU8(socialWorkbook["xl/workbook.xml"]), /KPI Performance/);
assert.match(strFromU8(socialWorkbook["xl/worksheets/sheet2.xml"]), /Exceeded Target/);
assert.match(strFromU8(socialWorkbook["xl/workbook.xml"]), /Content Performance/);

const activitySheetXml = strFromU8(populated.workbook["xl/worksheets/sheet2.xml"]);
assert.match(strFromU8(populated.workbook["xl/styles.xml"]), /wrapText="1"/);
assert.match(activitySheetXml, /&amp;RPage &amp;P of &amp;N/);
assert.match(activitySheetXml, /paperSize="9" orientation="landscape"/);
assert.match(strFromU8(populated.workbook["xl/styles.xml"]), /173E31/);

console.log("Monthly report CSV/XLSX period, aggregation, source coverage, and export consistency checks passed.");
