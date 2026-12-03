"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";
import { localeCookieName } from "@/lib/locale";

export type SettingsActionResult = {
  status: "idle" | "success" | "error";
  message: string;
};

function field(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
}

function result(status: SettingsActionResult["status"], message: string): SettingsActionResult {
  return { status, message };
}

function reportFailure(area: string, error: unknown, message: string) {
  console.error(`[settings] ${area} failed`, error);
  return result("error", message);
}

const timezoneSchema = z.string().trim().min(1).max(80).refine(value => {
  try {
    new Intl.DateTimeFormat("id-ID", { timeZone: value });
    return true;
  } catch {
    return false;
  }
});

async function requireManager() {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) throw new Error("Sign in to manage workspace settings.");
  const [{ data: access, error }, { data: allowed, error: permissionError }] = await Promise.all([
    ctx.supabase.from("agency_members").select("role").eq("id", ctx.user.id).maybeSingle(),
    ctx.supabase.rpc("can_manage_agency_members"),
  ]);
  if (error) throw error;
  if (permissionError) throw permissionError;
  if (!access || allowed !== true) {
    throw new Error("Only the workspace owner and designated access manager can manage access.");
  }
  return { ...ctx, role: access.role as string };
}

export async function designateWorkspaceAccessManagerAction(
  _previous: SettingsActionResult,
  form: FormData,
): Promise<SettingsActionResult> {
  try {
    const ctx = await getActiveWorkspaceContext();
    if (!ctx) return result("error", "Masuk untuk mengelola akses workspace.");
    const { data: member, error: memberError } = await ctx.supabase.from("agency_members").select("role").eq("id", ctx.user.id).maybeSingle();
    if (memberError) return reportFailure("access manager authorization", memberError, "Hak akses tidak dapat diverifikasi.");
    if (member?.role !== "owner") return result("error", "Hanya owner yang dapat menetapkan atau menghapus pengelola akses kedua.");
    const rawId = field(form, "member_id");
    const parsed = rawId ? z.string().uuid().safeParse(rawId) : { success: true as const, data: null };
    if (!parsed.success) return result("error", "Pilih anggota aktif yang valid.");
    const { error } = await ctx.supabase.rpc("designate_workspace_access_manager", { p_member_id: parsed.data });
    if (error) return reportFailure("access manager save", error, "Pengelola akses tidak dapat disimpan. Pastikan anggota masih aktif.");
    revalidatePath("/settings");
    revalidatePath("/finance/access");
    return result("success", parsed.data ? "Pengelola akses kedua berhasil ditetapkan." : "Penetapan pengelola akses kedua berhasil dihapus.");
  } catch (error) {
    unstable_rethrow(error);
    return reportFailure("access manager authorization", error, "Pengelola akses tidak dapat diperbarui.");
  }
}

const agencySchema = z.object({
  agency_name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1200),
  email: z.union([z.literal(""), z.string().trim().email().max(254)]),
  phone: z.string().trim().max(40),
  website: z.union([z.literal(""), z.string().trim().url().max(500).refine(value => new URL(value).protocol === "https:")]),
  address: z.string().trim().max(1200),
  logo_url: z.union([z.literal(""), z.string().trim().url().max(1000).refine(value => new URL(value).protocol === "https:")]),
  primary_color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  secondary_color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  timezone: timezoneSchema,
  currency: z.string().trim().length(3).transform(value => value.toUpperCase()),
  date_format: z.enum(["dd MMM yyyy", "yyyy-MM-dd", "MM/dd/yyyy"]),
});

