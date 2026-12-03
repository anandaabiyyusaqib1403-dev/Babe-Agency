import Link from "next/link";
import { Button, EmptyState, Input, Select, Textarea } from "@/components/ui";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { SetupNotice } from "@/components/setup-notice";
import { WorkspaceShell } from "@/components/workspace-shell";
import {
  createMonthlyReportAction,
  createSocialReportAction,
  finalizeMonthlyReportAction,
  finalizeSocialReportAction,
  queueReportPdfAction,
  updateMonthlyReportAction,
  updateSocialReportAction,
} from "@/app/actions/operational-actions";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";
import { ReportPerformanceSource } from "@/components/workspace/report-performance-source";
import "../reports.css";
import { ReportLivePreview } from "@/components/workspace/report-live-preview";
import {
  currentJakartaDate,
  nextReportDate,
  reportPeriodTimestamp,
  reportPeriodValue,
  resolveReportPeriod,
  type ReportPeriodType,
} from "@/lib/report-period";

type Params = Record<string, string | string[] | undefined>;
type ReportType = "monthly" | "social";
const periodTypes: ReportPeriodType[] = ["daily", "weekly", "monthly"];
const periodNames: Record<ReportPeriodType, string> = { daily: "Harian", weekly: "Mingguan", monthly: "Bulanan" };
type Version = { id: string; version_number: number; finalized_at: string; finalized_by: string; snapshot_hash: string; snapshot_data?: Record<string, unknown> };
const PAGE_SIZE = 20;
const UUID_NONE = "00000000-0000-0000-0000-000000000000";
const dateFormat = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" });
const displayDate = (value: string | null | undefined) => value ? dateFormat.format(new Date(value)) : "-";
const number = (value: number | null | undefined) => value == null ? "-" : new Intl.NumberFormat("id-ID").format(value);

function getParam(params: Params, key: string) {
  return typeof params[key] === "string" ? params[key].slice(0, 120) : "";
}

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value ? "" : value;
}

function validPeriodType(value: string): value is ReportPeriodType {
  return value === "daily" || value === "weekly" || value === "monthly";
}

function currentPeriodValue(type: ReportPeriodType) {
  return reportPeriodValue(type, currentJakartaDate());
}

function hrefFor(type: ReportType, changes: Record<string, string>, current: Params = {}) {
  const query = new URLSearchParams({ tab: type });
  for (const key of ["q", "client_id", "period_start", "period_end", "period_type", "period_value", "report_status", "platform", "sort", "page", "create", "create_client", "create_platform", "monthlyReport", "socialReport", "version", "edit"]) {
    const value = typeof current[key] === "string" ? current[key] as string : "";
    if (value) query.set(key, value);
  }
  for (const [key, value] of Object.entries(changes)) {
    if (value) query.set(key, value);
    else query.delete(key);
  }
  return `/reports?${query.toString()}`;
}

function reportTitle(type: ReportType, report: Record<string, unknown>) {
  const details = report.report_details && typeof report.report_details === "object"
    ? report.report_details as Record<string, unknown>
    : {};
  if (typeof details.report_title === "string" && details.report_title.trim()) return details.report_title;
  const periodType = typeof report.period_type === "string" && validPeriodType(report.period_type) ? report.period_type : "monthly";
  return type === "monthly"
    ? `Laporan aktivitas · ${periodNames[periodType]} · ${String(report.period_start)}`
    : `Laporan ${String(report.platform)} · ${periodNames[periodType]} · ${String(report.period_start)}`;
}

