"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { reportPeriodValue, resolveReportPeriod, type ReportPeriodType } from "@/lib/report-period";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";
import { canManageOperationalArchives } from "@/lib/workspace-permissions";

const taskSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(4000).optional(),
  category: z.enum(["agency_task", "client_task"]),
  responsibility: z.enum(["agency", "client", "external"]),
  client_id: z.string().uuid().optional(),
  content_id: z.string().uuid().optional(),
  assigned_to: z.string().uuid(),
  priority: z.enum(["low", "medium", "high", "urgent"]),
  status: z.enum(["todo", "in_progress", "review", "done"]),
  start_date: z.string().optional(),
  due_date: z.string().optional(),
  reminder_enabled: z.boolean(),
  dependency_notes: z.string().trim().max(2000).optional(),
});

function value(form: FormData, key: string) {
  const item = form.get(key);
  return typeof item === "string" ? item.trim() : "";
}

function boundedValue(form: FormData, key: string, maxLength: number) {
  const result = value(form, key);
  if (result.length > maxLength) throw new Error(`The ${key.replaceAll("_", " ")} field must be ${maxLength} characters or fewer.`);
  return result;
}

function optional(value: string) { return value || undefined; }

function taskReturnPath(form: FormData) {
  const raw = value(form, "return_to");
  if (!raw || raw.length > 1000 || !raw.startsWith("/") || raw.startsWith("//")) return "/tasks";

  const clientWorkspaceMatch = /^\/clients\/([0-9a-f-]{36})(?:\?tab=(overview|brief|packages|strategy|content|activity))?$/i.exec(raw);
  if (clientWorkspaceMatch && z.string().uuid().safeParse(clientWorkspaceMatch[1]).success) return raw;

  try {
    const url = new URL(raw, "https://babe-agency.invalid");
    if (url.origin !== "https://babe-agency.invalid" || url.pathname !== "/tasks" || url.hash) return "/tasks";

    const allowedKeys = new Set(["client_id", "status", "priority", "assigned_to", "deadline", "q", "view", "page"]);
    for (const key of url.searchParams.keys()) {
      if (!allowedKeys.has(key)) return "/tasks";
    }
    const clientId = url.searchParams.get("client_id");
    if (clientId && !z.string().uuid().safeParse(clientId).success) return "/tasks";
    return `${url.pathname}${url.search}`;
  } catch {
    return "/tasks";
  }
}

function withSavedFlag(path: string) {
  return `${path}${path.includes("?") ? "&" : "?"}saved=1`;
}

const monthlyReportDetailKeys = [
  "report_title", "executive_summary", "activity_summary", "client_activity",
  "project_progress", "achievements", "evaluation", "challenges", "client_feedback",
  "recommendations", "next_plan", "conclusion",
] as const;
const socialReportDetailKeys = [
  "report_title", "executive_summary", "content_analysis",
  "audience_insights", "campaigns", "key_insights", "evaluation",
  "recommendations", "conclusion", "no_source_reason",
  "target_reach", "target_impressions", "target_views", "target_engagement", "target_engagement_rate_by_reach",
] as const;

function reportDetailsFromForm(form: FormData, type: "monthly" | "social", existing: unknown = {}) {
  const keys = type === "monthly" ? monthlyReportDetailKeys : socialReportDetailKeys;
  const details = existing && typeof existing === "object" && !Array.isArray(existing)
    ? { ...existing as Record<string, unknown> }
    : {};
  for (const key of keys) {
    const formKey = `detail_${key}`;
    if (!form.has(formKey)) continue;
    const fieldValue = value(form, formKey);
    const maxLength = key === "report_title" ? 240 : key === "no_source_reason" ? 2000 : 12000;
    if (fieldValue.length > maxLength) throw new Error(`The ${key.replaceAll("_", " ")} field is too long.`);
    if (key.startsWith("target_") && fieldValue && (!/^\d+(?:\.\d+)?$/.test(fieldValue) || !Number.isFinite(Number(fieldValue)))) {
      throw new Error(`The ${key.replaceAll("_", " ")} target must be a non-negative number.`);
    }
    details[key] = fieldValue;
  }
  if (type === "social" && form.has("detail_source_reviewed")) {
    details.source_reviewed = form.getAll("detail_source_reviewed").some(item => item === "true");
  }
  return details;
}