export async function saveAgencySettingsAction(
  _previous: SettingsActionResult,
  form: FormData,
): Promise<SettingsActionResult> {
  try {
    const ctx = await requireManager();
    const parsed = agencySchema.safeParse(Object.fromEntries([
      "agency_name", "description", "email", "phone", "website", "address", "logo_url",
      "primary_color", "secondary_color", "timezone", "currency", "date_format",
    ].map(key => [key, field(form, key)])));
    if (!parsed.success) return result("error", "Periksa kembali identitas agency dan format informasinya.");

    const existing = await ctx.supabase.from("agency_settings").select("id").eq("is_singleton", true).maybeSingle();
    if (existing.error) return reportFailure("agency lookup", existing.error, "Identitas agency tidak dapat dimuat.");
    const saved = existing.data
      ? await ctx.supabase.from("agency_settings").update(parsed.data).eq("id", existing.data.id)
      : await ctx.supabase.from("agency_settings").insert({ is_singleton: true, ...parsed.data });
    if (saved.error) return reportFailure("agency save", saved.error, "Perubahan profil agency gagal disimpan.");

    revalidatePath("/settings");
    revalidatePath("/documents");
    return result("success", "Profil agency berhasil disimpan.");
  } catch (error) {
    unstable_rethrow(error);
    return reportFailure("agency authorization", error, error instanceof Error ? error.message : "Profil agency gagal disimpan.");
  }
}

const billingSchema = z.object({
  agency_name: z.string().trim().max(160),
  address: z.string().trim().max(1200),
  email: z.union([z.literal(""), z.string().trim().email().max(254)]),
  phone: z.string().trim().max(40),
  bank_name: z.string().trim().max(120),
  bank_account_number: z.string().trim().max(80),
  bank_account_holder: z.string().trim().max(160),
  tax_identifier: z.string().trim().max(80),
  logo_url: z.union([z.literal(""), z.string().trim().url().max(1000).refine(value => new URL(value).protocol === "https:")]),
  authorized_signatory: z.string().trim().max(160),
  signatory_title: z.string().trim().max(120),
  default_payment_terms: z.string().trim().max(500),
});

export async function saveBillingProfileAction(
  _previous: SettingsActionResult,
  form: FormData,
): Promise<SettingsActionResult> {
  try {
    const ctx = await requireManager();
    const parsed = billingSchema.safeParse(Object.fromEntries([
      "agency_name", "address", "email", "phone", "bank_name", "bank_account_number",
      "bank_account_holder", "logo_url", "tax_identifier", "authorized_signatory", "signatory_title", "default_payment_terms",
    ].map(key => [key, field(form, key)])));
    const taxRate = z.coerce.number().finite().min(0).max(100).safeParse(field(form, "tax_rate_percent"));
    if (!parsed.success || !taxRate.success) return result("error", "Periksa informasi penagihan dan tarif pajak.");

    const billingData = {
      ...parsed.data,
      tax_configuration: { enabled: form.get("tax_enabled") === "on", rate: taxRate.data / 100 },
    };
    const { data: profile, error: lookupError } = await ctx.supabase
      .from("agency_billing_profiles").select("id").eq("is_singleton", true).maybeSingle();
    if (lookupError) return reportFailure("billing lookup", lookupError, "Informasi tagihan tidak dapat dimuat.");
    const saved = profile
      ? await ctx.supabase.from("agency_billing_profiles").update(billingData).eq("id", profile.id)
      : await ctx.supabase.from("agency_billing_profiles").insert({
          is_singleton: true,
          ...billingData,
          created_by: ctx.user.id,
        });
    if (saved.error) return reportFailure("billing save", saved.error, "Informasi tagihan gagal disimpan.");

    revalidatePath("/settings");
    revalidatePath("/documents");
    return result("success", "Informasi tagihan berhasil disimpan.");
  } catch (error) {
    unstable_rethrow(error);
    return reportFailure("billing authorization", error, error instanceof Error ? error.message : "Informasi tagihan gagal disimpan.");
  }
}

const preferenceSchema = z.object({
  language: z.enum(["id", "en"]),
  timezone: timezoneSchema,
  theme: z.enum(["light", "dark", "system"]).optional(),
  default_landing_page: z.enum(["/dashboard", "/tasks"]),
  default_task_view: z.enum(["table", "board"]),
});