function periodTypeFilter<T extends { eq: (column: string, value: string) => T; or: (filters: string) => T }>(query: T, type: ReportPeriodType) {
  return type === "monthly" ? query.or("period_type.eq.monthly,period_type.is.null") : query.eq("period_type", type);
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) return <SetupNotice />;
  const params = await searchParams;
  const type: ReportType = getParam(params, "tab") === "social" ? "social" : "monthly";
  const requestedPeriodType = getParam(params, "period_type");
  const periodType: ReportPeriodType = validPeriodType(requestedPeriodType) ? requestedPeriodType : "monthly";
  const requestedPeriodValue = getParam(params, "period_value") || currentPeriodValue(periodType);
  const reportPeriod = resolveReportPeriod(periodType, requestedPeriodValue) ?? resolveReportPeriod(periodType, currentPeriodValue(periodType))!;
  const selectedPeriodValue = reportPeriod.value;
  const table = type === "monthly" ? "monthly_reports" : "social_reports";
  const versionTable = type === "monthly" ? "monthly_report_versions" : "social_report_versions";
  const foreignKey = type === "monthly" ? "monthly_report_id" : "social_report_id";
  const versionKey = type === "monthly" ? "monthly_report_version_id" : "social_report_version_id";
  const query = getParam(params, "q").replace(/[%,()]/g, " ").trim();
  const clientId = getParam(params, "client_id");
  const from = validDate(getParam(params, "period_start"));
  const to = validDate(getParam(params, "period_end"));
  const status = getParam(params, "report_status");
  const platform = type === "social" ? getParam(params, "platform") : "";
  const sort = ["updated_at", "period_start", "created_at"].includes(getParam(params, "sort")) ? getParam(params, "sort") : "updated_at";
  const page = Math.max(1, Math.min(10000, Math.floor(Number(getParam(params, "page")) || 1)));
  const create = getParam(params, "create") === "1";
  const correction = getParam(params, "edit") === "1";
  const activeId = getParam(params, type === "monthly" ? "monthlyReport" : "socialReport");

  const [{ data: clients, error: clientsError }, { data: members, error: membersError }] = await Promise.all([
    ctx.supabase.from("clients").select("id,client_name,brand_name").is("deleted_at", null).order("brand_name").limit(500),
    ctx.supabase.from("agency_members").select("id,full_name").eq("is_active", true).order("full_name").limit(500),
  ]);
  const clientNames = new Map((clients ?? []).map(client => [client.id, client.brand_name]));
  const memberNames = new Map((members ?? []).map(member => [member.id, member.full_name]));
  const matchingClientIds = query ? (clients ?? []).filter(client => `${client.brand_name} ${client.client_name ?? ""}`.toLowerCase().includes(query.toLowerCase())).map(client => client.id) : [];

  let reportQuery = ctx.supabase.from(table).select("*", { count: "exact" }).order(sort, { ascending: sort === "period_start" }).order("id", { ascending: false });
  reportQuery = periodTypeFilter(reportQuery, periodType);
  if (clientId) reportQuery = reportQuery.eq("client_id", clientId);
  if (from) reportQuery = reportQuery.lte("period_start", to || "9999-12-31").gte("period_end", from);
  else if (to) reportQuery = reportQuery.lte("period_start", to);
  if (status === "draft") reportQuery = reportQuery.eq("latest_version", 0);
  if (status === "finalized") reportQuery = reportQuery.gt("latest_version", 0);
  if (platform) reportQuery = reportQuery.eq("platform", platform);
  if (query) {
    if (type === "monthly") reportQuery = matchingClientIds.length ? reportQuery.in("client_id", matchingClientIds) : reportQuery.eq("id", UUID_NONE);
    else reportQuery = reportQuery.or(`platform.ilike.%${query}%,client_id.in.(${matchingClientIds.length ? matchingClientIds.join(",") : UUID_NONE})`);
  }
  const { data: reports, error: reportsError, count } = await reportQuery.range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

  const listing = reports ?? [];
  let activeReport = listing.find(report => report.id === activeId) as Record<string, unknown> | undefined;
  let activeReportError: string | null = null;
  if (activeId && !activeReport) {
    const result = await ctx.supabase.from(table).select("*").eq("id", activeId).maybeSingle();
    activeReport = result.data as Record<string, unknown> | undefined;
    activeReportError = result.error?.code ?? null;
  }
  const reportIds = [...new Set([...listing.map(report => report.id), ...(activeReport ? [String(activeReport.id)] : [])])];
  const { data: versions, error: versionsError } = reportIds.length
    ? await ctx.supabase.from(versionTable).select(`id,${foreignKey},version_number,finalized_at,finalized_by,snapshot_hash,snapshot_data`).in(foreignKey, reportIds).order("version_number", { ascending: false })
    : { data: [], error: null };
  const versionRows = (versions ?? []) as unknown as Array<Version & Record<string, unknown>>;
  const newestVersions = new Map<string, Version>();
  for (const version of versionRows) {
    const ownerId = String(version[foreignKey]);
    if (!newestVersions.has(ownerId)) newestVersions.set(ownerId, version);
  }
  const currentVersion = activeReport ? newestVersions.get(String(activeReport.id)) : undefined;
  let selectedVersion = currentVersion;
  const selectedVersionId = getParam(params, "version");
  if (selectedVersionId && activeReport) selectedVersion = versionRows.find(version => version.id === selectedVersionId && version[foreignKey] === activeReport?.id) ?? currentVersion;

  const versionIds = versionRows.map(version => version.id);
  const { data: jobs, error: jobsError } = versionIds.length
    ? await ctx.supabase.from("report_pdf_jobs").select("id,report_type,monthly_report_version_id,social_report_version_id,status,file_path,last_error,created_at").eq("report_type", type).in(versionKey, versionIds).order("created_at", { ascending: false })
    : { data: [], error: null };

  const createClientId = activeReport ? String(activeReport.client_id) : getParam(params, "create_client") || clientId;
  const createPlatform = activeReport && type === "social" ? String(activeReport.platform) : getParam(params, "create_platform") || platform;
  const sourcePeriodStart = activeReport ? String(activeReport.period_start) : reportPeriod.start;
  const sourcePeriodEnd = activeReport ? String(activeReport.period_end) : reportPeriod.end;
  let socialPlatforms: string[] = [];
  let performanceLoadError: string | null = null;
  if ((create || activeReport) && type === "social" && createClientId) {
    const { data: platformRows, error: platformError } = await ctx.supabase.from("content_schedules")
      .select("platform")
      .eq("client_id", createClientId)
      .order("platform")
      .limit(1000);
    if (platformError) performanceLoadError = platformError.code || "platform_query_failed";
    socialPlatforms = [...new Set((platformRows ?? []).map(row => row.platform).filter(Boolean))].sort();
  }
  let performanceCandidates: Array<Record<string, unknown>> = [];
  if ((create || activeReport) && type === "social" && createClientId) {
    const schedulesQuery = ctx.supabase.from("content_schedules")
      .select("id,content_id,client_id,platform,published_at,publication_status,contents!inner(title,content_type)")
      .eq("client_id", createClientId)
      .eq("publication_status", "published")
      .not("published_at", "is", null)
      .order("published_at", { ascending: false })
      .limit(5000);
    let filteredSchedules = schedulesQuery;
    if (createPlatform && createPlatform !== "All platforms") filteredSchedules = filteredSchedules.eq("platform", createPlatform);
    filteredSchedules = filteredSchedules
      .gte("published_at", reportPeriodTimestamp(sourcePeriodStart))
      .lt("published_at", reportPeriodTimestamp(nextReportDate(sourcePeriodEnd)));
    const { data: candidateSchedules, error } = await filteredSchedules;
    if (error) performanceLoadError = error.code || "publication_query_failed";
    else if (candidateSchedules?.length) {
      const { data: measurements, error: measurementError } = await ctx.supabase.from("performances")
        .select("id,content_schedule_id,measured_at,reach,impressions,views,likes,comments,shares,saves,evaluation_notes")
        .eq("client_id", createClientId)
        .in("content_schedule_id", candidateSchedules.map(schedule => schedule.id))
        .order("measured_at", { ascending: false })
        .limit(5000);
      if (measurementError) performanceLoadError = measurementError.code || "performance_query_failed";
      else {
        const latestBySchedule = new Map<string, Record<string, unknown>>();
        for (const measurement of measurements ?? []) if (!latestBySchedule.has(measurement.content_schedule_id)) latestBySchedule.set(measurement.content_schedule_id, measurement);
        performanceCandidates = candidateSchedules.flatMap(schedule => {
          const measurement = latestBySchedule.get(schedule.id);
          if (!measurement) return [];
          const content = Array.isArray(schedule.contents) ? schedule.contents[0] : schedule.contents;
          return [{ ...measurement, schedule, content }];
        });
      }
    }
  }

  let activityCandidates = { contents: [] as Array<Record<string, unknown>>, schedules: [] as Array<Record<string, unknown>>, tasks: [] as Array<Record<string, unknown>>, workTasks: [] as Array<Record<string, unknown>>, projects: [] as Array<Record<string, unknown>> };
  let activityLoadError: string | null = null;
  if ((create || activeReport) && type === "monthly" && createClientId) {
    const startBoundary = reportPeriodTimestamp(sourcePeriodStart);
    const endBoundary = reportPeriodTimestamp(nextReportDate(sourcePeriodEnd));
    const [contentsResult, schedulesResult, tasksResult, workTasksResult, projectsResult] = await Promise.all([
      ctx.supabase.from("contents").select("id,title,content_type,workflow_status,created_at")
        .eq("client_id", createClientId).gte("created_at", startBoundary).lt("created_at", endBoundary)
        .order("created_at", { ascending: false }).limit(1000),
      ctx.supabase.from("content_schedules").select("id,content_id,platform,scheduled_at,published_at,publication_status")
        .eq("client_id", createClientId)
        .or(`and(published_at.not.is.null,published_at.gte.${startBoundary},published_at.lt.${endBoundary}),and(published_at.is.null,scheduled_at.gte.${startBoundary},scheduled_at.lt.${endBoundary})`)
        .order("published_at", { ascending: false }).limit(1000),
      ctx.supabase.from("tasks").select("id,title,status,priority,due_date,completed_at")
        .eq("client_id", createClientId).is("archived_at", null)
        .or(`and(due_date.gte.${sourcePeriodStart},due_date.lte.${sourcePeriodEnd}),and(completed_at.gte.${startBoundary},completed_at.lt.${endBoundary})`)
        .order("updated_at", { ascending: false }).limit(1000),
      ctx.supabase.from("work_tasks").select("id,task_code,title,status,priority,start_date,due_date,completed_at,assigned_to,description")
        .eq("client_id", createClientId).gte("due_date", sourcePeriodStart).lte("due_date", sourcePeriodEnd)
        .order("due_date", { ascending: true }).limit(1000),
      ctx.supabase.from("client_portfolio_projects").select("id,name,description,objective,deliverables,starts_on,ends_on,archived_at")
        .eq("client_id", createClientId)
        .or(`and(starts_on.not.is.null,starts_on.lte.${sourcePeriodEnd},ends_on.is.null),and(ends_on.not.is.null,ends_on.gte.${sourcePeriodStart},starts_on.is.null),and(starts_on.lte.${sourcePeriodEnd},ends_on.gte.${sourcePeriodStart})`)
        .order("starts_on", { ascending: true }).limit(500),
    ]);
    const loadErrors = [contentsResult.error, schedulesResult.error, tasksResult.error, workTasksResult.error, projectsResult.error].filter(Boolean);
    if (loadErrors.length) activityLoadError = loadErrors.map(error => error?.code ?? "activity_query_failed").join(" · ");
    else activityCandidates = {
      contents: contentsResult.data ?? [],
      schedules: schedulesResult.data ?? [],
      tasks: tasksResult.data ?? [],
      workTasks: workTasksResult.data ?? [],
      projects: (projectsResult.data ?? []).filter(project => !project.archived_at || String(project.archived_at).slice(0, 10) >= sourcePeriodStart),
    };
  }

  let socialItems: Array<Record<string, unknown>> = [];
  let socialItemsError: string | null = null;
  if (activeReport && type === "social") {
    const { data: items, error } = await ctx.supabase.from("social_report_items").select("performance_id").eq("social_report_id", activeReport.id);
    if (error) socialItemsError = error.code || "report_items_query_failed";
    else if (items?.length) {
      const { data: measurements, error: measurementsError } = await ctx.supabase.from("performances")
        .select("id,content_schedule_id,measured_at,reach,impressions,views,likes,comments,shares,saves,evaluation_notes")
        .in("id", items.map(item => item.performance_id));
      if (measurementsError) socialItemsError = measurementsError.code || "report_measurement_query_failed";
      const scheduleIds = [...new Set((measurements ?? []).map(row => row.content_schedule_id))];
      const { data: schedules, error: schedulesError } = scheduleIds.length
        ? await ctx.supabase.from("content_schedules").select("id,content_id,platform,published_at,contents!inner(title)").in("id", scheduleIds)
        : { data: [], error: null };
      if (schedulesError) socialItemsError = schedulesError.code || "report_schedule_query_failed";
      const scheduleMap = new Map((schedules ?? []).map(schedule => [schedule.id, schedule]));
      socialItems = (measurements ?? []).flatMap(measurement => {
        const schedule = scheduleMap.get(measurement.content_schedule_id);
        if (!schedule) return [];
        const content = Array.isArray(schedule.contents) ? schedule.contents[0] : schedule.contents;
        return [{ ...measurement, schedule, content }];
      });
    } else socialItems = performanceCandidates;
  }

  const scopeQuery = (source: "total" | "draft" | "finalized") => {
    let scope = ctx.supabase.from(table).select("id", { count: "exact", head: true });
    scope = periodTypeFilter(scope, periodType);
    if (clientId) scope = scope.eq("client_id", clientId);
    if (from) scope = scope.lte("period_start", to || "9999-12-31").gte("period_end", from);
    else if (to) scope = scope.lte("period_start", to);
    if (source === "draft") scope = scope.eq("latest_version", 0);
    if (source === "finalized") scope = scope.gt("latest_version", 0);
    return scope;
  };
  const [totalScoped, draftScoped, finalScoped, clientsScoped] = await Promise.all([
    scopeQuery("total"),
    scopeQuery("draft"),
    scopeQuery("finalized"),
    (async () => {
      let clientQuery = ctx.supabase.from(table).select("client_id").limit(1000);
      clientQuery = periodTypeFilter(clientQuery, periodType);
      if (clientId) clientQuery = clientQuery.eq("client_id", clientId);
      if (from) clientQuery = clientQuery.lte("period_start", to || "9999-12-31").gte("period_end", from);
      else if (to) clientQuery = clientQuery.lte("period_start", to);
      return clientQuery;
    })(),
  ]);
  const kpiError = totalScoped.error || draftScoped.error || finalScoped.error || clientsScoped.error;
  const clientsReported = new Set((clientsScoped.data ?? []).map(row => row.client_id)).size;

  const activePdf = selectedVersion ? (jobs ?? []).find(job => job[versionKey] === selectedVersion?.id) : undefined;
  const activeUpdateAction = activeReport
    ? type === "monthly" ? updateMonthlyReportAction.bind(null, String(activeReport.id)) : updateSocialReportAction.bind(null, String(activeReport.id))
    : null;
  const finalizeAction = type === "monthly" ? finalizeMonthlyReportAction : finalizeSocialReportAction;
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));
  const hasArchiveError = !!(reportsError || versionsError || jobsError || clientsError || membersError);

  return <WorkspaceShell
    title="Laporan"
    section="Performa / Laporan"
    memberName={ctx.member.full_name}
    memberEmail={ctx.member.email}
    actions={!create && !activeReport ? <Link className="ui-button ui-button-primary" href={hrefFor(type, { create: "1", page: "" }, params)}>+ Laporan baru</Link> : undefined}
  >
    <div className={`reports-workspace${create ? " reports-create-mode" : ""}`}>
      <nav className="reports-type-tabs" aria-label="Jenis laporan">
        <Link href={hrefFor("monthly", { page: "", create: "", monthlyReport: "", socialReport: "", version: "", edit: "" }, params)} aria-current={type === "monthly" ? "page" : undefined}>
          <strong>Laporan aktivitas</strong><span>Aktivitas kerja agency dan client</span>
        </Link>
        <Link href={hrefFor("social", { page: "", create: "", monthlyReport: "", socialReport: "", version: "", edit: "" }, params)} aria-current={type === "social" ? "page" : undefined}>
          <strong>Laporan media sosial</strong><span>Performa konten yang tayang</span>
        </Link>
      </nav>
      <nav className="report-period-tabs" aria-label="Periode laporan">
        <span>Periode laporan</span>
        {periodTypes.map(option => <Link
          key={option}
          href={hrefFor(type, {
            period_type: option,
            period_value: currentPeriodValue(option),
            period_start: "",
            period_end: "",
            page: "",
            monthlyReport: "",
            socialReport: "",
            version: "",
            edit: "",
          }, params)}
          aria-current={periodType === option ? "page" : undefined}
        >{periodNames[option]}</Link>)}
      </nav>

      {getParam(params, "saved") === "1" && <p className="workspace-inline-success" role="status">Draft laporan disimpan.</p>}
      {getParam(params, "queued") === "1" && <p className="workspace-inline-success" role="status">PDF masuk antrean. Status akan berubah setelah selesai dibuat.</p>}

      {create ? <CreateWorkflow
        type={type}
        clients={clients ?? []}
        clientId={createClientId}
        platform={createPlatform}
        periodType={periodType}
        periodValue={selectedPeriodValue}
        periodStart={reportPeriod.start}
        periodEnd={reportPeriod.end}
        candidates={performanceCandidates}
        performanceError={performanceLoadError}
        platforms={socialPlatforms}
        activityCandidates={activityCandidates}
        activityError={activityLoadError}
        clientsError={clientsError?.code ?? null}
      /> : activeReport ? <ReportDetail
        type={type}
        report={activeReport}
        version={selectedVersion}
        newestVersion={currentVersion}
        versionRows={versionRows.filter(version => version[foreignKey] === activeReport?.id)}
        pdf={activePdf}
        clientName={clientNames.get(String(activeReport.client_id)) ?? "Client"}
        createdByName={memberNames.get(String(activeReport.created_by)) ?? "Agency member"}
        preparedByName={memberNames.get(String(selectedVersion?.finalized_by ?? activeReport.created_by)) ?? "Agency member"}
        edit={correction || Number(activeReport.latest_version) === 0}
        correction={correction}
        updateAction={activeUpdateAction}
        finalizeAction={finalizeAction}
        socialItems={socialItems}
        performanceCandidates={performanceCandidates}
        socialItemsError={socialItemsError || performanceLoadError}
        activityCandidates={activityCandidates}
        activityError={activityLoadError}
        versionError={versionsError?.code ?? null}
        pdfError={jobsError?.code ?? null}
        params={params}
      /> : activeId && activeReportError ? <div className="report-error" role="alert"><strong>Detail laporan gagal dimuat.</strong><span>{activeReportError}</span><Link href={`/reports?tab=${type}`}>Kembali ke daftar laporan</Link></div> : <>
        <div className="report-kpis" aria-label="Ringkasan laporan">
          <Link href={hrefFor(type, { report_status: "", page: "1" }, params)}><span>Semua laporan</span><strong>{kpiError ? "-" : number(totalScoped.count)}</strong></Link>
          <Link href={hrefFor(type, { report_status: "draft", page: "1" }, params)}><span>Draft</span><strong>{kpiError ? "-" : number(draftScoped.count)}</strong></Link>
          <Link href={hrefFor(type, { report_status: "finalized", page: "1" }, params)}><span>Final</span><strong>{kpiError ? "-" : number(finalScoped.count)}</strong></Link>
          <div><span>Client dilaporkan</span><strong>{kpiError ? "-" : number(clientsReported)}</strong></div>
        </div>
        {kpiError && <p className="report-inline-warning" role="status">Sebagian ringkasan belum bisa dihitung.</p>}

        <form className="reports-filter-panel" action="/reports" role="search">
          <input type="hidden" name="tab" value={type} />
          <input type="hidden" name="period_type" value={periodType} />
          <input type="hidden" name="period_value" value={selectedPeriodValue} />
          <label>Cari<Input type="search" name="q" defaultValue={query} placeholder={type === "monthly" ? "Nama client" : "Client atau platform"} /></label>
          <label>Client<Select name="client_id" defaultValue={clientId}><option value="">Semua client</option>{(clients ?? []).map(client => <option key={client.id} value={client.id}>{client.brand_name}</option>)}</Select></label>
          {type === "social" && <label>Platform<Select name="platform" defaultValue={platform}><option value="">Semua platform</option>{["Instagram", "TikTok", "Facebook", "YouTube", "LinkedIn", "Other"].map(item => <option key={item}>{item}</option>)}</Select></label>}
          <label>Dari tanggal<Input type="date" name="period_start" defaultValue={from} /></label>
          <label>Sampai tanggal<Input type="date" name="period_end" defaultValue={to} /></label>
          <label>Status<Select name="report_status" defaultValue={status}><option value="">Semua status</option><option value="draft">Draft</option><option value="finalized">Final</option></Select></label>
          <label>Urutkan<Select name="sort" defaultValue={sort}><option value="updated_at">Terakhir diubah</option><option value="created_at">Terakhir dibuat</option><option value="period_start">Periode laporan</option></Select></label>
          <Button type="submit">Terapkan</Button>
          <Link className="report-reset-link" href={`/reports?tab=${type}`}>Reset</Link>
        </form>

        <section className="report-archive" aria-labelledby="archive-title">
          <header><div><p className="report-section-kicker">ARSIP LAPORAN · {periodNames[periodType].toUpperCase()}</p><h2 id="archive-title">{type === "monthly" ? "Laporan aktivitas agency dan client" : "Laporan media sosial"}</h2><p>{count ?? 0} laporan · Draft dan final</p></div></header>
          {hasArchiveError
            ? <div className="report-error" role="alert"><strong>Daftar laporan gagal dimuat.</strong><span>{[reportsError, versionsError, jobsError, clientsError, membersError].filter(Boolean).map(error => error?.code || error?.message).join(" · ")}</span><Link href={`/reports?tab=${type}`}>Muat ulang</Link></div>
            : listing.length ? <ReportArchive
              type={type}
              reports={listing as Array<Record<string, unknown>>}
              versions={newestVersions}
              clientNames={clientNames}
              memberNames={memberNames}
              jobs={(jobs ?? []) as Array<Record<string, unknown>>}
              versionKey={versionKey}
              periodType={periodType}
              params={params}
            /> : <EmptyState title={query || clientId || from || to || status || platform || periodType !== "monthly" ? "Tidak ada laporan yang cocok." : "Belum ada laporan."}>
              {query || clientId || from || to || status || platform || periodType !== "monthly" ? "Coba ubah filter." : "Buat laporan untuk mulai mencatat hasil kerja."}
            </EmptyState>}
          {!hasArchiveError && count !== null && count > PAGE_SIZE && <nav className="workspace-pagination" aria-label="Halaman laporan">
            <span>Halaman {page} dari {pages} · {count} laporan</span>
            {page > 1 && <Link className="ui-button ui-button-secondary" href={hrefFor(type, { page: String(page - 1) }, params)}>Sebelumnya</Link>}
            {page < pages && <Link className="ui-button ui-button-secondary" href={hrefFor(type, { page: String(page + 1) }, params)}>Berikutnya</Link>}
          </nav>}
        </section>
      </>}
    </div>
  </WorkspaceShell>;
}