function performanceIdsFromForm(form: FormData) {
  const raw = value(form, "performance_ids");
  let parsed: unknown;
  try {
    parsed = raw ? JSON.parse(raw) : [];
  } catch {
    throw new Error("The selected performance records could not be read. Reload the source data and try again.");
  }
  if (!Array.isArray(parsed) || parsed.length > 5000 || parsed.some(id => typeof id !== "string" || !z.string().uuid().safeParse(id).success)) {
    throw new Error("Choose valid performance records from the selected client, platform, and period.");
  }
  const uniqueIds = [...new Set(parsed)];
  if (uniqueIds.length !== parsed.length) throw new Error("A performance record was selected more than once.");
  return uniqueIds as string[];
}

async function saveSocialReportPerformanceSelection(
  supabase: ReportSupabase,
  reportId: string,
  performanceIds: string[],
  platform: string,
  periodStart: string,
  periodEnd: string,
) {
  const { error } = await supabase.rpc("replace_social_report_items", {
    p_report_id: reportId,
    p_performance_ids: performanceIds,
    p_platform: platform,
    p_period_start: periodStart,
    p_period_end: periodEnd,
  });
  if (error) {
    if (error.message.includes("social_report_performance_selection_required")) {
      throw new Error("Select at least one source record when performance data is available.");
    }
    throw new Error("Could not save the selected performance records. Reload the source data and try again.");
  }
}

export async function createClientAction(form: FormData) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) redirect("/login");
  const brandName = value(form, "brand_name");
  if (brandName.length < 2 || brandName.length > 120) throw new Error("Client name must be between 2 and 120 characters.");
  const { error } = await ctx.supabase.from("clients").insert({ brand_name: brandName, created_by: ctx.user.id });
  if (error) throw new Error("Could not save the client. Check the name and try again.");
  revalidatePath("/clients");
  revalidatePath("/tasks");
  revalidatePath("/content");
  redirect("/clients?saved=1");
}

export async function archiveClientAction(form: FormData) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) redirect("/login");
  const id = value(form, "client_id");
  if (!await canManageOperationalArchives(ctx.supabase)) throw new Error("Only an owner or admin with the archive capability can archive clients.");
  const { error } = await ctx.supabase.from("clients").update({ status: "archived" }).eq("id", id);
  if (error) throw new Error("Could not archive this client.");
  revalidatePath("/clients");
  revalidatePath("/tasks");
  revalidatePath("/content");
}

export async function createContentAndScheduleAction(form: FormData) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) redirect("/login");
  const clientId = value(form, "client_id");
  const title = value(form, "title");
  const contentType = value(form, "content_type");
  const platform = value(form, "platform");
  const scheduledAt = value(form, "scheduled_at");
  if (!z.string().uuid().safeParse(clientId).success || title.length < 2 || title.length > 160 || !contentType || !platform) throw new Error("Complete the client, content title, type, and platform.");
  const parsedScheduleDate = scheduledAt ? new Date(`${scheduledAt}:00+07:00`) : null;
  if (scheduledAt && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(scheduledAt) || !parsedScheduleDate || Number.isNaN(parsedScheduleDate.getTime()))) throw new Error("Enter a valid publication date and time.");
  const { data: content, error: contentError } = await ctx.supabase.from("contents").insert({
    client_id: clientId, title, content_type: contentType, created_by: ctx.user.id,
  }).select("id").single();
  if (contentError || !content) throw new Error("Could not create this content item.");
  const scheduledAtIso = parsedScheduleDate?.toISOString() ?? null;
  const { error: scheduleError } = await ctx.supabase.from("content_schedules").insert({
    content_id: content.id,
    client_id: clientId,
    platform,
    scheduled_at: scheduledAtIso,
  });
  if (scheduleError) {
    throw new Error("The content draft was saved, but its publication schedule could not be saved. Open the draft and add the schedule again.");
  }
  revalidatePath("/content");
  revalidatePath("/performance");
  redirect("/content?saved=1");
}

