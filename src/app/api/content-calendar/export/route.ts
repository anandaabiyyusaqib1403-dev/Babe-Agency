import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { deduplicateCalendarEvents } from "@/lib/calendar-event-utils.mjs";
import { buildCalendarPdf } from "@/lib/calendar-pdf-export.mjs";

export const runtime = "nodejs";

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const taskStatusByFilter: Record<string, string> = {
  planned: "todo", in_progress: "in_progress", in_review: "review",
  revision_required: "revision", completed: "done", cancelled: "cancelled",
};
const contentStatuses = ["planned", "idea", "brief", "pre_production", "in_production", "production", "post_production", "internal_review", "review", "client_review", "revision", "approved", "completed", "published", "cancelled"];
const publicationStatuses = ["scheduled", "ready_to_publish", "published", "rescheduled", "failed", "cancelled"];

function validDate(value: string) {
  if (!datePattern.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function plusDay(value: string) {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function daysBetween(start: string, end: string) {
  return (new Date(`${end}T00:00:00Z`).getTime() - new Date(`${start}T00:00:00Z`).getTime()) / 86_400_000;
}

function relation<T>(value: T | T[] | null | undefined): T | null {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

function isMissingSchemaColumnError(error: { message?: string } | null | undefined) {
  if (!error) return false;
  const message = String(error.message ?? error).toLowerCase();
  return /column .* does not exist|field .* does not exist|missing column|undefined column|attribute .* not found|does not exist in the schema|could not find .*column .*schema cache/i.test(message);
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const start = params.get("date_from") ?? "";
  const end = params.get("date_to") ?? "";
  const activityType = params.get("activity_type") ?? "all";
  const clientId = params.get("client_id") ?? "";
  const platform = (params.get("platform") ?? "").trim().slice(0, 80);
  const picId = params.get("pic_id") ?? "";
  const collaboratorId = params.get("collaborator_id") ?? "";
  const contentStatus = params.get("status") ?? "";
  const productionStatus = params.get("production_status") ?? "";
  const publicationStatus = params.get("publication_status") ?? "";

  if (!validDate(start) || !validDate(end) || end < start || daysBetween(start, plusDay(end)) > 90
    || !["all", "production", "publication"].includes(activityType)
    || clientId && !uuidPattern.test(clientId)
    || picId && !uuidPattern.test(picId)
    || collaboratorId && !uuidPattern.test(collaboratorId)
    || contentStatus && !contentStatuses.includes(contentStatus)
    || productionStatus && !taskStatusByFilter[productionStatus]
    || publicationStatus && !publicationStatuses.includes(publicationStatus)) {
    return NextResponse.json({ error: "Pilihan ekspor atau rentang tanggal tidak valid." }, { status: 400 });
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sesi login diperlukan." }, { status: 401 });
  const { data: member, error: memberError } = await supabase.from("agency_members")
    .select("id,is_active").eq("id", user.id).maybeSingle();
  if (memberError) return NextResponse.json({ error: "Keanggotaan workspace tidak dapat diverifikasi." }, { status: 503 });
  if (!member?.is_active) return NextResponse.json({ error: "Anggota workspace aktif diperlukan." }, { status: 403 });

  const [workspaceResult, membersResult] = await Promise.all([
    supabase.from("agency_settings").select("id,agency_name,email,phone,website,address,logo_url,primary_color,secondary_color").eq("is_singleton", true).single(),
    supabase.from("agency_members").select("id,full_name").eq("is_active", true).order("full_name").limit(500),
  ]);
  if (workspaceResult.error || membersResult.error) return NextResponse.json({ error: "Informasi workspace gagal dimuat." }, { status: 503 });

  const startAt = `${start}T00:00:00+07:00`;
  const endAt = `${plusDay(end)}T00:00:00+07:00`;
  const loadProduction = activityType !== "publication";
  const loadPublications = activityType !== "production";
  const productionContentRelation = contentStatus || platform
    ? "contents!inner(title,content_type,platform,workflow_status,deleted_at)"
    : "contents(title,content_type,platform,workflow_status,deleted_at)";
  const productionRangeFilter = [
    `and(scheduled_start_at.is.null,due_date.gte.${start},due_date.lt.${plusDay(end)})`,
    `and(scheduled_start_at.not.is.null,scheduled_start_at.gte.${startAt},scheduled_start_at.lt.${endAt},scheduled_end_at.is.null)`,
    `and(scheduled_start_at.not.is.null,scheduled_start_at.lt.${endAt},scheduled_end_at.gt.${startAt})`,
  ].join(",");
  let productionQuery = supabase.from("work_tasks")
    .select(`id,client_id,content_id,title,description,assigned_to,status,priority,scheduled_start_at,scheduled_end_at,due_date,work_task_collaborators(user_id),${productionContentRelation}`, { count: "exact" })
    .eq("workspace_id", workspaceResult.data.id)
    .or(productionRangeFilter)
    .order("scheduled_start_at").order("id");
  if (clientId) productionQuery = productionQuery.eq("client_id", clientId);
  if (picId) productionQuery = productionQuery.eq("assigned_to", picId);
  if (productionStatus) productionQuery = productionQuery.eq("status", taskStatusByFilter[productionStatus]);
  if (contentStatus) productionQuery = productionQuery.eq("contents.workflow_status", contentStatus);
  if (platform) productionQuery = productionQuery.eq("contents.platform", platform);
  if (collaboratorId) productionQuery = productionQuery.eq("work_task_collaborators.user_id", collaboratorId);
  const productionPromise = loadProduction
    ? productionQuery.range(0, 999)
    : Promise.resolve({ data: [], error: null, count: 0 });

  let publicationQuery = supabase.from("content_schedules")
    .select("id,content_id,client_id,platform,scheduled_at,publication_status,responsible_user_id,notes,contents!inner(title,content_type,workflow_status,deleted_at)", { count: "exact" })
    .is("contents.deleted_at", null)
    .gte("scheduled_at", startAt).lt("scheduled_at", endAt)
    .order("scheduled_at").order("id");
  if (clientId) publicationQuery = publicationQuery.eq("client_id", clientId);
  if (platform) publicationQuery = publicationQuery.eq("platform", platform);
  if (contentStatus) publicationQuery = publicationQuery.eq("contents.workflow_status", contentStatus);
  if (publicationStatus) publicationQuery = publicationQuery.eq("publication_status", publicationStatus);
  if (picId) publicationQuery = publicationQuery.eq("responsible_user_id", picId);
  const publicationPromise = loadPublications ? publicationQuery.range(0, 999) : Promise.resolve({ data: [], error: null, count: 0 });

  let productionResult = await productionPromise;
  if (productionResult.error && isMissingSchemaColumnError(productionResult.error)) {
    if (!contentStatus && !platform) {
      let legacyProductionQuery = supabase.from("work_tasks")
        .select("id,client_id,title,description,assigned_to,status,priority,due_date,work_task_collaborators(user_id)", { count: "exact" })
        .eq("workspace_id", workspaceResult.data.id)
        .gte("due_date", start)
        .lt("due_date", plusDay(end))
        .order("due_date").order("id");
      if (clientId) legacyProductionQuery = legacyProductionQuery.eq("client_id", clientId);
      if (picId) legacyProductionQuery = legacyProductionQuery.eq("assigned_to", picId);
      if (productionStatus) legacyProductionQuery = legacyProductionQuery.eq("status", taskStatusByFilter[productionStatus]);
      if (collaboratorId) legacyProductionQuery = legacyProductionQuery.eq("work_task_collaborators.user_id", collaboratorId);
      const legacyProductionResult = await legacyProductionQuery.range(0, 999);
      productionResult = {
        ...legacyProductionResult,
        data: legacyProductionResult.data?.map(row => ({
          ...row,
          content_id: null,
          contents: null,
          scheduled_start_at: null,
          scheduled_end_at: null,
        })) ?? null,
      };
    }
  }

  let publicationResult = await publicationPromise;
  if (publicationResult.error && isMissingSchemaColumnError(publicationResult.error)) {
    let legacyPublicationQuery = supabase.from("content_schedules")
      .select("id,content_id,client_id,platform,scheduled_at,publication_status,contents!inner(title,content_type,workflow_status,deleted_at)", { count: "exact" })
      .is("contents.deleted_at", null)
      .gte("scheduled_at", startAt).lt("scheduled_at", endAt)
      .order("scheduled_at").order("id");
    if (clientId) legacyPublicationQuery = legacyPublicationQuery.eq("client_id", clientId);
    if (platform) legacyPublicationQuery = legacyPublicationQuery.eq("platform", platform);
    if (contentStatus) legacyPublicationQuery = legacyPublicationQuery.eq("contents.workflow_status", contentStatus);
    if (publicationStatus) legacyPublicationQuery = legacyPublicationQuery.eq("publication_status", publicationStatus);
    publicationResult = await legacyPublicationQuery.range(0, 999);
  }

  if (productionResult.error || publicationResult.error) return NextResponse.json({ error: "Data kalender tidak dapat dimuat untuk ekspor." }, { status: 503 });
  if ((productionResult.count ?? 0) > 1000 || (publicationResult.count ?? 0) > 1000) {
    return NextResponse.json({ error: "Ekspor mencakup lebih dari 1.000 aktivitas. Persempit rentang tanggal atau filter." }, { status: 413 });
  }

  const taskRows = productionResult.data ?? [];
  const scheduleRows = publicationResult.data ?? [];
  const taskClientIds = taskRows.map(row => row.client_id).filter((id): id is string => !!id);
  const scheduleClientIds = scheduleRows.map(row => row.client_id);
  const allClientIds = [...new Set([...taskClientIds, ...scheduleClientIds])];
  const clientResult = allClientIds.length
    ? await supabase.from("clients").select("id,brand_name").in("id", allClientIds)
    : { data: [], error: null };
  if (clientResult.error) return NextResponse.json({ error: "Nama client gagal dimuat untuk ekspor." }, { status: 503 });

  const clientsById = new Map((clientResult.data ?? []).map(row => [row.id, row.brand_name]));
  const membersById = new Map((membersResult.data ?? []).map(row => [row.id, row.full_name]));
  const mergedEvents = [
    ...taskRows.filter(row => !collaboratorId || row.work_task_collaborators?.some(item => item.user_id === collaboratorId)).map(row => {
      const content = relation(row.contents);
      return {
      id: `production:${row.id}`, type: "production", recordId: row.id,
      contentId: row.content_id, clientId: row.client_id,
      clientName: row.client_id ? clientsById.get(row.client_id) ?? "Client" : "Internal agency",
      title: row.title, contentTitle: content?.title ?? null, contentType: content?.content_type ?? null, platform: content?.platform ?? null,
      description: row.description ?? "", startAt: row.scheduled_start_at ?? (row.due_date ? `${row.due_date}T00:00:00+07:00` : ""), endAt: row.scheduled_end_at ?? (row.scheduled_start_at ?? (row.due_date ? `${row.due_date}T00:00:00+07:00` : null)),
      picName: membersById.get(row.assigned_to) ?? "PIC belum ditentukan",
      collaboratorNames: (row.work_task_collaborators ?? []).map(item => membersById.get(item.user_id) ?? "Anggota tim"),
      status: row.status === "todo" ? "planned" : row.status === "done" ? "completed" : row.status === "review" ? "in_review" : row.status === "revision" ? "revision_required" : row.status,
      priority: row.priority, approvalStatus: null, taskCode: null,
      };
    }),
    ...scheduleRows.map(row => {
      const content = relation(row.contents);
      return {
        id: `publication:${row.id}`, type: "publication", recordId: row.id,
        contentId: row.content_id, clientId: row.client_id,
        clientName: clientsById.get(row.client_id) ?? "Client",
        title: content?.title ?? "Konten", contentTitle: null, contentType: content?.content_type ?? null,
        platform: row.platform, description: row.notes ?? "", startAt: row.scheduled_at, endAt: null,
        picName: membersById.get(row.responsible_user_id ?? "") ?? "Belum ditentukan",
        collaboratorNames: [], status: row.publication_status, priority: null, approvalStatus: null, taskCode: null,
      };
    }),
  ];
  const { events: uniqueEvents, duplicateCount } = deduplicateCalendarEvents(mergedEvents);
  if (duplicateCount) {
    console.warn(`[content-calendar-export] Omitted ${duplicateCount} repeated source row(s) by event ID.`);
  }
  const events = uniqueEvents.sort((a, b) => a.startAt.localeCompare(b.startAt) || a.id.localeCompare(b.id));

  const format = params.get("format") ?? "json";

  if (format === "pdf") {
    const pdfEvents = events.map(event => ({
      ...event,
      ...(params.get("include_pic") === "false" ? { picName: "" } : {}),
      ...(params.get("include_collaborators") === "false" ? { collaboratorNames: [] } : {}),
      ...(params.get("include_status") === "false" ? { status: "" } : {}),
      ...(params.get("include_platform") === "false" ? { platform: null } : {}),
    }));

    const clientName = clientId
      ? clientsById.get(clientId) ?? "Client"
      : "Semua client";

    const generatedAt = new Intl.DateTimeFormat("id-ID", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Jakarta",
    }).format(new Date());

    const pdfBytes = await buildCalendarPdf(pdfEvents, {
      clientName,
      dateRange: `${start} – ${end}`,
      generatedAt,
      brand: workspaceResult.data,
    });

    const safeName = `${clientName}-${start}-${end}`
      .normalize("NFKD")
      .replace(/[^a-zA-Z0-9_-]+/g, "-")
      .replace(/^-|-$/g, "")
      .toLowerCase() || "kalender";

    return new NextResponse(Buffer.from(pdfBytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${safeName}.pdf"`,
        "Cache-Control": "private, no-store",
      },
    });
  }

  return NextResponse.json(
    { events, brand: workspaceResult.data },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