const monthlyDetailFields = [
  ["report_title", "Judul laporan", true], ["executive_summary", "Executive summary", true],
  ["activity_summary", "Ringkasan aktivitas dan deliverables", true], ["client_activity", "Aktivitas per client dan project", false],
  ["project_progress", "Progress project dan milestone", false], ["achievements", "Pencapaian bulan ini (atau jelaskan jika tidak ada)", true],
  ["evaluation", "Evaluasi kinerja agency", true], ["challenges", "Kendala (atau jelaskan jika tidak ada)", true],
  ["client_feedback", "Feedback dan komunikasi client", false], ["recommendations", "Rekomendasi dan perbaikan", true],
  ["next_plan", "Rencana kerja bulan berikutnya", false], ["conclusion", "Kesimpulan dan prioritas berikutnya", true],
] as const;
const socialDetailFields = [
  ["report_title", "Judul laporan", true], ["executive_summary", "Executive summary", true],
  ["content_analysis", "Analisis konten dan format", false],
  ["audience_insights", "Audience insights", false], ["campaigns", "Campaign yang dijalankan", false],
  ["key_insights", "Pencapaian dan key insights", true], ["evaluation", "Evaluasi performa", true],
  ["recommendations", "Rekomendasi dan action plan", true], ["conclusion", "Kesimpulan dan arah strategi berikutnya", true],
] as const;