export async function markContentPublishedAction(form: FormData) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) redirect("/login");
  const id = value(form, "schedule_id");
  const postUrl = value(form, "post_url");
  if (!z.string().uuid().safeParse(id).success) throw new Error("Choose a valid publication schedule.");
  if (postUrl && !z.string().url().safeParse(postUrl).success) throw new Error("Enter a valid post URL.");
  const { error } = await ctx.supabase.rpc("publish_content_schedule", { p_schedule_id: id, p_post_url: postUrl });
  if (error) throw new Error("Could not update the publication status.");
  revalidatePath("/content");
  revalidatePath("/performance");
}

export async function addPublicationScheduleAction(form: FormData) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) redirect("/login");
  const contentId = value(form,"content_id");
  const platform = value(form,"platform");
  const scheduledAt = value(form,"scheduled_at");
  const parsedDate = scheduledAt ? new Date(`${scheduledAt}:00+07:00`) : null;
  if (!z.string().uuid().safeParse(contentId).success || !platform || (scheduledAt && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(scheduledAt) || !parsedDate || Number.isNaN(parsedDate.getTime())))) throw new Error("Choose a content item, platform, and valid schedule.");
  const { data: content } = await ctx.supabase.from("contents").select("id,client_id").eq("id",contentId).maybeSingle();
  if (!content) throw new Error("This content item is no longer available.");
  const { error } = await ctx.supabase.from("content_schedules").insert({ content_id: content.id, client_id: content.client_id, platform, scheduled_at: parsedDate?.toISOString() ?? null });
  if (error) throw new Error("Could not add this publication schedule.");
  revalidatePath("/content");
  revalidatePath("/performance");
}

export async function createTaskAction(form: FormData) {
  const ctx = await getActiveWorkspaceContext();
if (!ctx) redirect("/login");
  const raw = {
    title: value(form, "title"),
    description: optional(value(form, "description")),
    category: value(form, "category"),
    responsibility: value(form, "responsibility"),
    client_id: optional(value(form, "client_id")),
    content_id: optional(value(form, "content_id")),
    assigned_to: value(form, "assigned_to"),
    priority: value(form, "priority"),
    status: value(form, "status"),
    start_date: optional(value(form, "start_date")),
    due_date: optional(value(form, "due_date")),
    reminder_enabled: form.get("reminder_enabled") === "on",
    dependency_notes: optional(value(form, "dependency_notes")),
  };
  const parsed = taskSchema.safeParse(raw);
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the task details.");
  if (parsed.data.category === "client_task" && !parsed.data.client_id) throw new Error("Choose a client for a client task.");
  if (parsed.data.category === "agency_task" && parsed.data.client_id) throw new Error("Agency tasks cannot be linked to a client.");
  if (parsed.data.content_id && !parsed.data.client_id) throw new Error("Choose the content item's client first.");
  const { error } = await ctx.supabase.from("tasks").insert({
    ...parsed.data,
    description: parsed.data.description || null,
    dependency_notes: parsed.data.dependency_notes || null,
    start_date: parsed.data.start_date || null,
    due_date: parsed.data.due_date || null,
    created_by: ctx.user.id,
  });
  if (error) throw new Error(error.code === "23503" ? "The selected client, content, or PIC is no longer available." : "Could not save this task. Check the task details and try again.");
  revalidatePath("/tasks");
  revalidatePath("/performance");
  redirect(withSavedFlag(taskReturnPath(form)));
}

export async function updateTaskStatusAction(taskId: string, form: FormData) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) redirect("/login");
  const status = value(form, "status");
  if (!["todo", "in_progress", "review", "done", "cancelled"].includes(status)) throw new Error("Choose a valid task status.");
  const { error } = await ctx.supabase.from("tasks").update({ status }).eq("id", taskId).is("archived_at", null);
  if (error) throw new Error("Could not update this task.");
  revalidatePath("/tasks");
  revalidatePath("/performance");
  redirect(withSavedFlag(taskReturnPath(form)));
}