export async function saveUserPreferencesAction(
  _previous: SettingsActionResult,
  form: FormData,
): Promise<SettingsActionResult> {
  try {
    const ctx = await getActiveWorkspaceContext();
    if (!ctx) return result("error", "Masuk untuk menyimpan preferensi.");
    const preferenceFields = [
      "language", "timezone", "theme", "default_landing_page", "default_task_view",
    ].filter(key => key !== "theme" || form.has("theme"));
    const parsed = preferenceSchema.safeParse(Object.fromEntries(preferenceFields.map(key => [key, field(form, key)])));
    if (!parsed.success) return result("error", "Periksa kembali preferensi yang dipilih.");
    const { error } = await ctx.supabase.from("user_preferences").upsert({
      member_id: ctx.user.id,
      ...parsed.data,
    }, { onConflict: "member_id" });
    if (error) return reportFailure("preferences save", error, "Preferensi tidak dapat disimpan.");
    (await cookies()).set(localeCookieName, parsed.data.language, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
    revalidatePath("/settings");
    revalidatePath("/", "layout");
    return result("success", "Preferensi berhasil disimpan.");
  } catch (error) {
    unstable_rethrow(error);
    return reportFailure("preferences authorization", error, "Preferensi tidak dapat disimpan.");
  }
}

export async function saveThemePreferenceAction(theme: unknown): Promise<SettingsActionResult> {
  const parsed = z.enum(["light", "dark", "system"]).safeParse(theme);
  if (!parsed.success) return result("error", "Tema yang dipilih tidak valid.");
  try {
    const ctx = await getActiveWorkspaceContext();
    if (!ctx) return result("error", "Masuk untuk menyimpan tema.");
    const { error } = await ctx.supabase.from("user_preferences").upsert({ member_id: ctx.user.id, theme: parsed.data }, { onConflict: "member_id" });
    if (error) return reportFailure("theme save", error, "Tema tidak dapat disimpan.");
    revalidatePath("/settings");
    return result("success", "Tema berhasil disimpan.");
  } catch (error) {
    unstable_rethrow(error);
    return reportFailure("theme authorization", error, "Tema tidak dapat disimpan.");
  }
}

const notificationKeys = [
  "task_assignment", "collaborator_updates", "deadline_reminders", "overdue_tasks",
  "task_status_updates", "approval_updates", "workspace_announcements",
] as const;

export async function saveNotificationPreferencesAction(
  _previous: SettingsActionResult,
  form: FormData,
): Promise<SettingsActionResult> {
  try {
    const ctx = await getActiveWorkspaceContext();
    if (!ctx) return result("error", "Masuk untuk menyimpan preferensi notifikasi.");
    const values = Object.fromEntries(notificationKeys.map(key => [key, form.get(key) === "on"]));
    const emailEnabled = form.get("email_enabled") === "on";
    const inAppEnabled = form.get("in_app_enabled") === "on";
    const offsets = [...new Set(form.getAll("reminder_offset").map(value => Number(value)).filter(value => [7, 3, 1, 0].includes(value)))].sort((a, b) => b - a);
    const reminderTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).safeParse(field(form, "reminder_time"));
    if (!reminderTime.success) return result("error", "Pilih waktu pengingat yang valid.");
    const quietStart = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).safeParse(field(form, "quiet_hours_start"));
    const quietEnd = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).safeParse(field(form, "quiet_hours_end"));
    const quietDays = [...new Set(form.getAll("quiet_hours_day").map(Number))].filter(day => Number.isInteger(day) && day >= 0 && day <= 6);
    if (!quietStart.success || !quietEnd.success || (form.get("quiet_hours_enabled") === "on" && quietDays.length === 0)) return result("error", "Periksa waktu dan hari Quiet Hours.");
    const { error } = await ctx.supabase.from("notification_preferences").upsert({
      member_id: ctx.user.id,
      ...values,
      email_enabled: emailEnabled,
      in_app_enabled: inAppEnabled,
      quiet_hours_enabled: form.get("quiet_hours_enabled") === "on",
      quiet_hours_start: quietStart.data,
      quiet_hours_end: quietEnd.data,
      quiet_hours_days: quietDays,
      allow_critical_during_quiet_hours: form.get("allow_critical_during_quiet_hours") === "on",
      push_high_priority: form.get("push_high_priority") === "on",
      push_normal_priority: form.get("push_normal_priority") === "on",
      push_low_priority: form.get("push_low_priority") === "on",
      category_invoice: form.get("category_invoice") === "on",
      category_purchase_order: form.get("category_purchase_order") === "on",
      category_sales: form.get("category_sales") === "on",
      category_inventory: form.get("category_inventory") === "on",
      category_system: form.get("category_system") === "on",
      category_announcements: form.get("category_announcements") === "on",
    }, { onConflict: "member_id" });
    if (error) return reportFailure("notification preferences save", error, "Preferensi notifikasi tidak dapat disimpan.");

    const { data: userPreference, error: timezoneError } = await ctx.supabase.from("user_preferences").select("timezone").eq("member_id", ctx.user.id).maybeSingle();
    if (timezoneError) return reportFailure("reminder timezone lookup", timezoneError, "Zona waktu pengingat tidak dapat dimuat.");
    const reminderResult = await ctx.supabase.from("task_notification_preferences").upsert({
      member_id: ctx.user.id,
      email_enabled: emailEnabled && values.deadline_reminders,
      reminder_offsets_days: offsets,
      reminder_time: reminderTime.data,
      timezone: userPreference?.timezone ?? "Asia/Jakarta",
    }, { onConflict: "member_id" });
    if (reminderResult.error) return reportFailure("task reminder save", reminderResult.error, "Preferensi email pengingat gagal disimpan.");

    revalidatePath("/settings");
    revalidatePath("/tasks");
    return result("success", "Preferensi notifikasi berhasil disimpan.");
  } catch (error) {
    unstable_rethrow(error);
    return reportFailure("notification authorization", error, "Preferensi notifikasi tidak dapat disimpan.");
  }
}