function ReportNarrativeFields({ type, details = {} }: { type: ReportType; details?: Record<string, unknown> }) {
  const fields = type === "monthly" ? monthlyDetailFields : socialDetailFields;
  return <div className="report-narrative-fields">{fields.map(([key, label, required]) => <label key={key}>{label}{required && <span aria-hidden="true"> *</span>}<Textarea name={`detail_${key}`} rows={key === "report_title" ? 2 : 4} maxLength={key === "report_title" ? 240 : 12000} defaultValue={typeof details[key] === "string" ? String(details[key]) : ""} /></label>)}</div>;
}

function CreateWorkflow({
  type, clients, clientId, platform, periodType, periodValue, periodStart, periodEnd,
  candidates, performanceError, platforms, activityCandidates, activityError, clientsError,
}: {
  type: ReportType;
  clients: Array<{ id: string; client_name: string | null; brand_name: string }>;
  clientId: string;
  platform: string;
  periodType: ReportPeriodType;
  periodValue: string;
  periodStart: string;
  periodEnd: string;
  candidates: Array<Record<string, unknown>>;
  performanceError: string | null;
  platforms: string[];
  activityCandidates: { contents: Array<Record<string, unknown>>; schedules: Array<Record<string, unknown>>; tasks: Array<Record<string, unknown>>; workTasks: Array<Record<string, unknown>>; projects: Array<Record<string, unknown>> };
  activityError: string | null;
  clientsError: string | null;
}) {
  const action = type === "monthly" ? createMonthlyReportAction : createSocialReportAction;
  const periodDescription = periodType === "weekly"
    ? "Minggu dimulai Senin dan berakhir Minggu (Asia/Jakarta)."
    : periodType === "monthly"
      ? "Tanggal awal dan akhir ditentukan otomatis dari kalender."
      : "Laporan menggunakan tanggal yang sama sebagai awal dan akhir.";
  const periodInputType = periodType === "daily" ? "date" : periodType === "weekly" ? "week" : "month";
  const selectedClientName = clients.find(client => client.id === clientId)?.brand_name ?? "Client";
  const titlePeriod = periodType === "monthly"
    ? new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "Asia/Jakarta" }).format(new Date(`${periodStart}T12:00:00+07:00`))
    : periodType === "daily" ? displayDate(periodStart) : periodValue;
  const suggestedTitle = `${type === "monthly" ? "Laporan Aktivitas Agency & Client" : "Laporan Media Sosial"} - ${titlePeriod} - ${selectedClientName}`;
  return <section className="report-create-workflow">
    <header className="report-create-header"><div><p className="report-section-kicker">LAPORAN BARU · {type === "monthly" ? "AKTIVITAS" : "MEDIA SOSIAL"}</p><h2>{type === "monthly" ? "Siapkan laporan aktivitas" : "Siapkan laporan media sosial"}</h2><p>Data sumber dimuat sesuai client dan periode. Simpan sebagai draft, tinjau pratinjau, lalu finalisasi.</p></div><Link className="ui-button ui-button-secondary" href={`/reports?tab=${type}`}>Batal</Link></header>
    {clientsError ? <div className="report-error" role="alert"><strong>Client list could not be loaded.</strong><span>{clientsError}</span><Link href={`/reports?tab=${type}&create=1`}>Retry</Link></div>
      : !clients.length ? <EmptyState title="Add a client before creating a report.">No report data is saved until a client is selected.</EmptyState> : <div className="report-form">
      <section className="report-form-step">
        <div className="report-step-heading"><span>01</span><div><h3>Pilih client dan periode</h3><p>{periodDescription}</p></div></div>
        <form className="report-period-load-form" action="/reports" method="get">
          <input type="hidden" name="tab" value={type} /><input type="hidden" name="create" value="1" /><input type="hidden" name="period_type" value={periodType} />
          <label>Client<Select name="create_client" required defaultValue={clientId}><option value="">Pilih client</option>{clients.map(client => <option key={client.id} value={client.id}>{client.brand_name}</option>)}</Select></label>
          <label>{periodNames[periodType]}<Input type={periodInputType} name="period_value" required defaultValue={periodValue} /></label>
          {type === "social" && <label>Platform<Select name="create_platform" defaultValue={platform || "All platforms"}><option value="All platforms">Semua platform</option>{platforms.map(item => <option key={item} value={item}>{item}</option>)}</Select></label>}
          <div className="report-field-note"><strong>Rentang laporan</strong><span>{displayDate(periodStart)} - {displayDate(periodEnd)}</span></div>
          <Button type="submit">Muat data periode</Button>
        </form>
      </section>

      {clientId ? <section className="report-form-step">
        <div className="report-step-heading"><span>02</span><div><h3>Data sumber periode</h3><p>Data aktual yang tersedia untuk client dan tanggal terpilih.</p></div></div>
        {type === "monthly" ? activityError
          ? <p className="report-error" role="alert">Data aktivitas gagal dimuat ({activityError}). Coba muat ulang periode.</p>
          : <div className="report-source-summary">
            {([
              ["Konten", activityCandidates.contents.map(item => `${String(item.title)} · ${String(item.workflow_status)} · ${displayDate(String(item.created_at))}`)],
              ["Publikasi", activityCandidates.schedules.map(item => `${String(item.platform)} · ${String(item.publication_status)} · ${displayDate(String(item.published_at ?? item.scheduled_at))}`)],
              ["Tugas", activityCandidates.tasks.map(item => `${String(item.title)} · ${String(item.status)} · ${String(item.due_date ?? "-")}`)],
            ] as Array<[string, string[]]>).map(([label, items]) => <div key={label}><strong>{label} · {items.length}</strong>{items.length ? <ul>{items.slice(0, 20).map((item, index) => <li key={`${label}-${index}`}>{item}</li>)}</ul> : <span>Tidak ada data pada periode ini.</span>}</div>)}
          </div>
          : performanceError ? <p className="report-error" role="alert">Data performa gagal dimuat ({performanceError}). Coba muat ulang periode.</p>
            : candidates.length ? <><p className="report-source-note">Snapshot metrik terbaru per publikasi akan diagregasi otomatis saat laporan difinalisasi.</p><div className="report-source-summary">{candidates.slice(0, 20).map(item => {
              const schedule = item.schedule as Record<string, unknown>;
              const content = item.content as Record<string, unknown>;
              return <div key={String(item.id)}><strong>{String(content.title)}</strong><span>{String(schedule.platform)} · {displayDate(String(schedule.published_at))} · Reach {number(item.reach as number | null)} · {String(schedule.publication_status)}</span></div>;
            })}</div></>
              : <p className="report-empty-data">Belum ada snapshot performa untuk publikasi pada periode ini.</p>}
      </section> : <p className="report-empty-data">Pilih client dan muat data periode sebelum menyusun draft.</p>}

      {clientId && !clientsError && <form id="report-draft-form" action={action} className="report-form">
        <input type="hidden" name="client_id" value={clientId} />
        <input type="hidden" name="period_type" value={periodType} />
        <input type="hidden" name="period_value" value={periodValue} />
        <input type="hidden" name="period_start" value={periodStart} />
        <input type="hidden" name="period_end" value={periodEnd} />
        {type === "social" && <><input type="hidden" name="platform" value={platform || "All platforms"} /><label>Nama akun<Input name="account_label" maxLength={120} placeholder="Nama akun atau handle (opsional)" /></label><ReportPerformanceSource records={candidates as never} /></>}
        {type === "monthly" ? <>
          <section className="report-form-step"><div className="report-step-heading"><span>03</span><div><h3>Ringkasan aktivitas agency</h3><p>Data dari Task Management, Konten, Publikasi, Weekly Work Planner, dan proyek portofolio yang bertanggal dalam periode ini.</p></div></div><div className="report-source-summary">{[["Task Management", activityCandidates.tasks], ["Konten", activityCandidates.contents], ["Publikasi", activityCandidates.schedules], ["Weekly Work Planner", activityCandidates.workTasks], ["Proyek portofolio", activityCandidates.projects]].map(([label, rows]) => <div key={String(label)}><strong>{String(label)} · {(rows as Array<Record<string, unknown>>).length}</strong></div>)}</div><label>Ringkasan kerja<Textarea name="work_summary" rows={4} maxLength={12000} placeholder="Rangkum aktivitas aktual atau jelaskan bila data periode kosong." /></label></section>
          <section className="report-form-step"><div className="report-step-heading"><span>04</span><div><h3>Detail laporan bulanan</h3><p>Isi evaluasi, capaian, kendala, feedback, dan rencana berdasarkan data yang ditinjau.</p></div></div><ReportNarrativeFields type="monthly" details={{ report_title: suggestedTitle }} /></section>
          <input type="hidden" name="evaluation" value="" /><input type="hidden" name="challenges" value="" /><input type="hidden" name="next_plan" value="" />
        </> : <>
          <section className="report-form-step"><div className="report-step-heading"><span>03</span><div><h3>Analisis dan rekomendasi</h3><p>Metrik aktual berasal dari Performa Konten; target dan narasi analisis diisi manual.</p></div></div><ReportNarrativeFields type="social" details={{ report_title: suggestedTitle }} /></section>
          <input type="hidden" name="summary" value="" /><input type="hidden" name="evaluation" value="" /><input type="hidden" name="next_plan" value="" />
        </>}
        <div className="report-form-actions"><Link className="ui-button ui-button-secondary" href={`/reports?tab=${type}`}>Batal</Link><Button variant="primary" type="submit">Simpan draft</Button></div>
      </form>}
      {clientId && !clientsError && <ReportLivePreview
        formId="report-draft-form"
        title={suggestedTitle}
        client={selectedClientName}
        period={`${periodStart} - ${periodEnd}`}
      />}
    </div>}
  </section>;
}