export async function updateTaskAction(taskId: string, form: FormData) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) redirect("/login");
  const parsed = taskSchema.safeParse({
    title: value(form,"title"), description: optional(value(form,"description")), category: value(form,"category"), responsibility: value(form,"responsibility"),
    client_id: optional(value(form,"client_id")), content_id: optional(value(form,"content_id")), assigned_to: value(form,"assigned_to"),
    priority: value(form,"priority"), status: value(form,"status"), start_date: optional(value(form,"start_date")), due_date: optional(value(form,"due_date")),
    reminder_enabled: form.get("reminder_enabled") === "on", dependency_notes: optional(value(form,"dependency_notes")),
  });
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the task details.");
  if (parsed.data.category === "client_task" && !parsed.data.client_id) throw new Error("Choose a client for a client task.");
  if (parsed.data.category === "agency_task" && parsed.data.client_id) throw new Error("Agency tasks cannot be linked to a client.");
  if (parsed.data.content_id && !parsed.data.client_id) throw new Error("Choose the content item's client first.");
  const { error } = await ctx.supabase.from("tasks").update({ ...parsed.data,
    description: parsed.data.description || null, dependency_notes: parsed.data.dependency_notes || null,
    start_date: parsed.data.start_date || null, due_date: parsed.data.due_date || null,
  }).eq("id", taskId).is("archived_at", null);
  if (error) throw new Error("Could not update this task. Check the client, content, and PIC.");
  revalidatePath("/tasks");
  revalidatePath("/performance");
  redirect(withSavedFlag(taskReturnPath(form)));
}

export async function archiveTaskAction(form: FormData) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) redirect("/login");
  const id = value(form, "task_id");
  if (!await canManageOperationalArchives(ctx.supabase)) throw new Error("Only an owner or admin with the archive capability can archive tasks.");
  const { error } = await ctx.supabase.from("tasks").update({ archived_at: new Date().toISOString() }).eq("id", id).is("archived_at", null);
  if (error) throw new Error("Could not archive this task.");
  revalidatePath("/tasks");
  revalidatePath("/performance");
  redirect(withSavedFlag(taskReturnPath(form)));
}

export async function updateReminderPreferencesAction(form: FormData) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) redirect("/login");
  const { error } = await ctx.supabase.from("task_notification_preferences").upsert({
    member_id: ctx.user.id,
    email_enabled: form.get("email_enabled") === "on",
    reminder_offsets_days: [3, 1, 0],
    reminder_time: "09:00",
    timezone: "Asia/Jakarta",
  }, { onConflict: "member_id" });
  if (error) throw new Error("Could not update reminder preferences.");
  revalidatePath("/tasks");
}

export async function savePerformanceAction(form: FormData) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) redirect("/login");
  const performanceId = value(form, "performance_id");
  const manualError = (reason: string) => redirect(`/performance?tab=performance&error=${reason}`);
  const scheduleId = value(form, "content_schedule_id");
  if (performanceId && !z.string().uuid().safeParse(performanceId).success) throw new Error("Choose a valid performance record.");
  let targetScheduleId = scheduleId;
  let clientId: string | null = null;
  if (performanceId) {
    const { data: existing } = await ctx.supabase.from("performances").select("content_schedule_id,client_id").eq("id", performanceId).maybeSingle();
    if (!existing) throw new Error("This performance record is no longer available.");
    targetScheduleId = existing.content_schedule_id;
    clientId = existing.client_id;
  } else {
    if (!z.string().uuid().safeParse(scheduleId).success) manualError("publication");
    const { data: schedule, error: scheduleError } = await ctx.supabase.from("content_schedules").select("id,client_id,publication_status,published_at").eq("id", scheduleId).maybeSingle();
    if (scheduleError) manualError("save");
    if (!schedule || schedule.publication_status !== "published" || !schedule.published_at) manualError("publication");
    targetScheduleId = schedule.id;
    clientId = schedule.client_id;
  }
  const metric = (key: string) => {
    const raw = value(form, key);
    if (!raw) return null;
    const n = Number(raw);
    if (!Number.isSafeInteger(n) || n < 0) {
      if (!performanceId) manualError("metrics");
      throw new Error(`${key} must be a non-negative whole number.`);
    }
    return n;
  };
  const measuredAtValue=value(form,"measured_at");
  const measuredAtDate=measuredAtValue?new Date(`${measuredAtValue}:00+07:00`):null;
  if (measuredAtValue&&(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(measuredAtValue)||!measuredAtDate||Number.isNaN(measuredAtDate.getTime()))) {
    if (!performanceId) manualError("date");
    throw new Error("Enter a valid measurement date and time.");
  }
  const contentUrl = value(form, "content_url");
  if (contentUrl && !z.string().url().safeParse(contentUrl).success) {
    if (!performanceId) manualError("url");
    throw new Error("Enter a valid published URL.");
  }
  const record = {
    content_schedule_id: targetScheduleId, client_id: clientId,
    ...(measuredAtDate ? { measured_at: measuredAtDate.toISOString() } : performanceId ? {} : { measured_at: new Date().toISOString() }),
    measurement_label: value(form, "measurement_label") || "manual",
    reach: metric("reach"), impressions: metric("impressions"), views: metric("views"),
    likes: metric("likes"), comments: metric("comments"), shares: metric("shares"), saves: metric("saves"),
    content_url: contentUrl || null,
    evaluation_notes: value(form, "evaluation_notes") || null,
  };
  const { error } = performanceId
    ? await ctx.supabase.from("performances").update(record).eq("id", performanceId)
    : await ctx.supabase.from("performances").insert({ ...record, created_by: ctx.user.id });
  if (error) {
    if (!performanceId) manualError("save");
    throw new Error("Could not save these performance measurements.");
  }
  revalidatePath("/performance");
  redirect(performanceId ? `/performance/${performanceId}?saved=1` : "/performance?tab=performance&saved=1");
}