const profileSchema = z.object({
  full_name: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(40),
  job_title: z.string().trim().max(120),
});

export async function saveProfileAction(
  _previous: SettingsActionResult,
  form: FormData,
): Promise<SettingsActionResult> {
  try {
    const ctx = await getActiveWorkspaceContext();
    if (!ctx) return result("error", "Masuk untuk memperbarui profil.");
    const parsed = profileSchema.safeParse(Object.fromEntries(
      ["full_name", "phone", "job_title"].map(key => [key, field(form, key)]),
    ));
    if (!parsed.success) return result("error", "Nama wajib diisi; periksa panjang setiap kolom.");
    const { error } = await ctx.supabase.rpc("update_own_agency_member_profile", {
      p_full_name: parsed.data.full_name,
      p_phone: parsed.data.phone,
      p_job_title: parsed.data.job_title,
    });
    if (error) return reportFailure("profile save", error, "Profil tidak dapat disimpan.");
    revalidatePath("/settings");
    revalidatePath("/", "layout");
    return result("success", "Profil berhasil disimpan.");
  } catch (error) {
    unstable_rethrow(error);
    return reportFailure("profile authorization", error, "Profil tidak dapat disimpan.");
  }
}

export async function saveOwnAvatarAction(avatarPath: unknown): Promise<SettingsActionResult> {
  if (typeof avatarPath !== "string") return result("error", "Foto profil tidak valid.");
  try {
    const ctx = await getActiveWorkspaceContext();
    if (!ctx) return result("error", "Masuk untuk memperbarui foto profil.");
    const validPath = avatarPath === "" || new RegExp(`^${ctx.user.id}/avatar-[a-f0-9-]{36}\\.jpg$`, "i").test(avatarPath);
    if (!validPath) return result("error", "Foto profil tidak valid.");
    const { error } = await ctx.supabase.rpc("update_own_agency_member_avatar", { p_avatar_path: avatarPath });
    if (error) return reportFailure("avatar save", error, "Foto profil tidak dapat disimpan.");
    revalidatePath("/settings");
    revalidatePath("/", "layout");
    return result("success", avatarPath ? "Foto profil berhasil diperbarui." : "Foto profil berhasil dihapus.");
  } catch (error) {
    unstable_rethrow(error);
    return reportFailure("avatar authorization", error, "Foto profil tidak dapat diperbarui.");
  }
}

const memberSchema = z.object({
  id: z.string().uuid(),
  action: z.enum(["profile", "role", "deactivate", "reactivate"]),
  role: z.enum(["owner", "admin", "member"]).optional(),
  full_name: z.string().trim().min(2).max(120).optional(),
  job_title: z.string().trim().max(120).optional(),
});