function ReportArchive({
  type, reports, versions, clientNames, memberNames, jobs, versionKey, periodType, params,
}: {
  type: ReportType;
  reports: Array<Record<string, unknown>>;
  versions: Map<string, Version>;
  clientNames: Map<string, string>;
  memberNames: Map<string, string>;
  jobs: Array<Record<string, unknown>>;
  versionKey: string;
  periodType: ReportPeriodType;
  params: Params;
}) {
  return <div className="report-archive-list" role="list">
    {reports.map(report => {
      const id = String(report.id);
      const version = versions.get(id);
      const snapshot = version?.snapshot_data ?? {};
      const snapshotPeriod = snapshot.period as Record<string, unknown> | undefined;
      const snapshotType = snapshot.period_type;
      const snapshotPlatform = snapshot.platform;
      const snapshotDetails = snapshot.report_details;
      const entryPeriodType = typeof snapshotType === "string" && validPeriodType(snapshotType)
        ? snapshotType
        : version ? "monthly"
          : typeof report.period_type === "string" && validPeriodType(report.period_type) ? report.period_type : periodType;
      const periodStart = String(snapshotPeriod?.start ?? report.period_start);
      const periodEnd = String(snapshotPeriod?.end ?? report.period_end);
      const entryReport = {
        ...report,
        period_type: entryPeriodType,
        period_start: periodStart,
        platform: typeof snapshotPlatform === "string" ? snapshotPlatform : report.platform,
        report_details: snapshotDetails && typeof snapshotDetails === "object" ? snapshotDetails : report.report_details,
      };
      const pdf = version && jobs.find(job => job[versionKey] === version.id);
      const ownerParam = type === "monthly" ? "monthlyReport" : "socialReport";
      const detailHref = hrefFor(type, { [ownerParam]: id, page: "" }, params);
      const versionHref = version ? hrefFor(type, { [ownerParam]: id, version: version.id, page: "" }, params) : detailHref;
      return <article className="report-archive-card" role="listitem" key={id}>
        <div className="report-archive-main"><p className="report-row-kicker">{type === "monthly" ? "LAPORAN AKTIVITAS" : `${String(report.platform).toUpperCase()} · LAPORAN MEDIA SOSIAL`}</p>
          <h3><Link href={detailHref}>{reportTitle(type, entryReport)}</Link></h3>
          <p>{clientNames.get(String(report.client_id)) ?? "Client"}{type === "social" && report.platform ? ` · ${String(report.platform)}` : ""}</p>
        </div>
        <div className="report-archive-period"><span>Periode · {periodNames[entryPeriodType]}</span><strong>{periodStart} - {periodEnd}</strong></div>
        <div className="report-archive-owner"><span>Created by</span><strong>{memberNames.get(String(report.created_by)) ?? "Agency member"}</strong><small>Updated {displayDate(String(report.updated_at))}</small></div>
        <div className="report-archive-status"><span className={`report-status ${version ? "is-finalized" : "is-draft"}`}>{version ? `Finalized · v${version.version_number}` : "Draft"}</span>
          {version && <small>{displayDate(version.finalized_at)}</small>}
        </div>
        <div className="report-archive-actions">
          <Link className="report-action-primary" href={versionHref}>{version ? "Preview" : "Open draft"}</Link>
          {version && pdf?.status === "completed" && <a href={`/api/report-pdf/${pdf.id}`} target="_blank" rel="noreferrer">PDF preview</a>}
          {version && <><a href={`/api/report-export/${type}/${version.id}?format=xlsx`}>XLSX</a><a href={`/api/report-export/${type}/${version.id}?format=csv`}>CSV</a></>}
          {version && pdf?.status !== "completed" && <span className="report-pdf-state">{pdf?.status ? `PDF ${pdf.status}` : "PDF not generated"}</span>}
          <Link href={detailHref}>Details & versions</Link>
        </div>
      </article>;
    })}
  </div>;
}

