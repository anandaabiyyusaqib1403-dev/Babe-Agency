import Link from "next/link";
import { Button, EmptyState, Input, Select, Table } from "@/components/ui";
import { WorkspaceShell } from "@/components/workspace-shell";
import { SetupNotice } from "@/components/setup-notice";
import { Feedback } from "@/components/workspace/client-form";
import { ContentBriefDrawerLauncher } from "@/components/workspace/content-brief-drawer-launcher";
import { ScheduleForm } from "@/components/workspace/schedule-form";
import { ProductionScheduleForm } from "@/components/workspace/production-schedule-form";
import { ProductionDrawerPortal } from "@/components/workspace/production-drawer-portal";
import { UnifiedContentCalendar, type UnifiedCalendarEvent } from "@/components/workspace/unified-content-calendar";
import { CalendarExportCenter } from "@/components/workspace/calendar-export-center";
import { WorkflowClose, WorkflowOpen } from "@/components/workspace/workflow-controls";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";
import { contentLabel, hrefWith, priorityLabel, publishingStatuses, validDate } from "@/lib/creative-workflow";

type Params = Record<string, string | string[] | undefined>;
const one = (p: Params, k: string) => typeof p[k] === "string" ? String(p[k]).slice(0, 120) : "";
const statuses = ["planned", "idea", "brief", "pre_production", "in_production", "production", "post_production", "internal_review", "review", "client_review", "revision", "approved", "completed", "published", "cancelled"];
const pageSize = 20;
const schedulePageSize = 1000;
const today = new Date();
const todayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(today);
const dateKey = (date: Date) => date.toISOString().slice(0, 10);
const validMonth = (v: string) => validDate(`${v}-01`) ? v : todayKey.slice(0, 7);

function isMissingSchemaColumnError(error: { code?: string; message?: string } | null | undefined) {
  if (!error) return false;
  const message = String(error.message ?? error).toLowerCase();
  return ["42703", "PGRST200", "PGRST204", "PGRST205"].includes(error.code ?? "")
    || /column .* does not exist|field .* does not exist|missing column|undefined column|attribute .* not found|does not exist in the schema|could not find .*column .*schema cache|relationship .* not found/i.test(message);
}

function calendarErrorWarning(error: { code?: string; message?: string } | null | undefined, resource: string) {
  if (!error) return "";
  const code = error.code ?? "";
  const message = (error.message ?? "").toLowerCase();
  if (["42703", "42P01", "PGRST200", "PGRST202", "PGRST204", "PGRST205"].includes(code)) {
    return `${resource}: struktur database kalender belum tersedia. Terapkan migrasi kalender terbaru dan refresh schema cache Supabase.`;
  }
  if (code === "42501" || code === "PGRST301" || code === "PGRST302") {
    return `${resource}: akses ditolak. Pastikan akun anggota aktif dan izin workspace/RLS sudah benar.`;
  }
  if (code === "PGRST100" || code === "PGRST102") {
    return `${resource}: format query tidak cocok dengan schema kalender. Periksa migrasi dan relasi tabel.`;
  }
  if (/fetch|network|timeout|connection/i.test(message)) {
    return `${resource}: layanan database tidak dapat dijangkau. Periksa koneksi lalu coba lagi.`;
  }
  return `${resource} gagal dimuat. Coba lagi atau hubungi admin workspace.`;
}