export async function manageTeamMemberAction(
  _previous: SettingsActionResult,
  form: FormData,
): Promise<SettingsActionResult> {
  try {
    const ctx = await requireManager();
    const parsed = memberSchema.safeParse({
      id: field(form, "id"),
      action: field(form, "action"),
      role: field(form, "role") || undefined,
      full_name: field(form, "full_name") || undefined,
      job_title: field(form, "job_title"),
    });
    if (!parsed.success) return result("error", "Pilihan anggota tidak valid.");
    if (parsed.data.id === ctx.user.id && parsed.data.action !== "profile") {
      return result("error", "Untuk keamanan, akun sendiri tidak dapat dinonaktifkan atau diubah perannya.");
    }
    if (parsed.data.role === "owner" && ctx.role !== "owner") return result("error", "Hanya owner yang dapat menetapkan peran owner.");
    if (parsed.data.action === "role" && parsed.data.role === "admin" && ctx.role !== "owner") {
      return result("error", "Hanya owner yang dapat menetapkan peran admin.");
    }
    const update = parsed.data.action === "profile"
      ? { full_name: parsed.data.full_name, job_title: parsed.data.job_title }
      : parsed.data.action === "role"
        ? { role: parsed.data.role, can_manage_members: parsed.data.role !== "member" }
        : { is_active: parsed.data.action === "reactivate" };
    if (parsed.data.action === "profile" && !parsed.data.full_name) return result("error", "Nama anggota wajib diisi.");
    if (parsed.data.action === "role" && !parsed.data.role) return result("error", "Pilih peran anggota.");
    const { error } = await ctx.supabase.from("agency_members").update(update).eq("id", parsed.data.id);
    if (error) return reportFailure("team update", error, "Perubahan anggota ditolak. Pastikan hak akses dan aturan owner terpenuhi.");
    revalidatePath("/settings");
    revalidatePath("/", "layout");
    return result("success", "Informasi anggota berhasil diperbarui.");
  } catch (error) {
    unstable_rethrow(error);
    return reportFailure("team authorization", error, error instanceof Error ? error.message : "Perubahan anggota gagal.");
  }
}

function invitationRedirectUrl() {
  const base = process.env.NEXT_PUBLIC_APP_URL;
  if (!base) throw new Error("URL aplikasi belum dikonfigurasi untuk pengiriman undangan.");
  const url = new URL(base);
  const localHttp = process.env.NODE_ENV !== "production" && url.protocol === "http:" &&
    ["localhost", "127.0.0.1"].includes(url.hostname);
  if ((!localHttp && url.protocol !== "https:") || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new Error("URL callback undangan tidak valid.");
  }
  url.pathname = "/auth/callback";
  url.searchParams.set("flow", "invite");
  return url.toString();
}

const invitationSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  full_name: z.string().trim().min(2).max(120),
  role: z.enum(["admin", "member"]),
});

export async function inviteTeamMemberAction(
  _previous: SettingsActionResult,
  form: FormData,
): Promise<SettingsActionResult> {
  try {
    const ctx = await requireManager();
    const parsed = invitationSchema.safeParse(Object.fromEntries(
      ["email", "full_name", "role"].map(key => [key, field(form, key)]),
    ));
    if (!parsed.success) return result("error", "Masukkan nama, email, dan peran undangan yang valid.");
    if (parsed.data.role === "admin" && ctx.role !== "owner") {
      return result("error", "Hanya owner yang dapat mengundang admin.");
    }
    const duplicate = await ctx.supabase.from("agency_members").select("id").eq("email", parsed.data.email).maybeSingle();
    if (duplicate.error) return reportFailure("invitation lookup", duplicate.error, "Status email undangan tidak dapat diverifikasi.");
    if (duplicate.data) return result("error", "Email ini sudah terdaftar sebagai anggota agency.");

    const admin = createAdminClient();
    const { data, error } = await admin.auth.admin.inviteUserByEmail(parsed.data.email, {
      data: { full_name: parsed.data.full_name },
      redirectTo: invitationRedirectUrl(),
    });
    if (error || !data.user) return reportFailure("invitation delivery", error ?? new Error("Supabase Auth returned no user"), "Undangan tidak dapat dikirim. Periksa konfigurasi email Supabase.");

    const { error: memberError } = await admin.from("agency_members").insert({
      id: data.user.id,
      full_name: parsed.data.full_name,
      email: parsed.data.email,
      role: parsed.data.role,
      can_manage_members: parsed.data.role === "admin",
      is_active: false,
    });
    if (memberError) return reportFailure("invited member creation", memberError, "Email undangan terkirim, tetapi keanggotaan belum tersimpan. Periksa log dan pulihkan undangan sebelum mengirim ulang.");

    const { error: metadataError } = await admin.auth.admin.updateUserById(data.user.id, {
      app_metadata: { ...data.user.app_metadata, babe_invitation_pending: true },
    });
    if (metadataError) return reportFailure("invitation activation marker", metadataError, "Anggota tercatat, tetapi penanda aktivasi gagal disimpan. Hubungi administrator sebelum mengirim ulang.");
    revalidatePath("/settings");
    return result("success", "Undangan dikirim. Akses workspace aktif setelah anggota menetapkan password melalui tautan email.");
  } catch (error) {
    unstable_rethrow(error);
    return reportFailure("invitation authorization", error, error instanceof Error ? error.message : "Undangan tidak dapat dikirim.");
  }
}