function ReportDetail({
  type, report, version, newestVersion, versionRows, pdf, clientName, createdByName, preparedByName, edit, correction,
  updateAction, finalizeAction, socialItems, performanceCandidates, socialItemsError, activityCandidates, activityError, versionError, pdfError, params,
}: {
  type: ReportType;
  report: Record<string, unknown>;
  version?: Version;
  newestVersion?: Version;
  versionRows: Array<Version & Record<string, unknown>>;
  pdf?: Record<string, unknown>;
  clientName: string;
  createdByName: string;
  preparedByName: string;
  edit: boolean;
  correction: boolean;
  updateAction: ((formData: FormData) => void | Promise<void>) | null;
  finalizeAction: (formData: FormData) => void | Promise<void>;
  socialItems: Array<Record<string, unknown>>;
  performanceCandidates: Array<Record<string, unknown>>;
  socialItemsError: string | null;
  activityCandidates: { contents: Array<Record<string, unknown>>; schedules: Array<Record<string, unknown>>; tasks: Array<Record<string, unknown>>; workTasks: Array<Record<string, unknown>>; projects: Array<Record<string, unknown>> };
  activityError: string | null;
  versionError: string | null;
  pdfError: string | null;
  params: Params;
}) {
  const isFinalized = Number(report.latest_version) > 0;
  const draftDetails = report.report_details && typeof report.report_details === "object"
    ? report.report_details as Record<string, unknown>
    : {};
  const snapshot = version?.snapshot_data ?? {};
  const snapshotNarrative = snapshot.narrative as Record<string, unknown> | undefined;
  const snapshotPeriod = snapshot.period as Record<string, unknown> | undefined;
  const snapshotClient = snapshot.client as Record<string, unknown> | undefined;
  const reportPeriodType = typeof snapshot.period_type === "string" && validPeriodType(snapshot.period_type)
    ? snapshot.period_type
    : typeof report.period_type === "string" && validPeriodType(report.period_type) ? report.period_type : "monthly";
  const source = isFinalized && version
    ? {
      client: String(snapshotClient?.brand_name ?? clientName),
      periodStart: String(snapshotPeriod?.start ?? report.period_start),
      periodEnd: String(snapshotPeriod?.end ?? report.period_end),
      periodType: reportPeriodType,
      platform: String(snapshot.platform ?? report.platform ?? ""),
      accountLabel: String(snapshot.account_label ?? report.account_label ?? ""),
      narrative: snapshotNarrative ?? {},
      details: snapshot.report_details && typeof snapshot.report_details === "object" ? snapshot.report_details as Record<string, unknown> : {},
      contents: Array.isArray(snapshot.contents) ? snapshot.contents as Array<Record<string, unknown>> : [],
      projects: Array.isArray(snapshot.projects) ? snapshot.projects as Array<Record<string, unknown>> : [],
      schedules: Array.isArray(snapshot.schedules) ? snapshot.schedules as Array<Record<string, unknown>> : [],
      tasks: Array.isArray(snapshot.tasks) ? snapshot.tasks as Array<Record<string, unknown>> : [],
      items: Array.isArray(snapshot.items) ? snapshot.items as Array<Record<string, unknown>> : [],
      metrics: snapshot.metrics as Record<string, unknown> | undefined,
      version: version.version_number,
      reportDate: version.finalized_at,
      preparedBy: preparedByName,
    }
    : {
      client: clientName,
      periodStart: String(report.period_start),
      periodEnd: String(report.period_end),
      periodType: reportPeriodType,
      platform: String(report.platform ?? ""),
      accountLabel: String(report.account_label ?? ""),
      narrative: type === "monthly"
        ? { work_summary: report.work_summary, evaluation: report.evaluation, challenges: report.challenges, next_plan: report.next_plan }
        : { summary: report.summary, evaluation: report.evaluation, next_plan: report.next_plan },
      details: report.report_details && typeof report.report_details === "object" ? report.report_details as Record<string, unknown> : {},
      contents: activityCandidates.contents,
      projects: activityCandidates.projects,
      schedules: activityCandidates.schedules,
      tasks: activityCandidates.tasks,
      items: socialItems,
      metrics: undefined,
      version: undefined,
      reportDate: String(report.updated_at),
      preparedBy: createdByName,
    };
  const reportOwnerParam = type === "monthly" ? "monthlyReport" : "socialReport";
  const hasPeriodType = typeof report.period_type === "string" && validPeriodType(report.period_type);
  const editPeriodValue = reportPeriodValue(reportPeriodType, String(report.period_start));
  const editPeriodInputType = reportPeriodType === "daily" ? "date" : reportPeriodType === "weekly" ? "week" : "month";
  const editPeriodFields = hasPeriodType
    ? <><input type="hidden" name="period_type" value={reportPeriodType} /><label>{periodNames[reportPeriodType]}<Input type={editPeriodInputType} name="period_value" required defaultValue={editPeriodValue} /></label></>
    : <><label>Period start<Input type="date" name="period_start" required defaultValue={String(report.period_start)} /></label><label>Period end<Input type="date" name="period_end" required defaultValue={String(report.period_end)} /></label></>;
  const ownerHref = hrefFor(type, { [reportOwnerParam]: String(report.id), version: "", edit: "" }, params);
  const editHref = hrefFor(type, { [reportOwnerParam]: String(report.id), version: "", edit: "1" }, params);
  const chosenPdf = pdf;
  const selectedVersionId = version?.id;

  return <section className="report-detail">
    <div className="report-detail-back"><Link href={hrefFor(type, { [reportOwnerParam]: "", version: "", edit: "" }, params)}>← Back to report archive</Link></div>
    <header className="report-detail-header">
      <div><p className="report-section-kicker">{type === "monthly" ? "LAPORAN AKTIVITAS" : "LAPORAN MEDIA SOSIAL"} · {periodNames[reportPeriodType].toUpperCase()}</p><h2>{typeof source.details.report_title === "string" && source.details.report_title.trim() ? source.details.report_title : reportTitle(type, { ...report, period_type: reportPeriodType, platform: source.platform })}</h2>
        <p>{clientName}{type === "social" ? ` · ${source.platform}` : ""} · {source.periodStart} - {source.periodEnd}</p>
      </div>
      <span className={`report-status ${isFinalized ? "is-finalized" : "is-draft"}`}>{isFinalized ? `Finalized · v${version?.version_number ?? newestVersion?.version_number}` : "Draft"}</span>
    </header>

    <div className="report-detail-layout">
      <aside className="report-detail-sidebar">
        <section className="report-metadata-panel"><h3>Report information</h3><dl>
          <div><dt>Client</dt><dd>{clientName}</dd></div>
          <div><dt>Brand</dt><dd>{String(report.client_name ?? clientName)}</dd></div>
          <div><dt>Reporting period</dt><dd>{source.periodStart} - {source.periodEnd}</dd></div>
          <div><dt>Period type</dt><dd>{periodNames[reportPeriodType]}</dd></div>
          {type === "social" && <><div><dt>Platform</dt><dd>{source.platform}</dd></div><div><dt>Account</dt><dd>{source.accountLabel || "Not specified"}</dd></div></>}
          <div><dt>Version</dt><dd>{version ? `v${version.version_number}` : isFinalized ? `v${newestVersion?.version_number}` : "Draft"}</dd></div>
          <div><dt>Created by</dt><dd>{createdByName}</dd></div>
          <div><dt>Last updated</dt><dd>{displayDate(String(report.updated_at))}</dd></div>
          {version && <div><dt>Finalized</dt><dd>{displayDate(version.finalized_at)}</dd></div>}
        </dl></section>
        <section className="report-versions-panel"><h3>Version history</h3>{versionRows.length ? <ol>{versionRows.map(row => <li key={row.id}>
          <Link href={hrefFor(type, { [reportOwnerParam]: String(report.id), version: row.id, edit: "" }, params)} aria-current={row.id === version?.id ? "page" : undefined}>v{row.version_number} · {displayDate(row.finalized_at)}</Link>
        </li>)}</ol> : <p>No finalized versions yet.</p>}</section>
        {pdfError && <p className="report-inline-warning" role="alert">PDF job status could not be loaded ({pdfError}). Retry to check export state.</p>}
        {versionError && <p className="report-inline-warning" role="alert">Version history could not be loaded ({versionError}).</p>}
        {version && <section className="report-export-panel"><h3>Document export</h3>
        <a className="ui-button ui-button-secondary" href={`/api/report-export/${type}/${version.id}?format=xlsx`}>Unduh XLSX</a>
        <a className="ui-button ui-button-secondary" href={`/api/report-export/${type}/${version.id}?format=csv`}>Unduh CSV</a>
        {chosenPdf?.status === "completed" && chosenPdf.file_path
            ? <><span className="report-status is-finalized">PDF completed</span><a className="ui-button ui-button-primary" href={`/api/report-pdf/${chosenPdf.id}`} target="_blank" rel="noreferrer">Preview PDF</a><a href={`/api/report-pdf/${chosenPdf.id}?download=1`}>Download PDF</a></>
            : <><span className={`report-pdf-state ${chosenPdf?.status === "failed" ? "is-failed" : ""}`}>{chosenPdf?.status ? `PDF ${String(chosenPdf.status)}` : "PDF not generated"}</span>
              {chosenPdf?.status === "failed" && <p role="alert">{String(chosenPdf.last_error ?? "PDF generation failed.")}</p>}
              {chosenPdf?.status === "queued" || chosenPdf?.status === "processing" ? <p>The worker is processing this immutable report version.</p> : <form action={queueReportPdfAction}><input type="hidden" name="report_type" value={type} /><input type="hidden" name="version_id" value={selectedVersionId} /><Button type="submit">{chosenPdf?.status === "failed" ? "Retry PDF generation" : "Generate PDF"}</Button></form>}
            </>}
        </section>}
      </aside>

      <div className="report-document-column">
        {socialItemsError && type === "social" && !isFinalized && <p className="report-inline-warning" role="alert">Data performa untuk pratinjau gagal dimuat ({socialItemsError}). Finalisasi akan menghitung ulang sumber data.</p>}
        {activityError && type === "monthly" && !isFinalized && <p className="report-inline-warning" role="alert">Aktivitas untuk pratinjau gagal dimuat ({activityError}). Finalisasi akan menghitung ulang sumber data.</p>}
        {isFinalized && selectedVersionId && chosenPdf?.status === "completed" && chosenPdf.file_path
          ? <section className="report-pdf-viewer"><header><div><h3>Finalized document preview</h3><p>Viewing the stored PDF for version v{version?.version_number}; this file is never regenerated from mutable data.</p></div></header><iframe title={`Finalized report PDF v${version?.version_number}`} src={`/api/report-pdf/${chosenPdf.id}`} /></section>
          : <ReportDocument type={type} source={source} />}
        {isFinalized && !correction
          ? <div className="report-finalized-note"><strong>This version is immutable.</strong><span>To make a correction, create the next version. Existing snapshots and generated PDFs remain unchanged.</span><Link className="ui-button ui-button-secondary" href={editHref}>Create correction version</Link></div>
          : <div className="report-edit-workflow">
            <header><div><p className="report-section-kicker">{correction ? `CORRECTION · NEXT VERSION V${Number(report.latest_version) + 1}` : "DRAFT WORKSPACE"}</p><h3>{correction ? "Prepare a corrected version" : "Edit draft"}</h3>
              {correction && <p>Saving updates the working report. Finalizing creates a new immutable snapshot; previous versions and PDFs are preserved.</p>}
            </div></header>
            {edit && updateAction && <form id="report-edit-form" action={updateAction} className="report-form report-edit-form">
              <section className="report-form-step"><div className="report-step-heading"><span>01</span><div><h3>Report information</h3><p>Update the reporting period.</p></div></div><div className="report-form-grid">
                {type === "social" && <label>Account label<Input name="account_label" maxLength={120} defaultValue={String(report.account_label ?? "")} /></label>}
                {editPeriodFields}
              </div></section>
              {type === "monthly" ? <>
                <section className="report-form-step"><div className="report-step-heading"><span>02</span><div><h3>Work summary</h3></div></div><label>Work summary<Textarea name="work_summary" rows={4} maxLength={12000} defaultValue={String(report.work_summary ?? "")} /></label></section>
                <section className="report-form-step"><div className="report-step-heading"><span>03</span><div><h3>Evaluation</h3></div></div><label>Evaluation<Textarea name="evaluation" rows={3} maxLength={8000} defaultValue={String(report.evaluation ?? "")} /></label></section>
                <section className="report-form-step"><div className="report-step-heading"><span>04</span><div><h3>Challenges</h3></div></div><label>Challenges<Textarea name="challenges" rows={3} maxLength={8000} defaultValue={String(report.challenges ?? "")} /></label></section>
                <section className="report-form-step"><div className="report-step-heading"><span>05</span><div><h3>Next plan</h3></div></div><label>Next plan<Textarea name="next_plan" rows={3} maxLength={8000} defaultValue={String(report.next_plan ?? "")} /></label></section>
                <section className="report-form-step"><div className="report-step-heading"><span>06</span><div><h3>Detail laporan bulanan</h3><p>Bagian berstruktur akan ikut tersimpan dalam draft, pratinjau, dan snapshot final.</p></div></div><ReportNarrativeFields type="monthly" details={draftDetails} /></section>
              </> : <>
                <input type="hidden" name="platform" value={source.platform} />
                <section className="report-form-step"><div className="report-step-heading"><span>02</span><div><h3>Data sumber dan publikasi terpilih</h3><p>Pilihan hanya dapat berasal dari client, platform, dan periode laporan.</p></div></div><ReportPerformanceSource records={performanceCandidates as never} defaultSelected={socialItems.map(item => String(item.id ?? "")).filter(Boolean)} reviewed={draftDetails.source_reviewed === true || draftDetails.source_reviewed === "true"} noSourceReason={String(draftDetails.no_source_reason ?? "")} defaultTargets={draftDetails} /></section>
                <section className="report-form-step"><div className="report-step-heading"><span>02</span><div><h3>Performance summary</h3></div></div><label>Summary<Textarea name="summary" rows={3} maxLength={8000} defaultValue={String(report.summary ?? "")} /></label></section>
                <section className="report-form-step"><div className="report-step-heading"><span>03</span><div><h3>Evaluation</h3></div></div><label>Evaluation<Textarea name="evaluation" rows={3} maxLength={8000} defaultValue={String(report.evaluation ?? "")} /></label></section>
                <section className="report-form-step"><div className="report-step-heading"><span>04</span><div><h3>Next plan</h3></div></div><label>Next strategy<Textarea name="next_plan" rows={3} maxLength={8000} defaultValue={String(report.next_plan ?? "")} /></label></section>
                <section className="report-form-step"><div className="report-step-heading"><span>05</span><div><h3>Analisis dan rekomendasi</h3><p>Nilai target diisi manual; metrik aktual tetap berasal dari snapshot Performa Konten.</p></div></div><ReportNarrativeFields type="social" details={draftDetails} /></section>
              </>}
              <div className="report-form-actions"><Link className="ui-button ui-button-secondary" href={ownerHref}>Cancel</Link><a className="ui-button ui-button-secondary" href="#report-document">Preview Report</a><Button type="submit" variant="primary">Save Draft</Button></div>
            </form>}
            {edit && updateAction && <ReportLivePreview
              formId="report-edit-form"
              title={String(draftDetails.report_title ?? reportTitle(type, report))}
              client={clientName}
              period={`${source.periodStart} - ${source.periodEnd}`}
            />}
            <form action={finalizeAction} className="report-finalize-form"><input type="hidden" name="report_id" value={String(report.id)} /><ConfirmSubmitButton className="ui-button ui-button-primary" prompt={`Finalize version ${Number(report.latest_version) + 1}? A fixed snapshot will be stored and cannot be changed.`}>{`Finalize Version ${Number(report.latest_version) + 1}`}</ConfirmSubmitButton></form>
          </div>}
      </div>
    </div>
  </section>;
}