function validPeriod(form: FormData, allowLegacyRange = false) {
  const typeValue = value(form, "period_type");
  const periodValue = value(form, "period_value");
  if (typeValue || periodValue) {
    if (typeValue !== "daily" && typeValue !== "weekly" && typeValue !== "monthly") throw new Error("Choose a valid report period type.");
    if (!periodValue) throw new Error("Choose a report date, week, or month.");
    const period = resolveReportPeriod(typeValue, periodValue);
    if (!period) throw new Error("Choose a valid daily date, reporting week, or month.");
    return period;
  }

  if (!allowLegacyRange) throw new Error("Choose a report date, week, or month.");
  const start = value(form, "period_start");
  const end = value(form, "period_end");
  if (!resolveReportPeriod("daily", start) || !resolveReportPeriod("daily", end) || start > end) throw new Error("Choose a valid report period.");
  return { type: "monthly" as const, value: start.slice(0, 7), start, end };
}

type ReportSupabase = NonNullable<Awaited<ReturnType<typeof getActiveWorkspaceContext>>>["supabase"];

async function ensureReportPeriodAvailable(
  supabase: ReportSupabase,
  table: "monthly_reports" | "social_reports",
  clientId: string,
  period: ReturnType<typeof validPeriod>,
  reportId?: string,
  platform?: string,
) {
  const platformScopes = table === "social_reports" && platform && platform !== "All platforms"
    ? [platform, "All platforms"]
    : [undefined];
  const results = await Promise.all(platformScopes.map(async platformScope => {
    let query = supabase.from(table).select("id")
      .eq("client_id", clientId)
      .eq("period_start", period.start)
      .eq("period_end", period.end);
    query = query.or(`period_type.eq.${period.type},period_type.is.null`);
    if (platformScope) query = query.eq("platform", platformScope);
    if (reportId) query = query.neq("id", reportId);
    return query.limit(1).maybeSingle();
  }));
  if (results.some(({ error }) => error)) throw new Error("Could not verify whether a report already exists for this client and period.");
  if (results.some(({ data }) => data)) throw new Error("A report already exists for this client, platform, category, and period. Open it to edit or create a correction version.");
}

function reportWorkspaceUrl(type: "monthly" | "social", periodType: ReportPeriodType, periodValue: string, reportParam: string, reportId: string, versionId = "") {
  const query = new URLSearchParams({
    tab: type,
    period_type: periodType,
    period_value: periodValue,
    [reportParam]: reportId,
    ...(versionId ? { version: versionId } : {}),
  });
  return `/reports?${query.toString()}`;
}

export async function createMonthlyReportAction(form: FormData) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) redirect("/login");
  const clientId = value(form, "client_id");
  if (!z.string().uuid().safeParse(clientId).success) throw new Error("Choose a client for the report.");
  const period = validPeriod(form);
  await ensureReportPeriodAvailable(ctx.supabase, "monthly_reports", clientId, period);
  const { data, error } = await ctx.supabase.from("monthly_reports").insert({
    client_id: clientId, period_type: period.type, period_start: period.start, period_end: period.end,
    work_summary: boundedValue(form, "work_summary", 12000), evaluation: boundedValue(form, "evaluation", 8000),
    challenges: boundedValue(form, "challenges", 8000), next_plan: boundedValue(form, "next_plan", 8000), created_by: ctx.user.id,
    report_details: reportDetailsFromForm(form, "monthly"),
  }).select("id").single();
  if (error?.code === "23505") throw new Error("A report already exists for this client, category, and period.");
  if (error || !data) throw new Error("Could not create the report draft.");
  revalidatePath("/performance"); revalidatePath("/reports");
  redirect(reportWorkspaceUrl("monthly", period.type, period.value, "monthlyReport", data.id));
}