export async function resendTeamInvitationAction(
  _previous: SettingsActionResult,
  form: FormData,
): Promise<SettingsActionResult> {
  try {
    const ctx = await requireManager();
    const id = z.string().uuid().safeParse(field(form, "id"));
    if (!id.success) return result("error", "Undangan tidak valid.");
    const { data: member, error: lookupError } = await ctx.supabase
      .from("agency_members").select("id,email,is_active").eq("id", id.data).maybeSingle();
    if (lookupError || !member?.email) return reportFailure("invitation lookup", lookupError, "Undangan tidak ditemukan.");
    if (member.is_active) return result("error", "Anggota ini sudah mengaktifkan akunnya.");
    const admin = createAdminClient();
    const { data: authUser, error: userError } = await admin.auth.admin.getUserById(member.id);
    if (userError || authUser.user?.app_metadata.babe_invitation_pending !== true) {
      return result("error", "Akun ini bukan undangan yang masih menunggu aktivasi.");
    }
    const { error } = await ctx.supabase.auth.resetPasswordForEmail(member.email, {
      redirectTo: invitationRedirectUrl(),
    });
    if (error) return reportFailure("invitation resend", error, "Email aktivasi tidak dapat dikirim ulang. Periksa konfigurasi email Supabase.");
    return result("success", "Tautan aktivasi dikirim ulang.");
  } catch (error) {
    unstable_rethrow(error);
    return reportFailure("invitation resend authorization", error, error instanceof Error ? error.message : "Undangan tidak dapat dikirim ulang.");
  }
}

export async function activateInvitedMemberAction(): Promise<SettingsActionResult> {
  const client = await createClient();
  const { data: { user }, error: authError } = await client.auth.getUser();
  if (authError || !user || user.app_metadata.babe_invitation_pending !== true) {
    return result("error", "Undangan tidak valid atau sudah digunakan.");
  }
  const admin = createAdminClient();
  const { data: member, error: lookupError } = await admin
    .from("agency_members").select("id,is_active").eq("id", user.id).maybeSingle();
  if (lookupError || !member) return reportFailure("invitation acceptance lookup", lookupError, "Keanggotaan undangan tidak ditemukan.");
  if (member.is_active) return result("success", "Akun workspace sudah aktif.");
  const { error: activateError } = await admin.from("agency_members").update({ is_active: true }).eq("id", user.id);
  if (activateError) return reportFailure("invitation acceptance", activateError, "Akun berhasil diverifikasi, tetapi aktivasi workspace gagal. Hubungi administrator.");
  const { error: metadataError } = await admin.auth.admin.updateUserById(user.id, {
    app_metadata: { ...user.app_metadata, babe_invitation_pending: false },
  });
  if (metadataError) return reportFailure("invitation marker cleanup", metadataError, "Workspace aktif, tetapi status aktivasi perlu diperiksa administrator.");
  revalidatePath("/", "layout");
  return result("success", "Akun aktif. Kamu dapat mulai menggunakan workspace.");
}