export default async function ContentPage({ searchParams }: { searchParams: Promise<Params> }) {
  const ctx = await getActiveWorkspaceContext(); if (!ctx) return <SetupNotice />;
  const params = await searchParams;
  const q = one(params, "q"), clientId = one(params, "client_id"), platform = one(params, "platform"), type = one(params, "content_type"), pillarId = one(params, "pillar_id"), status = one(params, "status"), publicationStatus = one(params, "publication_status");
  const activityType = ["production", "publication"].includes(one(params, "activity_type")) ? one(params, "activity_type") : "all";
  const productionStatus = one(params, "production_status"), picId = one(params, "pic_id"), collaboratorId = one(params, "collaborator_id");
  const view = one(params, "view") === "table" ? "table" : "calendar";
  const wantsProductionForm = one(params, "add") === "production" || !!one(params, "edit_task");
  const wantsPublicationForm = one(params, "add") === "publication" || !!one(params, "edit_publication");
  const requestedMode = one(params, "mode");
  const calendarMode: "month" | "day" | "week" | "agenda" = ["month", "day", "agenda"].includes(requestedMode) ? requestedMode as "month" | "day" | "agenda" : "week";
  const month = validMonth(one(params, "month"));
  const page = Math.max(1, Math.min(10000, Math.floor(Number(one(params, "page")) || 1)));
  const safeQ = q.replace(/[%,()]/g, " ").trim();
  const activeDate = validDate(one(params, "date")) ? one(params, "date") : todayKey;
  const requestedAgendaStart = validDate(one(params, "date_from")) ? one(params, "date_from") : activeDate;
  const startDate = calendarMode === "month" ? startOfWeek(`${month}-01`) : calendarMode === "week" ? startOfWeek(activeDate) : calendarMode === "agenda" ? requestedAgendaStart : activeDate;
  const requestedAgendaEnd = validDate(one(params, "date_to")) && one(params, "date_to") >= startDate ? plusDays(one(params, "date_to"), 1) : plusDays(startDate, 14);
  const agendaEndCapped = requestedAgendaEnd > plusDays(startDate, 90);
  const endDate = calendarMode === "month" ? plusDays(startDate, 42) : calendarMode === "week" ? plusDays(startDate, 7) : calendarMode === "agenda" ? agendaEndCapped ? plusDays(startDate, 90) : requestedAgendaEnd : plusDays(startDate, 1);
  const [clientsResult, pillarsResult, assignmentsResult, quotasResult, membersResult, totalMetric, plannedMetric, productionMetric, publishedMetric] = await Promise.all([
    ctx.supabase.from("clients").select("id,brand_name,status").is("deleted_at", null).order("brand_name").limit(200),
    ctx.supabase.from("content_pillars").select("id,client_id,pillar_name,status").eq("status", "active").order("pillar_name").limit(500),
    ctx.supabase.from("client_packages").select("id,client_id,package_name_snapshot,start_date,end_date").eq("status", "active").limit(200),
    ctx.supabase.from("client_package_quota_usage").select("client_package_id,content_type,quota,used").limit(500),
    ctx.supabase.from("agency_members").select("id,full_name").eq("is_active", true).order("full_name").limit(200),
    ctx.supabase.from("contents").select("id", { count: "exact", head: true }).is("deleted_at", null),
    ctx.supabase.from("contents").select("id", { count: "exact", head: true }).is("deleted_at", null).eq("workflow_status", "planned"),
    ctx.supabase.from("contents").select("id", { count: "exact", head: true }).is("deleted_at", null).in("workflow_status", ["pre_production", "in_production", "production", "post_production"]),
    ctx.supabase.from("contents").select("id", { count: "exact", head: true }).is("deleted_at", null).eq("workflow_status", "published"),
  ]);
  const clients = clientsResult.data, pillars = pillarsResult.data, assignments = assignmentsResult.data, quotas = quotasResult.data, members = membersResult.data;
  const metrics = [totalMetric, plannedMetric, productionMetric, publishedMetric].every(result => !result.error) ? [totalMetric.count ?? 0, plannedMetric.count ?? 0, productionMetric.count ?? 0, publishedMetric.count ?? 0] : null;
  const dateFrom = validDate(one(params, "date_from")) ? one(params, "date_from") : startDate;
  const dateTo = validDate(one(params, "date_to")) && one(params, "date_to") >= dateFrom ? plusDays(one(params, "date_to"), 1) : endDate;
  const rangeStart = dateFrom > startDate ? dateFrom : startDate;
  const rangeEnd = dateTo < endDate ? dateTo : endDate;
  const hasCalendarRange = rangeStart < rangeEnd;
  const [workspaceResult, productionContentResult, publicationContentResult, editTaskResult, editPublicationResult] = await Promise.all([
    ctx.supabase.from("agency_settings").select("id").eq("is_singleton", true).single(),
    wantsProductionForm ? ctx.supabase.from("contents").select("id,title,client_id,content_type").is("deleted_at", null).order("title").limit(500) : Promise.resolve({ data: [], error: null }),
    wantsPublicationForm ? ctx.supabase.from("contents").select("id,title,client_id,content_type").is("deleted_at", null).in("workflow_status", ["approved", "published"]).order("title").limit(500) : Promise.resolve({ data: [], error: null }),
    one(params, "edit_task") ? ctx.supabase.from("work_tasks").select("id,client_id,content_id,title,description,assigned_to,due_date,priority,status,scheduled_start_at,scheduled_end_at,calendar_notes,cancellation_reason,work_task_collaborators(user_id)").eq("id", one(params, "edit_task")).single() : Promise.resolve({ data: null, error: null }),
    one(params, "edit_publication") ? ctx.supabase.from("content_schedules").select("id,content_id,client_id,platform,scheduled_at,publication_status,post_url,responsible_user_id,notes").eq("id", one(params, "edit_publication")).single() : Promise.resolve({ data: null, error: null }),
  ]);

  let calendarQuery = ctx.supabase.from("content_schedules").select("id,content_id,client_id,platform,scheduled_at,publication_status,responsible_user_id,notes,contents!inner(title,workflow_status,content_type)", { count: "exact" }).is("contents.deleted_at", null).gte("scheduled_at", `${rangeStart}T00:00:00+07:00`).lt("scheduled_at", `${rangeEnd}T00:00:00+07:00`).order("scheduled_at").order("id");
  if (clientId) calendarQuery = calendarQuery.eq("client_id", clientId);
  if (platform && activityType !== "production") calendarQuery = calendarQuery.eq("platform", platform);
  if (type) calendarQuery = calendarQuery.eq("contents.content_type", type);
  if (statuses.includes(status)) calendarQuery = calendarQuery.eq("contents.workflow_status", status);
  if (publishingStatuses.includes(publicationStatus as typeof publishingStatuses[number])) calendarQuery = calendarQuery.eq("publication_status", publicationStatus);
  if (pillarId) calendarQuery = calendarQuery.eq("contents.pillar_id", pillarId);
  if (safeQ) calendarQuery = calendarQuery.ilike("contents.title", `%${safeQ}%`);
  if (picId) calendarQuery = calendarQuery.eq("responsible_user_id", picId);
  const loadPublications = view === "calendar" && hasCalendarRange && activityType !== "production" && !collaboratorId;
  const publicationQuery = loadPublications ? calendarQuery.range(0, schedulePageSize - 1) : Promise.resolve({ data: [], error: null, count: 0 });
  const contentRelation = type || platform || pillarId || statuses.includes(status)
    ? "contents!inner(id,title,content_type,workflow_status,platform,pillar_id)"
    : "contents(id,title,content_type,workflow_status,platform,pillar_id)";
  const productionRangeFilter = [
    `and(scheduled_start_at.is.null,due_date.gte.${rangeStart},due_date.lt.${rangeEnd})`,
    `and(scheduled_start_at.not.is.null,scheduled_start_at.gte.${rangeStart}T00:00:00+07:00,scheduled_start_at.lt.${rangeEnd}T00:00:00+07:00,scheduled_end_at.is.null)`,
    `and(scheduled_start_at.not.is.null,scheduled_start_at.lt.${rangeEnd}T00:00:00+07:00,scheduled_end_at.gt.${rangeStart}T00:00:00+07:00)`,
  ].join(",");
  let productionQuery = ctx.supabase.from("work_tasks").select(`id,workspace_id,task_code,client_id,content_id,title,description,assigned_to,due_date,priority,status,cancellation_reason,scheduled_start_at,scheduled_end_at,calendar_notes,work_task_collaborators(user_id,agency_members!work_task_collaborators_user_id_fkey(full_name)),clients(brand_name),${contentRelation}`, { count: "exact" }).eq("workspace_id", workspaceResult.data?.id ?? "00000000-0000-0000-0000-000000000000").or(productionRangeFilter).order("scheduled_start_at").order("id");
  const taskStatus = ({ planned: "todo", in_progress: "in_progress", in_review: "review", revision_required: "revision", completed: "done", cancelled: "cancelled" } as Record<string, string>)[productionStatus];
  if (clientId) productionQuery = productionQuery.eq("client_id", clientId);
  if (picId) productionQuery = productionQuery.eq("assigned_to", picId);
  if (taskStatus) productionQuery = productionQuery.eq("status", taskStatus);
  if (statuses.includes(status)) productionQuery = productionQuery.eq("contents.workflow_status", status);
  if (type) productionQuery = productionQuery.eq("contents.content_type", type);
  if (safeQ) productionQuery = productionQuery.ilike("title", `%${safeQ}%`);
  if (platform) productionQuery = productionQuery.eq("contents.platform", platform);
  if (pillarId) productionQuery = productionQuery.eq("contents.pillar_id", pillarId);
  const loadProduction = view === "calendar" && hasCalendarRange && activityType !== "publication";
  const productionFetch = loadProduction && !workspaceResult.error ? productionQuery.range(0, schedulePageSize - 1) : Promise.resolve({ data: [], error: loadProduction ? workspaceResult.error : null, count: 0 });

  let publicationResult = loadPublications ? await publicationQuery : { data: [], error: null, count: 0 };
  let publicationLegacyFallbackUsed = false;
  if (loadPublications && publicationResult.error && isMissingSchemaColumnError(publicationResult.error)) {
    console.error("[content-calendar] publication schema fallback used", { code: publicationResult.error.code ?? "UNKNOWN" });
    const legacyCalendarQuery = ctx.supabase.from("content_schedules").select("id,content_id,client_id,platform,scheduled_at,publication_status,contents!inner(title,workflow_status,content_type)", { count: "exact" }).is("contents.deleted_at", null).gte("scheduled_at", `${rangeStart}T00:00:00+07:00`).lt("scheduled_at", `${rangeEnd}T00:00:00+07:00`).order("scheduled_at").order("id");
    const legacyPublicationFilters = [
      { active: !!clientId, apply: (query: typeof legacyCalendarQuery) => query.eq("client_id", clientId) },
      { active: !!(platform && activityType !== "production"), apply: (query: typeof legacyCalendarQuery) => query.eq("platform", platform) },
      { active: !!type, apply: (query: typeof legacyCalendarQuery) => query.eq("contents.content_type", type) },
      { active: statuses.includes(status), apply: (query: typeof legacyCalendarQuery) => query.eq("contents.workflow_status", status) },
      { active: !!(publishingStatuses.includes(publicationStatus as typeof publishingStatuses[number])), apply: (query: typeof legacyCalendarQuery) => query.eq("publication_status", publicationStatus) },
      { active: !!pillarId, apply: (query: typeof legacyCalendarQuery) => query.eq("contents.pillar_id", pillarId) },
      { active: !!safeQ, apply: (query: typeof legacyCalendarQuery) => query.ilike("contents.title", `%${safeQ}%`) },
    ].reduce((query, filter) => filter.active ? filter.apply(query) : query, legacyCalendarQuery);
    publicationResult = await legacyPublicationFilters.range(0, schedulePageSize - 1);
    publicationLegacyFallbackUsed = !publicationResult.error;
  }

  let productionResult = loadProduction && !workspaceResult.error ? await productionFetch : { data: [], error: loadProduction ? workspaceResult.error : null, count: 0 };
  let productionLegacyFallbackUsed = false;
  if (loadProduction && productionResult.error && isMissingSchemaColumnError(productionResult.error)) {
    console.error("[content-calendar] production schema fallback used", { code: productionResult.error.code ?? "UNKNOWN" });
    const hasContentFilters = !!(type || platform || pillarId || statuses.includes(status));
    if (!hasContentFilters) {
      let legacyProductionQuery = ctx.supabase.from("work_tasks").select("id,workspace_id,task_code,client_id,title,description,assigned_to,due_date,priority,status,cancellation_reason,work_task_collaborators(user_id,agency_members!work_task_collaborators_user_id_fkey(full_name)),clients(brand_name)", { count: "exact" }).eq("workspace_id", workspaceResult.data?.id ?? "00000000-0000-0000-0000-000000000000").gte("due_date", rangeStart).lt("due_date", rangeEnd).order("due_date").order("id");
      const legacyTaskStatus = ({ planned: "todo", in_progress: "in_progress", in_review: "review", revision_required: "revision", completed: "done", cancelled: "cancelled" } as Record<string, string>)[productionStatus];
      if (clientId) legacyProductionQuery = legacyProductionQuery.eq("client_id", clientId);
      if (picId) legacyProductionQuery = legacyProductionQuery.eq("assigned_to", picId);
      if (legacyTaskStatus) legacyProductionQuery = legacyProductionQuery.eq("status", legacyTaskStatus);
      if (safeQ) legacyProductionQuery = legacyProductionQuery.ilike("title", `%${safeQ}%`);
      const legacyProductionResult = await legacyProductionQuery.range(0, schedulePageSize - 1);
      productionResult = {
        ...legacyProductionResult,
        data: legacyProductionResult.data?.map(task => ({
          ...task,
          content_id: null,
          contents: null,
          scheduled_start_at: null,
          scheduled_end_at: null,
          calendar_notes: "",
        })) ?? null,
      };
      productionLegacyFallbackUsed = !legacyProductionResult.error;
    }
  }
  const monthSchedules = publicationResult.data ?? [];
  const calendarCount = publicationResult.count ?? 0;
  const productionTasks = productionResult.data ?? [];
  const productionError = loadProduction ? productionResult.error || workspaceResult.error : null;
  const approvalResult = monthSchedules.length
    ? await ctx.supabase.from("content_approvals").select("content_id,approval_status,submitted_at").in("content_id", [...new Set(monthSchedules.map(row => row.content_id))]).order("submitted_at", { ascending: false })
    : { data: [], error: null };
  const sort = one(params, "sort");
  const hasScheduleFilter = !!(platform || publicationStatus || validDate(one(params, "date_from")) || validDate(one(params, "date_to")));
  let contentQuery = ctx.supabase.from("contents").select(hasScheduleFilter ? "id,title,client_id,content_type,platform,pillar_id,assigned_to,workflow_status,priority,updated_at,matching_schedules:content_schedules!inner(id)" : "id,title,client_id,content_type,platform,pillar_id,assigned_to,workflow_status,priority,updated_at", { count: "exact" }).is("deleted_at", null).order(sort === "title" ? "title" : sort === "priority" ? "priority" : "created_at", { ascending: sort === "title" || sort === "oldest" }).order("id");
  if (clientId) contentQuery = contentQuery.eq("client_id", clientId);
  if (type) contentQuery = contentQuery.eq("content_type", type);
  if (pillarId) contentQuery = contentQuery.eq("pillar_id", pillarId);
  if (statuses.includes(status)) contentQuery = contentQuery.eq("workflow_status", status);
  if (safeQ) contentQuery = contentQuery.ilike("title", `%${safeQ}%`);
  if (platform) contentQuery = contentQuery.eq("matching_schedules.platform", platform);
  if (publishingStatuses.includes(publicationStatus as typeof publishingStatuses[number])) contentQuery = contentQuery.eq("matching_schedules.publication_status", publicationStatus);
  if (validDate(one(params, "date_from"))) contentQuery = contentQuery.gte("matching_schedules.scheduled_at", `${one(params, "date_from")}T00:00:00+07:00`);
  if (validDate(one(params, "date_to"))) contentQuery = contentQuery.lt("matching_schedules.scheduled_at", `${plusDays(one(params, "date_to"), 1)}T00:00:00+07:00`);
  const { data: contentRows, count, error } = await contentQuery.range((page - 1) * pageSize, page * pageSize - 1).overrideTypes<Array<{ id: string; title: string; client_id: string; content_type: string; platform: string | null; pillar_id: string | null; assigned_to: string | null; workflow_status: string; priority: number; updated_at: string }>, { merge: false }>();
  const contentIds = (contentRows ?? []).map(row => row.id);
  const schedulePage = view === "table" && contentIds.length ? await ctx.supabase.from("content_schedules").select("id,content_id,client_id,platform,scheduled_at,publication_status,published_at").in("content_id", contentIds).order("scheduled_at", { ascending: false, nullsFirst: false }).limit(1000) : { data: [], error: null };
  const visibleScheduleRows = schedulePage.data ?? [];
  const scheduleByContent = new Map<string, typeof visibleScheduleRows>();
  for (const row of visibleScheduleRows) scheduleByContent.set(row.content_id, [...(scheduleByContent.get(row.content_id) ?? []), row]);
  const clientsById = new Map((clients ?? []).map(row => [row.id, row]));
  const pillarsById = new Map((pillars ?? []).map(row => [row.id, row]));
  const pages = Math.max(1, Math.ceil((count ?? 0) / pageSize));
  const filterHref = (nextPage: number) => hrefWith("/content", params, { page: String(nextPage), view, mode: calendarMode, month, sort });
  const clientNames = new Map((clients ?? []).map(row => [row.id, row.brand_name]));
  const membersById = new Map((members ?? []).map(row => [row.id, row.full_name]));
  const approvalByContent = new Map<string, string>();
  for (const approval of approvalResult.data ?? []) if (!approvalByContent.has(approval.content_id)) approvalByContent.set(approval.content_id, approval.approval_status);
  const filteredProductionTasks = collaboratorId
    ? productionTasks.filter(task => task.work_task_collaborators?.some((collaborator: { user_id: string }) => collaborator.user_id === collaboratorId))
    : productionTasks;
  const calendarEvents: UnifiedCalendarEvent[] = [
    ...(activityType !== "publication" ? filteredProductionTasks.map(task => {
      const content = relation<{ id: string; title: string; content_type: string; platform: string | null; workflow_status: string }>(task.contents);
      const client = relation<{ brand_name: string }>(task.clients);
      const collaborators = (task.work_task_collaborators ?? []).map((item: { user_id: string; agency_members: { full_name: string } | { full_name: string }[] | null }) => {
        const member = relation<{ full_name: string }>(item.agency_members);
        return member?.full_name;
      }).filter((name: string | undefined): name is string => !!name);
      const productionLabels: Record<string, string> = { todo: "planned", in_progress: "in_progress", review: "in_review", revision: "revision_required", done: "completed", cancelled: "cancelled" };
      const startAt = task.scheduled_start_at ?? (task.due_date ? `${task.due_date}T00:00:00+07:00` : "");
      const endAt = task.scheduled_end_at ?? (startAt || (task.due_date ? `${task.due_date}T00:00:00+07:00` : null));
      return {
        id: `production:${task.id}`,
        type: "production" as const,
        recordId: task.id,
        contentId: task.content_id,
        clientId: task.client_id,
        clientName: client?.brand_name ?? "Internal agency",
        title: task.title,
        contentTitle: content?.title ?? null,
        contentType: content?.content_type ?? null,
        platform: content?.platform ?? null,
        startAt,
        endAt,
        picName: membersById.get(task.assigned_to) ?? "PIC belum ditentukan",
        collaboratorNames: collaborators,
        status: productionLabels[task.status] ?? task.status,
        priority: task.priority,
        approvalStatus: null,
        taskCode: task.task_code,
      };
    }) : []),
    ...(activityType !== "production" && !collaboratorId ? monthSchedules.filter(schedule => schedule.scheduled_at).map(schedule => {
      const content = relation<{ title: string; content_type: string; workflow_status: string }>(schedule.contents);
      return {
        id: `publication:${schedule.id}`,
        type: "publication" as const,
        recordId: schedule.id,
        contentId: schedule.content_id,
        clientId: schedule.client_id,
        clientName: clientNames.get(schedule.client_id) ?? "Client",
        title: content?.title ?? "Konten",
        contentTitle: null,
        contentType: content?.content_type ?? null,
        platform: schedule.platform,
        startAt: schedule.scheduled_at as string,
        endAt: null,
        picName: membersById.get(schedule.responsible_user_id ?? "") ?? "Belum ditentukan",
        collaboratorNames: [],
        status: schedule.publication_status,
        priority: null,
        approvalStatus: approvalByContent.get(schedule.content_id) ?? null,
        taskCode: null,
      };
    }) : []),
  ];
  const calendarLoadError = Boolean(
    loadPublications && (publicationResult.error || publicationLegacyFallbackUsed)
    || loadProduction && (productionError || productionLegacyFallbackUsed)
    || loadPublications && monthSchedules.length > 0 && approvalResult.error
    || clientsResult.error
    || membersResult.error,
  );
  const partialWarnings = [
    calendarMode === "agenda" && agendaEndCapped ? "Agenda dibatasi hingga 90 hari. Persempit rentang tanggal untuk melihat seluruh data." : "",
    loadPublications && publicationLegacyFallbackUsed ? "Jadwal publikasi dimuat tanpa PIC/catatan karena migrasi schema belum lengkap. Terapkan migrasi kalender terbaru." : "",
    loadPublications && publicationResult.error ? calendarErrorWarning(publicationResult.error, "Jadwal publikasi") : loadPublications && calendarCount > schedulePageSize ? `Jadwal publikasi dibatasi ${schedulePageSize} aktivitas; persempit rentang atau filter.` : "",
    loadProduction && productionLegacyFallbackUsed ? "Tugas produksi ditampilkan berdasarkan deadline, bukan blok jadwal. Terapkan migrasi kalender terbaru untuk memuat jadwal produksi yang sebenarnya." : "",
    loadProduction && productionError ? calendarErrorWarning(productionError, "Jadwal produksi") : loadProduction && (productionResult.count ?? 0) > schedulePageSize ? `Jadwal produksi dibatasi ${schedulePageSize} aktivitas; persempit rentang atau filter.` : "",
    loadPublications && monthSchedules.length > 0 && approvalResult.error ? calendarErrorWarning(approvalResult.error, "Status approval") : "",
    clientsResult.error ? calendarErrorWarning(clientsResult.error, "Nama client") : "",
    membersResult.error ? calendarErrorWarning(membersResult.error, "Nama PIC dan kolaborator") : "",
  ].filter(Boolean);
  const resetHref = hrefWith("/content", params, { q: "", client_id: "", platform: "", content_type: "", pillar_id: "", status: "", activity_type: "", production_status: "", publication_status: "", pic_id: "", collaborator_id: "", date_from: "", date_to: "", sort: "", page: "1" });
  const pageForView = (nextView: string) => hrefWith("/content", params, { view: nextView, page: "1", status: "", publication_status: "" });
  const addProductionHref = hrefWith("/content", params, { view: "calendar", add: "production" });
  const addPublicationHref = hrefWith("/content", params, { view: "calendar", add: "publication" });
  const taskData = editTaskResult.data;
  const taskToEdit = taskData ? {
    id: taskData.id,
    client_id: taskData.client_id,
    content_id: taskData.content_id,
    title: taskData.title,
    description: taskData.description,
    assigned_to: taskData.assigned_to ?? "",
    due_date: taskData.due_date ?? todayKey,
    priority: taskData.priority,
    status: taskData.status,
    scheduled_start_at: taskData.scheduled_start_at ?? "",
    scheduled_end_at: taskData.scheduled_end_at ?? "",
    calendar_notes: taskData.calendar_notes ?? "",
    cancellation_reason: taskData.cancellation_reason,
    work_task_collaborators: taskData.work_task_collaborators ?? [],
  } : undefined;
  const publicationToEdit = editPublicationResult.data ? {
    ...editPublicationResult.data,
    post_url: editPublicationResult.data.post_url ?? null,
    responsible_user_id: editPublicationResult.data.responsible_user_id ?? null,
    notes: editPublicationResult.data.notes ?? "",
  } : undefined;
  const productionFormContents = (productionContentResult.data ?? []).map(content => ({
    id: content.id, title: content.title, client_id: content.client_id, content_type: content.content_type,
  }));
  const activeClients = (clients ?? []).filter(client => client.status === "active");
  const publicationFormContents = (publicationContentResult.data ?? []).map(content => ({
    id: content.id,
    title: content.title,
    content_type: content.content_type,
    client_name: clientNames.get(content.client_id) ?? "Client",
  }));

  return <WorkspaceShell title="Kalender konten" section="Konten & publikasi / Content Studio / Kalender konten" memberName={ctx.member.full_name} memberEmail={ctx.member.email} hidePageHeading>
    <div className="workspace-page workflow-page planner-page">
      <header className="planner-page-header">
        <div><p className="planner-eyebrow">CONTENT STUDIO</p><h1>Kalender Konten</h1><p>Kelola jadwal produksi dan publikasi konten seluruh client BABE AGENCY.</p></div>
        <div className="calendar-page-actions">
          {view === "calendar" && <CalendarExportCenter
            clients={(clients ?? []).map(client => ({ id: client.id, brand_name: client.brand_name }))}
            selectedClientId={clientId}
            selectedDate={activeDate}
            selectedMonth={month}
            currentMode={calendarMode}
            filters={{ platform, activityType, picId, collaboratorId, status, productionStatus, publicationStatus }}
          />}
          <details className="calendar-add-activity-selector" id="calendar-add-activity">
            <summary className="ui-button ui-button-primary">Tambah aktivitas</summary>
            <div><Link href={addProductionHref}>Jadwal produksi</Link><Link href={addPublicationHref}>Jadwal publikasi</Link></div>
          </details>
          <ContentBriefDrawerLauncher
            clients={(clients ?? []).map((client) => ({
              id: client.id,
              name: client.brand_name,
            }))}
            pillars={(pillars ?? []).map((pillar) => ({
              id: pillar.id,
              clientId: pillar.client_id,
              name: pillar.pillar_name,
            }))}
            assignments={(assignments ?? []).map((assignment) => ({
              id: assignment.id,
              clientId: assignment.client_id,
              packageName: assignment.package_name_snapshot,
              startDate: assignment.start_date,
              endDate: assignment.end_date,
            }))}
            quotas={(quotas ?? []).map((quota) => ({
              clientPackageId: quota.client_package_id,
              contentType: quota.content_type,
              quota: quota.quota,
              used: quota.used,
            }))}
            members={(members ?? []).map((member) => ({
              id: member.id,
              name: member.full_name,
            }))}
            initialClientId={clientId}
            initialOpen={Boolean(one(params, "error")) && !one(params, "add") && !one(params, "edit_task") && !one(params, "edit_publication")}
            errorMessage={one(params, "error")}
          />
        </div>
      </header>
      <Feedback saved={one(params, "saved")} />
      {one(params, "warning") === "duplicate" && <p className="publishing-duplicate-warning" role="status">Jadwal serupa berhasil dibuat. Jadwal tetap tersimpan; pastikan duplikasi ini memang disengaja.</p>}

      {view === "calendar" && <>
        {(one(params, "add") === "production" || one(params, "edit_task")) && <ProductionDrawerPortal><details id="calendar-production-form" className="publishing-drawer" open>
          <WorkflowClose target="calendar-production-form" className="publishing-drawer-backdrop" aria-label="Tutup form produksi" tabIndex={-1}>Tutup</WorkflowClose>
          <section className="publishing-drawer-panel" role="dialog" aria-modal="true" aria-labelledby="calendar-production-title">
            <header><div><p className="publishing-drawer-eyebrow">JADWAL PRODUKSI</p><h2 id="calendar-production-title">{taskToEdit ? "Edit aktivitas produksi" : "Aktivitas produksi baru"}</h2><p>Blok waktu produksi terpisah dari deadline Weekly Work Planner.</p></div><WorkflowClose target="calendar-production-form" className="publishing-drawer-close" aria-label="Tutup form produksi">×</WorkflowClose></header>
            <div className="publishing-drawer-body">
              {one(params, "error") && <p className="workspace-inline-error" role="alert">{one(params, "error")}</p>}
              {editTaskResult.error && <p className="workspace-inline-error" role="alert">Aktivitas produksi gagal dimuat. Tutup lalu coba lagi dari kalender.</p>}
              {productionContentResult.error && <p className="workspace-inline-error" role="alert">Daftar konten terkait gagal dimuat; aktivitas produksi tidak dapat dipautkan ke konten saat ini.</p>}
              {members?.length ? <ProductionScheduleForm clients={activeClients} contents={productionFormContents} members={members} task={taskToEdit} today={todayKey} drawerId="calendar-production-form" /> : <p className="workspace-inline-error" role="alert">Daftar anggota workspace gagal dimuat. Jadwal produksi tidak dapat ditugaskan.</p>}
            </div>
          </section>
        </details></ProductionDrawerPortal>}
        {(one(params, "add") === "publication" || one(params, "edit_publication")) && <ProductionDrawerPortal><details id="calendar-publication-form" className="publishing-drawer" open>
          <WorkflowClose target="calendar-publication-form" className="publishing-drawer-backdrop" aria-label="Tutup form publikasi" tabIndex={-1}>Tutup</WorkflowClose>
          <section className="publishing-drawer-panel" role="dialog" aria-modal="true" aria-labelledby="calendar-publication-title">
            <header><div><p className="publishing-drawer-eyebrow">JADWAL PUBLIKASI</p><h2 id="calendar-publication-title">{publicationToEdit ? "Edit jadwal publikasi" : "Jadwal publikasi baru"}</h2><p>Jadwal ini tetap terhubung ke konten yang sudah disetujui.</p></div><WorkflowClose target="calendar-publication-form" className="publishing-drawer-close" aria-label="Tutup form publikasi">×</WorkflowClose></header>
            <div className="publishing-drawer-body">
              {one(params, "error") && <p className="workspace-inline-error" role="alert">{one(params, "error")}</p>}
              {(editPublicationResult.error || publicationContentResult.error) && <p className="workspace-inline-error" role="alert">Data jadwal atau konten gagal dimuat. Coba muat ulang halaman.</p>}
              {members?.length ? <ScheduleForm contents={publicationFormContents} members={members} schedule={publicationToEdit} drawerId="calendar-publication-form" returnTo="/content" /> : <p className="workspace-inline-error" role="alert">Daftar anggota workspace gagal dimuat. PIC publikasi tidak dapat dipilih.</p>}
            </div>
          </section>
        </details></ProductionDrawerPortal>}
      </>}

      {metrics && <section className="planner-metrics" aria-label="Ringkasan konten">
        {[["Semua konten", metrics[0]], ["Direncanakan", metrics[1]], ["Dalam produksi", metrics[2]], ["Sudah tayang", metrics[3]]].map(([label, value]) => <article className="planner-metric" key={String(label)}><span>{String(label)}</span><strong>{number(Number(value))}</strong></article>)}
      </section>}

      <section className="workspace-panel planner-filter-panel">
        <form className="planner-filter-form" action="/content" role="search" aria-label="Cari dan filter konten">
          <div className="planner-primary-filters">
            <label>Cari konten<Input type="search" name="q" defaultValue={q} placeholder="Cari berdasarkan judul" /></label>
            <label>Client<Select name="client_id" defaultValue={clientId}><option value="">Semua client</option>{clients?.map(row => <option key={row.id} value={row.id}>{row.brand_name}</option>)}</Select></label>
            <label>Platform<Input name="platform" list="planner-platforms" defaultValue={platform} placeholder="Semua platform" /><datalist id="planner-platforms">{["Instagram", "TikTok", "Facebook", "YouTube", "LinkedIn"].map(value => <option key={value} value={value} />)}</datalist></label>
            {view === "calendar" && <>
              <label>Jenis aktivitas<Select name="activity_type" defaultValue={activityType}><option value="all">Semua aktivitas</option><option value="production">Produksi saja</option><option value="publication">Publikasi saja</option></Select></label>
              <label>Main PIC<Select name="pic_id" defaultValue={picId}><option value="">Semua PIC</option>{members?.map(member => <option key={member.id} value={member.id}>{member.full_name}</option>)}</Select></label>
            </>}
          </div>
          <details className="planner-advanced-filters">
            <summary>Filter lainnya</summary>
            <div className="planner-advanced-filter-grid">
              <label>Jenis konten<Input name="content_type" list="planner-types" defaultValue={type} placeholder="Semua jenis" /><datalist id="planner-types">{[...new Set([...(quotas ?? []).map(quota => quota.content_type), "Reels", "Carousel", "Single Feed", "Story"])].map(value => <option key={value} value={value} />)}</datalist></label>
              <label>Pilar konten<Select name="pillar_id" defaultValue={pillarId}><option value="">Semua pilar</option>{pillars?.map(row => <option key={row.id} value={row.id}>{clientsById.get(row.client_id)?.brand_name} · {row.pillar_name}</option>)}</Select></label>
              {view === "calendar" ? <>
                <label>Status konten<Select name="status" defaultValue={status}><option value="">Semua status konten</option>{statuses.map(value => <option key={value} value={value}>{title(value)}</option>)}</Select></label>
                <label>Status produksi<Select name="production_status" defaultValue={productionStatus}><option value="">Semua status produksi</option>{[["planned", "Planned"], ["in_progress", "In Progress"], ["in_review", "In Review"], ["revision_required", "Revision Required"], ["completed", "Completed"], ["cancelled", "Cancelled"]].map(([value, name]) => <option key={value} value={value}>{name}</option>)}</Select></label>
                <label>Status publikasi<Select name="publication_status" defaultValue={publicationStatus}><option value="">Semua status publikasi</option>{publishingStatuses.map(value => <option key={value} value={value}>{title(value)}</option>)}</Select></label>
                <label>Kolaborator<Select name="collaborator_id" defaultValue={collaboratorId}><option value="">Semua kolaborator</option>{members?.map(member => <option key={member.id} value={member.id}>{member.full_name}</option>)}</Select></label>
              </> : <label>Status produksi<Select name="status" defaultValue={status}><option value="">Semua status</option>{statuses.map(value => <option key={value} value={value}>{title(value)}</option>)}</Select></label>}
              <label>Dari tanggal<Input type="date" name="date_from" defaultValue={one(params, "date_from")} /></label>
              <label>Sampai tanggal<Input type="date" name="date_to" defaultValue={one(params, "date_to")} /></label>
              {view === "table" && <label>Urutkan<Select name="sort" defaultValue={sort}><option value="">Terbaru</option><option value="oldest">Terlama</option><option value="title">Judul A–Z</option><option value="priority">Prioritas tertinggi</option></Select></label>}
            </div>
            <div className="planner-mobile-filter-actions"><Button type="submit" variant="primary">Terapkan filter</Button><Link className="workspace-reset-link" href={resetHref}>Hapus filter</Link></div>
          </details>
          <input type="hidden" name="view" value={view} />
          <input type="hidden" name="mode" value={calendarMode} />
          <input type="hidden" name="month" value={month} />
          {view === "calendar" && <input type="hidden" name="date" value={activeDate} />}
          <div className="planner-filter-actions"><Button type="submit" variant="primary">Terapkan filter</Button><Link className="workspace-reset-link" href={resetHref}>Hapus filter</Link></div>
        </form>
      </section>

      <div className="planner-workspace-heading">
        <nav className="planner-view-toggle" aria-label="Tampilan konten"><Link aria-current={view === "table" ? "page" : undefined} href={pageForView("table")}>Daftar konten</Link><Link aria-current={view === "calendar" ? "page" : undefined} href={pageForView("calendar")}>Kalender</Link></nav>
        {view === "table" ? <p>{number(count ?? 0)} konten · Halaman {page} dari {pages}</p> : <p>{number(calendarEvents.length)} aktivitas pada periode ini</p>}
      </div>

      {view === "table" ? <section className="workspace-panel planner-results-panel">
        <div className="workspace-panel-header"><div><h2>Daftar konten</h2></div></div>
        {error || schedulePage.error ? <p className="workspace-inline-error" role="alert">Daftar konten belum bisa dimuat. Coba lagi sebentar.</p> : contentRows?.length ? <div className="workflow-planner-results">
          <Table label="Daftar konten">
            <thead><tr><th>ID konten</th><th>Judul</th><th>Client</th><th>Pilar</th><th>Jenis</th><th>Platform</th><th>Status produksi</th><th>Jadwal tayang</th><th>PIC</th><th>Aksi</th></tr></thead>
            <tbody>{contentRows.map(row => {
              const schedules = scheduleByContent.get(row.id) ?? [];
              const displaySchedules = schedules.slice(0, 2);
              return <tr key={row.id}>
                <td><small className="planner-content-id" title={row.id}>{contentLabel(row.id)}</small></td>
                <td className="planner-title-cell"><Link className="workspace-primary-link" href={`/content/${row.id}`} title={row.title}>{row.title}</Link></td>
                <td>{clientsById.get(row.client_id)?.brand_name ?? "Client"}</td>
                <td>{pillarsById.get(row.pillar_id)?.pillar_name ?? "-"}</td>
                <td>{row.content_type}</td>
                <td>{[...new Set(schedules.map(schedule => schedule.platform))].join(", ") || row.platform || "-"}</td>
                <td><span className={`workspace-status-badge workspace-status-${row.workflow_status}`}>{title(row.workflow_status)}</span></td>
                <td>{schedules.length ? <div className="planner-schedule-list">{displaySchedules.map(schedule => <span key={schedule.id}>{schedule.scheduled_at ? `${dateTime(schedule.scheduled_at)} · ${title(schedule.publication_status)}` : `Belum dijadwalkan · ${title(schedule.publication_status)}`}</span>)}{schedules.length > displaySchedules.length && <span>+{schedules.length - displaySchedules.length} lainnya</span>}</div> : <span className="planner-muted">Belum dijadwalkan</span>}</td>
                <td>{membersById.get(row.assigned_to ?? "") ?? "Belum ditentukan"}</td>
                <td><Link className="planner-row-action" href={`/content/${row.id}`}>Lihat detail</Link></td>
              </tr>;
            })}</tbody>
          </Table>
          <div className="workflow-planner-mobile">{contentRows.map(row => <article className="planner-content-card" key={row.id}>
            <div><small>{contentLabel(row.id)}</small><span className={`workspace-status-badge workspace-status-${row.workflow_status}`}>{title(row.workflow_status)}</span></div>
            <h3><Link href={`/content/${row.id}`}>{row.title}</Link></h3>
            <p>{clientsById.get(row.client_id)?.brand_name ?? "Client"} · {row.content_type} · {row.platform ?? "Platform belum dipilih"}</p>
            <p>{membersById.get(row.assigned_to ?? "") ?? "PIC belum ditentukan"} · Prioritas {priorityLabel(row.priority).toLowerCase()}</p>
            <Link className="ui-button" href={`/content/${row.id}`}>Lihat konten</Link>
          </article>)}</div>
        </div> : <EmptyState title="Belum ada konten yang cocok">Coba ubah filter.</EmptyState>}
        <nav className="workspace-pagination" aria-label="Navigasi konten"><span>{number(count ?? 0)} konten · Halaman {page} dari {pages}</span>{page > 1 && <Link href={filterHref(page - 1)}>Sebelumnya</Link>}{page < pages && <Link href={filterHref(page + 1)}>Berikutnya</Link>}</nav>
      </section> : <section className="planner-calendar-panel">
        <UnifiedContentCalendar
          events={calendarEvents}
          start={startDate}
          days={calendarMode === "month" ? 42 : calendarMode === "week" ? 7 : calendarMode === "agenda" ? Math.max(1, Math.round((new Date(`${endDate}T00:00:00Z`).getTime() - new Date(`${startDate}T00:00:00Z`).getTime()) / 86_400_000)) : 1}
          mode={calendarMode}
          month={month}
          today={todayKey}
          params={Object.fromEntries(Object.entries(params).filter((entry): entry is [string, string] => typeof entry[1] === "string" && !["saved", "error", "add", "edit_task", "edit_publication"].includes(entry[0])))}
          partialWarnings={partialWarnings}
          hasLoadError={calendarLoadError}
        />
      </section>}
    </div>
  </WorkspaceShell>;
}