export async function updateMonthlyReportAction(reportId: string, form: FormData) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) redirect("/login");
  const { data: existing, error: existingError } = await ctx.supabase.from("monthly_reports")
    .select("client_id,period_type,report_details").eq("id", reportId).maybeSingle();
  if (existingError || !existing) throw new Error("Could not find this report draft.");
  const period = validPeriod(form, existing.period_type == null);
  await ensureReportPeriodAvailable(ctx.supabase, "monthly_reports", existing.client_id, period, reportId);
  const { error } = await ctx.supabase.from("monthly_reports").update({
    period_type: value(form, "period_type") ? period.type : existing.period_type,
    period_start: period.start, period_end: period.end,
    work_summary: boundedValue(form, "work_summary", 12000), evaluation: boundedValue(form, "evaluation", 8000),
    challenges: boundedValue(form, "challenges", 8000), next_plan: boundedValue(form, "next_plan", 8000),
    report_details: reportDetailsFromForm(form, "monthly", existing.report_details),
  }).eq("id", reportId);
  if (error?.code === "23505") throw new Error("A report already exists for this client, category, and period.");
  if (error) throw new Error("Could not update this monthly report draft.");
  revalidatePath("/reports");
}

export async function finalizeMonthlyReportAction(form: FormData) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) redirect("/login");
  const id = value(form, "report_id");
  const { data: report, error: reportError } = await ctx.supabase.from("monthly_reports")
    .select("period_type,period_start").eq("id", id).maybeSingle();
  if (reportError || !report) throw new Error("Could not find this report.");
  const { data: versionId, error } = await ctx.supabase.rpc("finalize_monthly_report", { p_report_id: id });
  if (error || !versionId) throw new Error("Could not finalize this report. Review its dates and client data.");
  revalidatePath("/reports");
  const periodType = report.period_type === "daily" || report.period_type === "weekly" ? report.period_type : "monthly";
  redirect(reportWorkspaceUrl("monthly", periodType, reportPeriodValue(periodType, report.period_start), "monthlyReport", id, versionId));
}

export async function createSocialReportAction(form: FormData) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) redirect("/login");
  const clientId = value(form, "client_id");
  if (!z.string().uuid().safeParse(clientId).success) throw new Error("Choose a client for the report.");
  const period = validPeriod(form);
  const platform = value(form, "platform");
  if (!platform || platform.length > 120) throw new Error("Choose a valid platform.");
  await ensureReportPeriodAvailable(ctx.supabase, "social_reports", clientId, period, undefined, platform);
  if (platform !== "All platforms") {
    const { data: knownPlatform, error: platformError } = await ctx.supabase.from("content_schedules")
      .select("id").eq("client_id", clientId).eq("platform", platform).limit(1).maybeSingle();
    if (platformError || !knownPlatform) throw new Error("Choose a social platform already associated with this client.");
  }
  const reportDetails = reportDetailsFromForm(form, "social");
  const performanceIds = performanceIdsFromForm(form);
  const { data: report, error } = await ctx.supabase.from("social_reports").insert({
    client_id: clientId, platform, period_type: period.type, account_label: boundedValue(form, "account_label", 120), period_start: period.start, period_end: period.end,
    summary: boundedValue(form, "summary", 8000), evaluation: boundedValue(form, "evaluation", 8000), next_plan: boundedValue(form, "next_plan", 8000), created_by: ctx.user.id,
    report_details: reportDetails,
  }).select("id").single();
  if (error?.code === "23505") throw new Error("A report already exists for this client, category, and period.");
  if (error || !report) throw new Error("Could not create the social report draft.");
  try {
    await saveSocialReportPerformanceSelection(ctx.supabase, report.id, performanceIds, platform, period.start, period.end);
  } catch (selectionError) {
    if (selectionError instanceof Error) {
      throw new Error(`The report draft was kept, but its selected source records could not be saved. ${selectionError.message}`);
    }
    throw new Error("The report draft was kept, but its selected source records could not be saved. Open it and correct the selection.");
  }
  revalidatePath("/performance"); revalidatePath("/reports");
  redirect(reportWorkspaceUrl("social", period.type, period.value, "socialReport", report.id));
}