function ReportDocument({
  type, source,
}: {
  type: ReportType;
  source: {
    client: string; periodStart: string; periodEnd: string; periodType: ReportPeriodType; platform: string; accountLabel: string; narrative: Record<string, unknown>;
    details: Record<string, unknown>;
    contents: Array<Record<string, unknown>>; projects: Array<Record<string, unknown>>; schedules: Array<Record<string, unknown>>; tasks: Array<Record<string, unknown>>;
    items: Array<Record<string, unknown>>; metrics?: Record<string, unknown>;
    version?: number; reportDate: string; preparedBy: string;
  };
}) {
  const metricSet = source.metrics;
  const aggregateMetric = (key: string) => source.items.length > 0 && source.items.every(item => typeof item[key] === "number")
    ? source.items.reduce((sum, item) => sum + Number(item[key]), 0)
    : null;
  const reach = aggregateMetric("reach");
  const interactions = ["likes", "comments", "shares", "saves"].every(key => source.items.length > 0 && source.items.every(item => typeof item[key] === "number"))
    ? source.items.reduce((sum, item) => sum + Number(item.likes) + Number(item.comments) + Number(item.shares) + Number(item.saves), 0)
    : null;
  const metrics = metricSet ?? (type === "social" ? {
    publication_count: source.items.length,
    content_count: new Set(source.items.map(item => String((item.schedule as Record<string, unknown> | undefined)?.content_id ?? item.content_id))).size,
    reach,
    impressions: aggregateMetric("impressions"),
    views: aggregateMetric("views"),
    interactions,
    engagement_rate_by_reach: reach && interactions !== null ? Number((interactions / reach * 100).toFixed(2)) : null,
  } : undefined);
  const narrativeLabels: Record<string, string> = { work_summary: "Work summary", summary: "Performance summary", evaluation: "Evaluation", challenges: "Challenges", next_plan: "Next plan" };
  const detailLabels: Record<string, string> = {
    executive_summary: "Executive summary", activity_summary: "Ringkasan aktivitas", client_activity: "Aktivitas per client",
    project_progress: "Progress project", achievements: "Pencapaian", evaluation: "Evaluasi", challenges: "Kendala",
    client_feedback: "Feedback client", recommendations: "Rekomendasi", next_plan: "Rencana periode berikutnya",
    kpi_targets: "Target KPI", content_analysis: "Analisis konten", audience_insights: "Audience insights",
    campaigns: "Campaign", key_insights: "Key insights", conclusion: "Kesimpulan", no_source_reason: "Catatan data sumber",
  };
  const reportTitleValue = typeof source.details.report_title === "string" && source.details.report_title.trim()
    ? source.details.report_title
    : source.client;
  const detailEntries = Object.entries(source.details).filter(([key, value]) => key !== "report_title" && key !== "source_reviewed" && typeof value === "string" && value.trim());
  return <article className="report-document" id="report-document">
    <header className="report-document-brand"><div><strong>BABE AGENCY</strong><small>CONTENT STUDIO · CLIENT REPORTING</small></div><span>{source.version ? `VERSION ${source.version}` : "DRAFT PREVIEW"}</span></header>
    <div className="report-document-title"><p>{type === "monthly" ? "LAPORAN AKTIVITAS" : "LAPORAN MEDIA SOSIAL"} · {periodNames[source.periodType].toUpperCase()}</p><h2>{reportTitleValue}</h2><span>{source.client}{type === "social" ? ` · ${source.platform}${source.accountLabel ? ` · ${source.accountLabel}` : ""}` : ""} · {source.periodStart} - {source.periodEnd}</span></div>
    <div className="report-document-metadata"><div><span>Kategori laporan</span><strong>{type === "monthly" ? "Aktivitas agency dan client" : "Media sosial"}</strong></div><div><span>Jenis periode</span><strong>{periodNames[source.periodType]}</strong></div><div><span>Tanggal mulai</span><strong>{source.periodStart}</strong></div><div><span>Tanggal akhir</span><strong>{source.periodEnd}</strong></div><div><span>Client</span><strong>{source.client}</strong></div><div><span>Disiapkan oleh</span><strong>{source.preparedBy}</strong></div><div><span>Tanggal dibuat</span><strong>{displayDate(source.reportDate)}</strong></div></div>
    {type === "social" && metrics && <section className="report-document-section"><h3>Performance overview</h3><div className="report-document-metrics">
      {(["reach", "impressions", "views", "interactions", "engagement_rate_by_reach"] as const).map(key => <div key={key}><span>{key === "engagement_rate_by_reach" ? "Engagement rate" : `Total ${key}`}</span><strong>{key === "engagement_rate_by_reach" ? metrics[key] == null ? "N/A" : `${String(metrics[key])}%` : number(metrics[key] as number | null)}</strong></div>)}
    </div></section>}
    <section className="report-document-section"><h3>{type === "monthly" ? "Work completed" : "Report narrative"}</h3>
      {Object.entries(source.narrative).map(([key, value]) => typeof value === "string" && value.trim() ? <div className="report-document-copy" key={key}><h4>{narrativeLabels[key] ?? key}</h4><p>{value}</p></div> : null)}
    </section>
    {detailEntries.length > 0 && <section className="report-document-section"><h3>{type === "monthly" ? "Analisis aktivitas agency" : "Analisis media sosial"}</h3>
      {detailEntries.map(([key, value]) => <div className="report-document-copy" key={key}><h4>{detailLabels[key] ?? key.replaceAll("_", " ")}</h4><p>{String(value)}</p></div>)}
    </section>}
    {source.contents.length > 0 && <section className="report-document-section"><h3>Content produced</h3><ul>{source.contents.map((item, index) => <li key={String(item.id ?? index)}>{String(item.title ?? "Content")} · {String(item.content_type ?? "")} · {String(item.status ?? "")}</li>)}</ul></section>}
    {source.projects.length > 0 && <section className="report-document-section"><h3>Project progress</h3><div className="report-document-table"><table><caption className="visually-hidden">Kemajuan proyek dalam laporan</caption><thead><tr><th scope="col">Project</th><th scope="col">Objective</th><th scope="col">Period</th><th scope="col">Deliverables</th><th scope="col">Progress/status</th></tr></thead><tbody>{source.projects.map((project, index) => <tr key={String(project.id ?? index)}><td>{String(project.name ?? "Project")}<br />{String(project.description ?? "")}</td><td>{String(project.objective ?? "Belum tersedia")}</td><td>{String(project.starts_on ?? "-")} - {String(project.ends_on ?? "-")}</td><td>{String(project.deliverables ?? "Belum tersedia")}</td><td>Belum tersedia pada sumber proyek</td></tr>)}</tbody></table></div></section>}
    {source.schedules.length > 0 && <section className="report-document-section"><h3>Publications and schedule</h3><ul>{source.schedules.map((item, index) => <li key={String(item.id ?? index)}>{String(item.platform ?? "Platform")} · {String(item.status ?? "")} · {String(item.published_at ?? item.scheduled_at ?? "-")}</li>)}</ul></section>}
    {source.tasks.length > 0 && <section className="report-document-section"><h3>Agency work</h3><ul>{source.tasks.map((item, index) => <li key={String(item.id ?? index)}>{String(item.title ?? "Task")} · {String(item.status ?? "")} · {String(item.priority ?? "")}</li>)}</ul></section>}
    {source.items.length > 0 && <section className="report-document-section"><h3>Publication performance</h3><div className="report-document-table"><table><caption className="visually-hidden">Performa publikasi konten dalam laporan</caption><thead><tr><th scope="col">Content</th><th scope="col">Platform</th><th scope="col">Published</th><th scope="col">Reach</th><th scope="col">Impressions</th><th scope="col">Views</th><th scope="col">Interactions</th></tr></thead><tbody>{source.items.map((item, index) => {
      const schedule = item.schedule as Record<string, unknown> | undefined;
      const content = item.content as Record<string, unknown> | undefined;
      const interactions = typeof item.interactions === "number" ? item.interactions
        : ["likes", "comments", "shares", "saves"].every(key => typeof item[key] === "number")
          ? Number(item.likes) + Number(item.comments) + Number(item.shares) + Number(item.saves)
          : null;
      return <tr key={String(item.performance_id ?? item.id ?? index)}><td>{String(item.content_title ?? content?.title ?? "Content")}</td><td>{String(item.platform ?? schedule?.platform ?? "")}</td><td>{String(item.published_at ?? schedule?.published_at ?? "-")}</td><td>{number(item.reach as number | null)}</td><td>{number(item.impressions as number | null)}</td><td>{number(item.views as number | null)}</td><td>{number(interactions)}</td></tr>;
    })}</tbody></table></div></section>}
    <footer className="report-document-footer"><span>BABE AGENCY · {type === "monthly" ? "Monthly Report" : "Social Media Report"}</span><span>{source.version ? `Immutable version ${source.version}` : "Draft document preview"}</span></footer>
  </article>;
}