function relation<T>(value: T | T[] | null | undefined): T | null { return Array.isArray(value) ? value[0] ?? null : value ?? null; }
function startOfWeek(value: string) { const date = new Date(`${value}T00:00:00Z`); date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7)); return dateKey(date); }
function plusDays(value: string, days: number) { const date = new Date(`${value}T00:00:00Z`); date.setUTCDate(date.getUTCDate() + days); return dateKey(date); }
function dateTime(value: string) { return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" }).format(new Date(value)); }
function title(value: string) {
  const labels: Record<string, string> = {
    planned: "Direncanakan", idea: "Ide", brief: "Brief", pre_production: "Pra-produksi",
    in_production: "Dalam produksi", production: "Dalam produksi", post_production: "Pasca-produksi",
    internal_review: "Review tim", review: "Review", client_review: "Review client",
    revision: "Revisi", approved: "Disetujui", completed: "Selesai", published: "Sudah tayang",
    scheduled: "Terjadwal", ready_to_publish: "Siap tayang", rescheduled: "Dijadwalkan ulang",
    cancelled: "Dibatalkan", failed: "Gagal", in_progress: "Dalam produksi",
    in_review: "Dalam review", revision_required: "Perlu revisi",
  };
  return labels[value] ?? value.replaceAll("_", " ").replace(/(^|\s)\S/g, match => match.toUpperCase());
}
function number(value: number) { return new Intl.NumberFormat("id-ID").format(value); }