export async function updateSocialReportAction(reportId: string, form: FormData) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) redirect("/login");
  const { data: existing, error: existingError } = await ctx.supabase.from("social_reports")
    .select("client_id,period_type,platform,report_details").eq("id", reportId).maybeSingle();
  if (existingError || !existing) throw new Error("Could not find this report draft.");
  const period = validPeriod(form, existing.period_type == null);
  const platform = value(form, "platform") || existing.platform;
  await ensureReportPeriodAvailable(ctx.supabase, "social_reports", existing.client_id, period, reportId, platform);
  if (platform !== "All platforms") {
    const { data: knownPlatform, error: platformError } = await ctx.supabase.from("content_schedules")
      .select("id").eq("client_id", existing.client_id).eq("platform", platform).limit(1).maybeSingle();
    if (platformError || !knownPlatform) throw new Error("Choose a social platform already associated with this client.");
  }
  const performanceIds = performanceIdsFromForm(form);
  const { error } = await ctx.supabase.rpc("update_social_report_draft", {
    p_report_id: reportId,
    p_period_type: value(form, "period_type") ? period.type : existing.period_type ?? period.type,
    p_period_start: period.start,
    p_period_end: period.end,
    p_platform: platform,
    p_account_label: boundedValue(form, "account_label", 120),
    p_summary: boundedValue(form, "summary", 8000),
    p_evaluation: boundedValue(form, "evaluation", 8000),
    p_next_plan: boundedValue(form, "next_plan", 8000),
    p_report_details: reportDetailsFromForm(form, "social", existing.report_details),
    p_performance_ids: performanceIds,
  });
  if (error?.message.includes("social_report_period_conflict") || error?.code === "23505") {
    throw new Error("A report already exists for this client, platform, and period.");
  }
  if (error?.message.includes("social_report_performance_selection_required")) {
    throw new Error("Select at least one source record when performance data is available.");
  }
  if (error) throw new Error("Could not update this social report draft. Reload the report and try again.");
  revalidatePath("/reports");
}

export async function finalizeSocialReportAction(form: FormData) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) redirect("/login");
  const id = value(form, "report_id");
  const { data: report, error: reportError } = await ctx.supabase.from("social_reports")
    .select("period_type,period_start").eq("id", id).maybeSingle();
  if (reportError || !report) throw new Error("Could not find this report.");
  const { data: versionId, error } = await ctx.supabase.rpc("finalize_social_report", { p_report_id: id });
  if (error || !versionId) throw new Error("Could not finalize this social report.");
  revalidatePath("/reports");
  const periodType = report.period_type === "daily" || report.period_type === "weekly" ? report.period_type : "monthly";
  redirect(reportWorkspaceUrl("social", periodType, reportPeriodValue(periodType, report.period_start), "socialReport", id, versionId));}

export async function queueReportPdfAction(form: FormData) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) redirect("/login");
  const reportType = value(form,"report_type");
  const versionId = value(form,"version_id");
  if (!["monthly","social"].includes(reportType) || !z.string().uuid().safeParse(versionId).success) throw new Error("Choose a finalized report version.");
  const sourceField = reportType === "monthly" ? "monthly_report_version_id" : "social_report_version_id";
  const { data: existing } = await ctx.supabase.from("report_pdf_jobs").select("id,status").eq(sourceField, versionId).maybeSingle();
  if (existing?.status === "queued" || existing?.status === "processing") redirect(`/reports?tab=${reportType === "monthly" ? "monthly" : "social"}&queued=1`);
  const result = existing
    ? await ctx.supabase.rpc("requeue_report_pdf_job", { p_job_id: existing.id })
    : await ctx.supabase.from("report_pdf_jobs").insert({ report_type: reportType, [sourceField]: versionId, created_by:ctx.user.id });
  if (result.error) throw new Error("Could not queue PDF generation.");
  revalidatePath("/reports");
  redirect(`/reports?tab=${reportType === "monthly" ? "monthly" : "social"}&queued=1`);
}