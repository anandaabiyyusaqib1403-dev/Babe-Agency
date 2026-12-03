import { buildPresentationCsv, createBrandedWorkbook } from "./export-design.mjs";

const periodNames = { daily: "Harian", weekly: "Mingguan", monthly: "Bulanan" };
const text = value => value == null ? "" : String(value);
const monthlyColumns = ["Date", "Client", "Activity", "Category", "PIC", "Collaborators", "Status", "Description"];
const sourceDefinitions = [
  { key: "contents", label: "Content", category: "Content production" },
  { key: "schedules", label: "Publication", category: "Publication" },
  { key: "tasks", label: "Task Management", category: "Task Management" },
  { key: "work_tasks", label: "Weekly Work Planner", category: "Weekly Work Planner" },
  { key: "projects", label: "Projects", category: "Project" },
];
const completeStatuses = new Set(["completed", "done", "published"]);
const terminalStatuses = new Set(["cancelled", "canceled", "failed"]);
const openStatuses = new Set([
  "approved", "brief", "client_review", "idea", "in_progress", "in_production",
  "internal_review", "planned", "post_production", "pre_production", "production",
  "ready_to_publish", "rescheduled", "revision", "review", "scheduled", "todo",
]);
const jakartaDateParts = new Intl.DateTimeFormat("en-CA", {
  year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Jakarta",
});
const idDate = new Intl.DateTimeFormat("id-ID", {
  day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Jakarta",
});
const idDateTime = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta",
});

