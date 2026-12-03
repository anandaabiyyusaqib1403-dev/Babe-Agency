"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";
import { canManageOperationalArchives } from "@/lib/workspace-permissions";
import { localDateTime, publishingStatuses } from "@/lib/creative-workflow";

const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
const uuid = z.string().uuid();
function fail(path: string, message: string): never { redirect(`${path}${path.includes("?") ? "&" : "?"}error=${encodeURIComponent(message)}`); }
function refresh(id?: string) { for (const path of ["/content", "/approval", "/publishing", "/dashboard", "/weekly-planner"]) revalidatePath(path); if (id) revalidatePath(`/content/${id}`); }
async function context() { const ctx = await getActiveWorkspaceContext(); if (!ctx) redirect("/login"); return ctx; }
const httpUrl = z.string().url().refine(v => /^https?:\/\//i.test(v));
export async function duplicateContent(id: string) {
  const ctx = await context(); if (!uuid.safeParse(id).success) fail("/content", "Konten tidak valid.");
  const result = await ctx.supabase.rpc("duplicate_workflow_content", { p_content_id: id });
  if (result.error || !result.data) fail("/content", "Duplikasi gagal. Coba lagi setelah migration tersedia.");
  refresh(result.data); redirect(`/content/${result.data}?saved=1`);
}
export async function archiveContent(id: string) {
  const ctx = await context(); if (!uuid.safeParse(id).success) fail("/content", "Konten tidak valid.");
  if (!await canManageOperationalArchives(ctx.supabase)) fail(`/content/${id}`, "Hanya owner atau admin dengan kapabilitas arsip yang dapat mengarsipkan konten.");
  const result = await ctx.supabase.from("contents").update({ deleted_at: new Date().toISOString() }).eq("id", id).select("id").single();
  if (result.error) fail("/content", "Konten gagal diarsipkan."); refresh(id); redirect("/content?saved=1");
}
export async function savePublishingSchedule(scheduleId: string | null, form: FormData) {
  const ctx = await context();
  const fromCalendar = form.get("return_to") === "/content";
  const returnTo = fromCalendar
    ? `/content?view=calendar&mode=week&${scheduleId ? `edit_publication=${encodeURIComponent(scheduleId)}` : "add=publication"}`
    : "/publishing";
  const contentId = text(form, "content_id"), scheduled = localDateTime(text(form, "scheduled_at")), status = text(form, "publication_status"), platform = text(form, "platform"), url = text(form, "post_url");
  const responsibleUserId = text(form, "responsible_user_id"), notes = text(form, "notes");
  if (!uuid.safeParse(contentId).success || (scheduleId && !uuid.safeParse(scheduleId).success) || !scheduled || !publishingStatuses.includes(status as typeof publishingStatuses[number]) || !platform || platform.length > 80 || (url && !httpUrl.safeParse(url).success) || (responsibleUserId && !uuid.safeParse(responsibleUserId).success) || notes.length > 2000) fail(returnTo, "Periksa konten, jadwal WIB, platform, PIC, catatan, status, dan URL.");
  const content = await ctx.supabase.from("contents").select("id,client_id,workflow_status").eq("id", contentId).is("deleted_at", null).single();
  if (content.error || !content.data || !["approved", "published"].includes(content.data.workflow_status)) fail(returnTo, "Konten harus disetujui sebelum dijadwalkan.");
  if (!scheduleId && !["scheduled", "ready_to_publish"].includes(status)) fail(returnTo, "Jadwal baru harus berstatus terjadwal atau siap tayang.");
  if (responsibleUserId) {
    const member = await ctx.supabase.from("agency_members").select("id").eq("id", responsibleUserId).eq("is_active", true).maybeSingle();
    if (member.error || !member.data) fail(returnTo, "PIC publikasi harus merupakan anggota workspace aktif.");
  }
  let duplicateSchedule = false;
  if (!scheduleId) {
    const duplicate = await ctx.supabase.from("content_schedules")
      .select("id")
      .eq("content_id", contentId)
      .eq("platform", platform)
      .eq("scheduled_at", scheduled)
      .neq("publication_status", "cancelled")
      .limit(1)
      .maybeSingle();
    if (duplicate.error) {
      console.error("[content-calendar] duplicate schedule check failed", { code: duplicate.error.code ?? "UNKNOWN" });
      fail(returnTo, "Jadwal serupa tidak dapat diperiksa. Coba lagi.");
    }
    duplicateSchedule = Boolean(duplicate.data);
  }
  let publishedAt: string | null = null;
  if (scheduleId) {
    const current = await ctx.supabase.from("content_schedules").select("published_at,publication_status").eq("id", scheduleId).eq("content_id", contentId).single();
    if (current.error || !current.data || (current.data.publication_status === "published" && status !== "published")) fail(returnTo, "Publikasi yang telah dicatat tidak dapat dibatalkan.");
    if ((status === "published" && current.data.publication_status !== "published") ||
        (status === "failed" && current.data.publication_status !== "failed") ||
        (status === "cancelled" && current.data.publication_status !== "cancelled")) {
      fail(returnTo, "Gunakan tindakan status khusus agar perubahan publikasi tercatat dengan benar.");
    }
    publishedAt = current.data.published_at;
  }
  const payload = { platform, scheduled_at: scheduled, publication_status: status, post_url: url || null, published_at: status === "published" ? publishedAt || new Date().toISOString() : null, responsible_user_id: responsibleUserId || null, notes };
  const result = scheduleId ? await ctx.supabase.from("content_schedules").update(payload).eq("id", scheduleId).eq("content_id", contentId).select("id").single() : await ctx.supabase.from("content_schedules").insert({ ...payload, content_id: contentId, client_id: content.data.client_id }).select("id").single();
  if (result.error) {
    console.error("[content-calendar] publication save failed", { code: result.error.code ?? "UNKNOWN" });
    fail(returnTo, "Jadwal publikasi gagal disimpan. Periksa approval dan koneksi database.");
  }
  refresh(contentId);
  redirect(fromCalendar
    ? `/content?view=calendar&mode=week&saved=1${duplicateSchedule ? "&warning=duplicate" : ""}`
    : `/publishing?saved=1${duplicateSchedule ? "&warning=duplicate" : ""}`);
}

export async function cancelPublishingSchedule(scheduleId: string, form: FormData) {
  const ctx = await context();
  const fromCalendar = form.get("return_to") === "/content";
  const returnTo = fromCalendar
    ? `/content?view=calendar&mode=week&edit_publication=${encodeURIComponent(scheduleId)}`
    : "/publishing";
  if (!uuid.safeParse(scheduleId).success) fail(returnTo, "Jadwal publikasi tidak valid.");
  const schedule = await ctx.supabase.from("content_schedules").select("id,content_id,publication_status").eq("id", scheduleId).single();
  if (schedule.error || !schedule.data || schedule.data.publication_status === "published") fail(returnTo, "Jadwal tidak ditemukan atau sudah tayang.");
  const result = await ctx.supabase.from("content_schedules").update({ publication_status: "cancelled" }).eq("id", scheduleId).select("id").single();
  if (result.error) {
    console.error("[content-calendar] publication cancellation failed", { code: result.error.code ?? "UNKNOWN" });
    fail(returnTo, "Jadwal publikasi gagal dibatalkan.");
  }
  refresh(schedule.data.content_id);
  redirect(fromCalendar ? "/content?view=calendar&mode=week&saved=1" : "/publishing?saved=1");
}

export async function markPublishingSchedule(scheduleId: string, status: string, form: FormData) {
  const ctx = await context();
  const fromCalendar = form.get("return_to") === "/content";
  const returnTo = fromCalendar
    ? `/content?view=calendar&mode=week&edit_publication=${encodeURIComponent(scheduleId)}`
    : `/publishing?edit=${encodeURIComponent(scheduleId)}`;
  if (!uuid.safeParse(scheduleId).success || !["published", "failed"].includes(status)) {
    fail(returnTo, "Tindakan publikasi tidak valid.");
  }

  const schedule = await ctx.supabase.from("content_schedules")
    .select("id,content_id,publication_status")
    .eq("id", scheduleId)
    .single();
  if (schedule.error || !schedule.data || ["published", "cancelled"].includes(schedule.data.publication_status)) {
    fail(returnTo, "Jadwal tidak ditemukan atau statusnya sudah final.");
  }
  if (status === "published") {
    const content = await ctx.supabase.from("contents")
      .select("workflow_status")
      .eq("id", schedule.data.content_id)
      .is("deleted_at", null)
      .single();
    if (content.error || !content.data || !["approved", "published"].includes(content.data.workflow_status)) {
      fail(returnTo, "Konten harus disetujui sebelum dicatat sudah tayang.");
    }
  }

  const result = await ctx.supabase.from("content_schedules")
    .update({
      publication_status: status,
      published_at: status === "published" ? new Date().toISOString() : null,
    })
    .eq("id", scheduleId)
    .select("id")
    .single();
  if (result.error) {
    console.error("[content-calendar] publication status update failed", { code: result.error.code ?? "UNKNOWN" });
    fail(returnTo, "Status publikasi gagal diperbarui.");
  }

  refresh(schedule.data.content_id);
  redirect(fromCalendar ? "/content?view=calendar&mode=week&saved=1" : "/publishing?saved=1");
}

export async function saveScheduledWorkTask(taskId: string | null, form: FormData) {
  const ctx = await context();
  const date = (key: string) => text(form, key);
  const asLocalDateTime = (day: string, time: string) => day && time ? localDateTime(`${day}T${time}`) : null;
  const clientId = text(form, "client_id") || null;
  const contentId = text(form, "content_id") || null;
  const startAt = asLocalDateTime(date("start_date"), date("start_time"));
  const endAt = asLocalDateTime(date("end_date"), date("end_time"));
  const dueDate = date("due_date");
  const title = text(form, "title");
  const description = text(form, "description");
  const assignedTo = text(form, "assigned_to");
  const collaborators = form.getAll("collaborators").map(value => String(value));
  const status = text(form, "production_status");
  const priority = text(form, "priority");
  const notes = text(form, "calendar_notes");
  const cancellationReason = text(form, "cancellation_reason");
  const returnTo = `/content?view=calendar&mode=week&${taskId ? `edit_task=${encodeURIComponent(taskId)}` : "add=production"}`;
  if ((taskId && !uuid.safeParse(taskId).success) || (clientId && !uuid.safeParse(clientId).success) ||
      (contentId && !uuid.safeParse(contentId).success) || !title || title.length > 200 ||
      description.length > 2000 || notes.length > 2000 || !uuid.safeParse(assignedTo).success ||
      collaborators.some(id => !uuid.safeParse(id).success) || new Set(collaborators).size !== collaborators.length ||
      collaborators.includes(assignedTo) || !startAt || !endAt || endAt <= startAt ||
      !/^\d{4}-\d{2}-\d{2}$/.test(dueDate) ||
      !["todo", "in_progress", "review", "revision", "done", "cancelled"].includes(status) ||
      !["low", "medium", "high"].includes(priority) ||
      (status === "cancelled" && !cancellationReason)) {
    fail(returnTo, "Periksa waktu produksi, deadline Weekly Work Planner, konten, PIC, kolaborator, status, dan prioritas.");
  }
  const result = await ctx.supabase.rpc("save_scheduled_work_task", {
    p_task_id: taskId,
    p_client_id: clientId,
    p_content_id: contentId,
    p_title: title,
    p_description: description || null,
    p_assigned_to: assignedTo,
    p_collaborators: collaborators,
    p_start_at: startAt,
    p_end_at: endAt,
    p_due_date: dueDate,
    p_status: status,
    p_priority: priority,
    p_notes: notes,
    p_cancellation_reason: cancellationReason || null,
  });
  if (result.error) {
    console.error("[content-calendar] production save failed", { code: result.error.code ?? "UNKNOWN" });
    fail(returnTo, "Aktivitas produksi gagal disimpan. Pastikan client, konten, PIC, dan kolaborator termasuk workspace aktif.");
  }
  refresh();
  redirect(`${returnTo}&saved=1`);
}

export async function unscheduleWorkTask(taskId: string) {
  const ctx = await context();
  const returnTo = `/content?view=calendar&mode=week&edit_task=${encodeURIComponent(taskId)}`;
  if (!uuid.safeParse(taskId).success) fail("/content?view=calendar&mode=week", "Aktivitas produksi tidak valid.");
  const result = await ctx.supabase.rpc("unschedule_work_task", { p_task_id: taskId });
  if (result.error) {
    console.error("[content-calendar] production unschedule failed", { code: result.error.code ?? "UNKNOWN" });
    fail(returnTo, "Aktivitas gagal dihapus dari kalender.");
  }
  refresh();
  redirect("/content?view=calendar&mode=week&saved=1");
}
export async function addReviewFeedback(approvalId: string, form: FormData) {
  const ctx = await context(); const body = text(form, "body");
  if (!uuid.safeParse(approvalId).success || !body || body.length > 4000) fail(`/approval/${approvalId}`, "Feedback wajib diisi, maksimal 4.000 karakter.");
  const result = await ctx.supabase.from("content_review_feedback").insert({ approval_id: approvalId, body, created_by: ctx.user.id });
  if (result.error) fail(`/approval/${approvalId}`, "Feedback gagal disimpan."); revalidatePath(`/approval/${approvalId}`); redirect(`/approval/${approvalId}?saved=1`);
}