function toJakartaDate(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = Object.fromEntries(jakartaDateParts.formatToParts(date).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function formatDate(value) {
  const date = toJakartaDate(value);
  return date ? idDate.format(new Date(`${date}T12:00:00+07:00`)) : "";
}

function formatDateTime(value) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? text(value) : idDateTime.format(date);
}

function isAfterGenerated(value, generatedAt, generatedDate) {
  if (typeof value !== "string" || !value) return false;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value > generatedDate;
  const eventTime = new Date(value).getTime();
  return Number.isFinite(eventTime) && eventTime > generatedAt.getTime();
}

function isWithinPeriod(value, periodStart, periodEnd) {
  const date = toJakartaDate(value);
  return !!date && date >= periodStart && date <= periodEnd;
}

function uniqueSourceRecords(value) {
  const seen = new Set();
  return value.filter(record => record && typeof record === "object" && !Array.isArray(record)).filter(record => {
    const id = text(record.id);
    if (!id) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function chooseInPeriod(values, periodStart, periodEnd) {
  return values.find(value => value && isWithinPeriod(value, periodStart, periodEnd)) ?? "";
}

function classifyActivity(category, status, future) {
  const normalized = text(status).trim().toLowerCase();
  if (future) return completeStatuses.has(normalized) || openStatuses.has(normalized) ? "pending" : "unclassified";
  if (completeStatuses.has(normalized)) return "completed";
  if (openStatuses.has(normalized)) return "pending";
  if (category === "Project" || terminalStatuses.has(normalized)) return "unclassified";
  return "unclassified";
}

function createMonthlyData(snapshot, periodStart, periodEnd, generatedAt, client, preparedBy) {
  const unavailableSources = sourceDefinitions
    .filter(source => !Array.isArray(snapshot[source.key]))
    .map(source => source.label);
  const invalidSources = sourceDefinitions
    .filter(source => Array.isArray(snapshot[source.key]) && snapshot[source.key].some(record => !record || typeof record !== "object" || Array.isArray(record)))
    .map(source => source.label);
  const completeSnapshot = unavailableSources.length === 0 && invalidSources.length === 0;
  const sourceAvailable = key => Array.isArray(snapshot[key]) && !invalidSources.includes(sourceDefinitions.find(source => source.key === key)?.label);
  const sourceRows = Object.fromEntries(sourceDefinitions.map(source => [
    source.key,
    Array.isArray(snapshot[source.key]) ? uniqueSourceRecords(snapshot[source.key]) : [],
  ]));
  const contentsById = new Map(sourceRows.contents.map(item => [text(item.id), item]));
  const generatedDate = toJakartaDate(generatedAt.toISOString());
  const activities = [];

  function addActivity(source, item, sourceDate, activity, status, description, dateLabel = formatDate(sourceDate), sortDate = sourceDate, futureDate = sourceDate) {
    if (!sourceDate || !dateLabel) return;
    const future = source.key === "projects"
      ? toJakartaDate(item.starts_on) > generatedDate
      : isAfterGenerated(futureDate, generatedAt, generatedDate);
    const sourceStatus = text(status);
    const statusLabel = future
      ? `Upcoming · ${sourceStatus || "status not recorded"}`
      : sourceStatus || "Status not recorded";
    const pic = item.pic_name ?? item.assigned_to_name ?? item.responsible_user_name;
    const collaboratorNames = item.collaborator_names;
    activities.push({
      key: `${source.key}:${text(item.id) || activities.length}`,
      sortDate: toJakartaDate(sortDate) || toJakartaDate(sourceDate),
      bucket: classifyActivity(source.category, sourceStatus, future),
      future,
      sourceKey: source.key,
      sourceId: text(item.id),
      contentId: text(item.content_id),
      sourceStatus,
      values: [
        dateLabel,
        client,
        text(activity) || "Untitled activity",
        source.category,
        typeof pic === "string" && pic.trim() ? pic : "Not stored in snapshot",
        Array.isArray(collaboratorNames) ? collaboratorNames.map(text).filter(Boolean).join(", ") || "None recorded"
          : typeof item.collaborators === "string" ? item.collaborators : "Not stored in snapshot",
        statusLabel,
        text(description) || "Not stored in snapshot",
      ],
    });
  }

  for (const item of sourceRows.contents) {
    const createdAt = item.created_at;
    if (!isWithinPeriod(createdAt, periodStart, periodEnd)) continue;
    addActivity(sourceDefinitions[0], item, createdAt, item.title, item.status, item.description);
  }

  for (const item of sourceRows.schedules) {
    const published = text(item.status).toLowerCase() === "published";
    const scheduleDate = chooseInPeriod(
      published ? [item.published_at, item.scheduled_at] : [item.scheduled_at, item.published_at],
      periodStart,
      periodEnd,
    );
    if (!scheduleDate) continue;
    const content = contentsById.get(text(item.content_id));
    const activity = [text(content?.title), text(item.platform)].filter(Boolean).join(" · ") || "Publication";
    addActivity(sourceDefinitions[1], item, scheduleDate, activity, item.status, item.description ?? item.notes);
  }

  for (const source of [sourceDefinitions[2], sourceDefinitions[3]]) {
    for (const item of sourceRows[source.key]) {
      const sourceDate = chooseInPeriod([item.completed_at, item.due_date], periodStart, periodEnd);
      if (!sourceDate) continue;
      const sourceStatus = text(item.status).toLowerCase();
      const completionDate = completeStatuses.has(sourceStatus) && item.completed_at ? item.completed_at : sourceDate;
      addActivity(source, item, sourceDate, item.title, item.status, item.description, formatDate(sourceDate), sourceDate, completionDate);
    }
  }

  for (const item of sourceRows.projects) {
    const start = toJakartaDate(item.starts_on);
    const end = toJakartaDate(item.ends_on);
    if ((!start && !end) || (start && start > periodEnd) || (end && end < periodStart)) continue;
    const startLabel = formatDate(item.starts_on);
    const endLabel = formatDate(item.ends_on);
    const rangeLabel = startLabel && endLabel && startLabel !== endLabel
      ? `${startLabel} – ${endLabel}`
      : startLabel || endLabel;
    addActivity(sourceDefinitions[4], item, item.starts_on ?? item.ends_on, item.name, item.status, item.description, rangeLabel, item.starts_on ?? item.ends_on);
  }

  activities.sort((left, right) => left.sortDate.localeCompare(right.sortDate) || left.key.localeCompare(right.key));
  const countRows = predicate => activities.filter(predicate).length;
  const valueIfAvailable = (available, value) => available ? value : "Not available";
  const contentRows = activities.filter(activity => activity.sourceKey === "contents");
  const publicationRows = activities.filter(activity => activity.sourceKey === "schedules");
  const projectRows = activities.filter(activity => activity.sourceKey === "projects");
  const taskRows = activities.filter(activity => activity.sourceKey === "tasks" || activity.sourceKey === "work_tasks");
  const taskCount = taskRows.length;
  const publishedContentIds = new Set(publicationRows
    .filter(activity => activity.bucket === "completed")
    .map(activity => activity.contentId || activity.sourceId));
  const projectNames = projectRows.map(activity => activity.values[2]).filter(Boolean);
  const projectOverview = sourceAvailable("projects")
    ? projectNames.length ? `${projectNames.length}: ${projectNames.join("; ")}`
      : "0 projects in the report period"
    : "Not available";
  const generatedLabel = formatDateTime(generatedAt);
  let periodStatus = "Generated date unavailable";
  if (generatedDate) {
    if (generatedDate < periodStart) periodStatus = `Not started as of ${generatedLabel}`;
    else if (generatedDate < periodEnd) periodStatus = `In progress; data through ${generatedLabel}`;
    else if (generatedDate === periodEnd) periodStatus = `Final day; data through ${generatedLabel}`;
    else periodStatus = "Complete";
  }
  const unavailableLabels = [...unavailableSources, ...invalidSources];
  const coverage = completeSnapshot
    ? `Complete; ${activities.length} unique in-period records`
    : `Incomplete snapshot; unavailable or invalid sources: ${unavailableLabels.join(", ")}`;

  const metrics = [
    ["Total clients", client ? 1 : "Not available"],
    ["Total activities", valueIfAvailable(completeSnapshot, activities.length)],
    ["Completed activities", valueIfAvailable(completeSnapshot, countRows(activity => activity.bucket === "completed"))],
    ["Pending activities", valueIfAvailable(completeSnapshot, countRows(activity => activity.bucket === "pending"))],
    ["Upcoming activities", valueIfAvailable(completeSnapshot, countRows(activity => activity.future))],
    ["Unclassified activities", valueIfAvailable(completeSnapshot, countRows(activity => activity.bucket === "unclassified"))],
    ["Total tasks", valueIfAvailable(sourceAvailable("tasks") && sourceAvailable("work_tasks"), taskCount)],
    ["Content production", valueIfAvailable(sourceAvailable("contents"), contentRows.length)],
    ["Total publications", valueIfAvailable(sourceAvailable("schedules"), publicationRows.length)],
    ["Published content", valueIfAvailable(sourceAvailable("schedules"), publishedContentIds.size)],
    ["Approval pending", "Not available in the finalized snapshot"],
    ["Project overview", projectOverview],
    ["Data source coverage", coverage],
  ];
  const reportInfo = [
    ["Report period", `${formatDate(periodStart)} - ${formatDate(periodEnd)}`],
    ["Generated date", generatedLabel],
    ["Period status", periodStatus],
    ["Data actual through", generatedLabel],
    ["Client", client],
    ["Prepared by", text(preparedBy)],
    ["Source coverage", coverage],
  ];
  const clientBreakdown = [[
    "Client name", "Total activities", "Completed", "Pending", "Production", "Publication", "Projects",
  ], [
    client,
    valueIfAvailable(completeSnapshot, activities.length),
    valueIfAvailable(completeSnapshot, countRows(activity => activity.bucket === "completed")),
    valueIfAvailable(completeSnapshot, countRows(activity => activity.bucket === "pending")),
    valueIfAvailable(sourceAvailable("contents"), contentRows.length),
    valueIfAvailable(sourceAvailable("schedules"), publicationRows.length),
    valueIfAvailable(sourceAvailable("projects"), projectRows.length),
  ]];

  return {
    columns: monthlyColumns,
    rows: activities.map(activity => activity.values),
    reportInfo,
    metrics,
    detailRows: [],
    projectOverview,
    coverage,
    periodStatus,
    generatedLabel,
    clientBreakdown,
  };
}

export function createReportExport({ format, reportType, periodType, periodStart, periodEnd, client, generatedAt, preparedBy, snapshot = {} }) {
  const category = reportType === "social" ? "Laporan media sosial" : "Laporan aktivitas agency dan client";
  const details = snapshot.report_details ?? {};
  const detailRows = Object.entries(details)
    .filter(([key, value]) => key !== "source_reviewed" && key !== "no_source_reason" && typeof value === "string" && value.trim())
    .map(([key, value]) => [key.replaceAll("_", " "), value]);
  const kpiRows = [
    ["reach", "Reach", "reach"],
    ["impressions", "Impressions", "impressions"],
    ["views", "Views", "views"],
    ["interactions", "Engagement", "engagement"],
    ["engagement_rate_by_reach", "Engagement rate by reach", "engagement_rate_by_reach"],
    ["follower_growth", "Follower growth", "follower_growth"],
    ["profile_visits", "Profile visits", "profile_visits"],
    ["link_clicks", "Link clicks", "link_clicks"],
  ].map(([metricKey, label, targetKey]) => {
    const actual = snapshot.metrics?.[metricKey];
    const target = details[`target_${targetKey}`];
    const targetValue = target === "" || target == null ? null : Number(target);
    const validActual = typeof actual === "number" && Number.isFinite(actual);
    const achieved = validActual && targetValue !== null && Number.isFinite(targetValue) && targetValue > 0
      ? actual / targetValue * 100
      : null;
    return [
      label,
      validActual ? text(actual) : "Belum tersedia",
      targetValue === null ? "Belum diatur" : text(targetValue),
      achieved === null ? "-" : `${achieved.toFixed(2)}%`,
      achieved === null ? !validActual || targetValue !== null ? "Insufficient Data" : "No Target" : achieved > 100 ? "Exceeded Target" : achieved === 100 ? "Achieved" : "Below Target",
      "Performa Konten",
    ];
  });
  const generatedLabel = formatDateTime(generatedAt);
  const monthlyData = reportType === "monthly"
    ? createMonthlyData(snapshot, periodStart, periodEnd, generatedAt instanceof Date ? generatedAt : new Date(generatedAt), client, preparedBy)
    : null;
  const summaryRows = [
    ["Kategori laporan", category],
    ["Jenis periode", periodNames[periodType]],
    ["Tanggal mulai", periodStart],
    ["Tanggal akhir", periodEnd],
    ["Client", client],
    ["Tanggal dibuat", generatedLabel],
    ["Disiapkan oleh", preparedBy],
  ];
  if (reportType === "social") {
    summaryRows.push(["Platform", text(snapshot.platform)]);
    if (snapshot.account_label) summaryRows.push(["Akun", text(snapshot.account_label)]);
    for (const [key, value] of Object.entries(snapshot.narrative ?? {})) {
      if (typeof value === "string" && value.trim()) summaryRows.push([key.replaceAll("_", " "), value]);
    }
    for (const [key, value] of Object.entries(snapshot.metrics ?? {})) {
      if (value !== null && value !== undefined) summaryRows.push([key.replaceAll("_", " "), value]);
    }
    summaryRows.push(...detailRows);
  } else {
    summaryRows.push(
      ...monthlyData.reportInfo.filter(([key]) => !["Report period", "Generated date", "Client", "Prepared by"].includes(key)),
      ...monthlyData.metrics,
      ...detailRows,
    );
  }

  const columns = reportType === "social"
    ? ["Konten", "Platform", "Tanggal terbit", "Reach", "Impressions", "Views", "Likes", "Comments", "Shares", "Saves", "Interactions", "Engagement rate", "Evaluasi"]
    : monthlyData.columns;
  const rows = reportType === "social"
    ? (snapshot.items ?? []).map(item => [
      text(item.content_title), text(item.platform), text(item.published_at),
      text(item.reach), text(item.impressions), text(item.views), text(item.likes),
      text(item.comments), text(item.shares), text(item.saves), text(item.interactions),
      item.engagement_rate_by_reach == null ? "" : `${text(item.engagement_rate_by_reach)}%`,
      text(item.evaluation),
    ])
    : monthlyData.rows;
  const title = reportType === "social" ? "Laporan Media Sosial" : "Monthly Report";
  if (format === "csv") {
    return {
      body: buildPresentationCsv({
        title,
        period: `${periodStart} - ${periodEnd}`,
        client,
        generatedAt: generatedLabel,
        generatedAtLabel: "Tanggal laporan dibuat",
        summary: summaryRows,
        columns,
        rows,
        tableTitle: reportType === "monthly" ? "Monthly Activity" : "",
      }),
      mimeType: "text/csv; charset=utf-8",
      extension: "csv",
    };
  }

  let sheets;
  if (reportType === "social") {
    sheets = [
      {
        name: "Executive Summary",
        rows: [["BABE AGENCY", ""], ["Informasi laporan", "Nilai"], ...summaryRows.map(([label, value]) => [label, text(value)])],
        headerRow: 2,
        widths: [30, 52],
      },
      {
        name: "KPI Performance",
        rows: [["Metric", "Nilai aktual", "Target manual", "Capaian", "Status", "Sumber"], ...kpiRows],
        headerRow: 1,
        widths: [34, 24, 24, 18, 22, 24],
      },
      {
        name: "Content Performance",
        rows: [columns, ...rows],
        headerRow: 1,
        numericColumns: [3, 4, 5, 6, 7, 8, 9, 10],
        widths: [32, 18, 22, 16, 16, 16, 14, 14, 14, 14, 16, 20, 32],
      },
      ...(details.campaigns ? [{
        name: "Campaign Performance",
        rows: [["Campaign notes"], [text(details.campaigns)]],
        headerRow: 1,
        widths: [90],
      }] : []),
      {
        name: "Insights & Recommendations",
        rows: [["Bagian", "Analisis"], ...detailRows.filter(([label]) => [
          "audience insights", "content analysis", "key insights", "evaluation", "recommendations", "conclusion",
        ].includes(label)).map(([label, value]) => [label, text(value)])],
        headerRow: 1,
        widths: [30, 90],
      },
    ];
  } else {
    const executiveRows = [["BABE AGENCY", "MONTHLY REPORT"], ["Report information", "Value"], ...monthlyData.reportInfo];
    const headerRows = [2];
    executiveRows.push(["", ""]);
    headerRows.push(executiveRows.length + 1);
    executiveRows.push(["Executive Summary", "Value"], ...monthlyData.metrics.map(([label, value]) => [label, value]));
    executiveRows.push(["", ""]);
    headerRows.push(executiveRows.length + 1);
    executiveRows.push(["Report narrative", "Details"], ...detailRows.map(([label, value]) => [label, value]));

    sheets = [
      {
        name: "Executive Summary",
        rows: executiveRows,
        headerRow: 2,
        headerRows,
        freezeRows: 2,
        autoFilter: false,
        widths: [34, 76],
        numericColumns: [1],
      },
      {
        name: "Monthly Activity",
        rows: [monthlyData.columns, ...monthlyData.rows],
        headerRow: 1,
        widths: [18, 26, 42, 24, 28, 32, 42, 56],
      },
      {
        name: "Client Breakdown",
        rows: monthlyData.clientBreakdown,
        headerRow: 1,
        numericColumns: [1, 2, 3, 4, 5, 6],
        widths: [32, 20, 16, 16, 20, 20, 18],
      },
    ];
  }

  return {
    body: createBrandedWorkbook(sheets, { title, period: `${periodStart} - ${periodEnd}`, client, generatedAt: generatedLabel }),
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    extension: "xlsx",
  };
}
