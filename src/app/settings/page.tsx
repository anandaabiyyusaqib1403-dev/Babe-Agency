import Link from "next/link";
import { cookies } from "next/headers";
import { WorkspaceShell } from "@/components/workspace-shell";
import { Button, EmptyState, Input, Select, Textarea } from "@/components/ui";
import {
  designateWorkspaceAccessManagerAction,
  inviteTeamMemberAction,
  manageTeamMemberAction,
  resendTeamInvitationAction,
  saveAgencySettingsAction,
  saveBillingProfileAction,
  saveNotificationPreferencesAction,
  saveProfileAction,
  saveUserPreferencesAction,
} from "@/app/actions/settings-actions";
import { ChangePasswordForm } from "@/components/change-password-form";
import { EmailChangeForm, SettingsForm, ThemePreference } from "@/components/settings-forms";
import { getGoogleDriveAccessToken } from "@/lib/google-drive";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";
import { SetupNotice } from "@/components/setup-notice";
import { MemberAvatar } from "@/components/member-avatar";
import { ProfilePhotoEditor } from "@/components/profile-photo-editor";
import "./settings.css";
import { PushNotificationSettings } from "@/components/push-notification-settings";
import { defaultLocale, isLocale, localeCookieName, translate } from "@/lib/locale";

const sections = [
  ["profile", "Profil saya", "Kelola informasi akun dan data profil yang digunakan di ruang kerja."],
  ["workspace", "Workspace", "Kelola konfigurasi ruang kerja, akses, dan izin keuangan yang berlaku untuk tim."],
  ["agency", "Profil agency", "Atur identitas dan informasi brand agency."],
  ["members", "Anggota tim", "Kelola anggota dan administrasi akses workspace."],
  ["billing", "Informasi tagihan", "Atur identitas penagihan untuk dokumen dan invoice."],
  ["integrations", "Integrasi", "Periksa layanan eksternal yang benar-benar terhubung."],
  ["notifications", "Notifikasi", "Pilih peristiwa dan kanal notifikasi yang kamu inginkan."],
  ["preferences", "Preferensi", "Atur bahasa, format, tampilan, dan halaman awal."],
  ["security", "Keamanan", "Kelola password dan sesi akun."],
] as const;

type SettingsSection = (typeof sections)[number][0];
type ProfileData = {
  full_name: string;
  email: string | null;
  phone: string | null;
  job_title: string | null;
  is_active: boolean;
  joined_at: string | null;
  avatar_path: string;
};
type AgencyData = {
  agency_name: string;
  description: string;
  email: string;
  phone: string;
  website: string;
  address: string;
  logo_url: string;
  primary_color: string;
  secondary_color: string;
  timezone: string;
  currency: string;
  date_format: string;
};
type BillingData = {
  agency_name: string;
  address: string;
  email: string;
  phone: string;
  bank_name: string;
  bank_account_number: string;
  bank_account_holder: string;
  tax_identifier: string;
  logo_url: string | null;
  authorized_signatory: string;
  signatory_title: string;
  default_payment_terms: string;
  tax_configuration: unknown;
};
type PreferencesData = {
  language: string;
  date_format: string;
  time_format: string;
  timezone: string;
  theme: string;
  default_landing_page: string;
  default_task_view: string;
  selected_month_behavior: string;
};
type NotificationData = {
  task_assignment: boolean;
  collaborator_updates: boolean;
  deadline_reminders: boolean;
  overdue_tasks: boolean;
  task_status_updates: boolean;
  approval_updates: boolean;
  workspace_announcements: boolean;
  in_app_enabled: boolean;
  email_enabled: boolean;
  push_enabled: boolean;
  quiet_hours_enabled: boolean;
  quiet_hours_start: string;
  quiet_hours_end: string;
  quiet_hours_days: number[];
  allow_critical_during_quiet_hours: boolean;
  push_high_priority: boolean;
  push_normal_priority: boolean;
  push_low_priority: boolean;
  category_invoice: boolean;
  category_purchase_order: boolean;
  category_sales: boolean;
  category_inventory: boolean;
  category_system: boolean;
  category_announcements: boolean;
};
type MemberData = {
  id: string;
  full_name: string;
  email: string | null;
  job_title: string | null;
  role: string;
  is_active: boolean;
  joined_at: string | null;
};
type WorkspaceAuditData = { id: string; actor_id: string; subject_id: string | null; action: string; created_at: string };

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="settings-field"><span>{label}</span>{children}</label>;
}

function FormError({ children }: { children: React.ReactNode }) {
  return <p className="settings-notice settings-error" role="alert">{children}</p>;
}

function roleName(role: string) {
  return role === "owner" ? "Owner" : role === "admin" ? "Admin" : "Anggota";
}

function formatDate(value: string | null | undefined) {
  return value
    ? new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" }).format(new Date(value))
    : "Tidak tersedia";
}

function taxConfiguration(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { enabled: false, rate: 0 };
  const config = value as Record<string, unknown>;
  const rate = typeof config.rate === "number" && config.rate >= 0 && config.rate <= 1 ? config.rate : 0;
  return { enabled: config.enabled === true && rate > 0, rate };
}

async function googleDriveStatus() {
  try {
    const token = await getGoogleDriveAccessToken();
    const response = await fetch("https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)", {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return { state: "error", account: "", detail: "Google Drive menolak pemeriksaan koneksi. Periksa kembali otorisasi server." };
    const payload = await response.json() as { user?: { emailAddress?: string } };
    if (!payload.user?.emailAddress) return { state: "error", account: "", detail: "Akun Google tidak dapat diverifikasi." };
    return { state: "connected", account: payload.user.emailAddress, detail: "Kredensial server berhasil mengakses Google Drive." };
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    if (code === "google_drive_configuration_required") {
      return { state: "unavailable", account: "", detail: "Kredensial Google Drive belum dikonfigurasi di server." };
    }
    return { state: "error", account: "", detail: "Google Drive belum dapat diakses. Periksa konfigurasi atau otorisasi server." };
  }
}

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) return <SetupNotice />;
  const savedLocale = (await cookies()).get(localeCookieName)?.value;
  let locale = isLocale(savedLocale) ? savedLocale : defaultLocale;
  const t = (message: string) => translate(locale, message);
  const params = await searchParams;
  const requestedSection = typeof params.section === "string" ? params.section : "profile";
  const section: SettingsSection = sections.some(([key]) => key === requestedSection)
    ? requestedSection as SettingsSection
    : "profile";
  const email = ctx.user.email ?? ctx.member.email ?? "Tidak tersedia";
  const provider = typeof ctx.user.app_metadata.provider === "string" ? ctx.user.app_metadata.provider : "Supabase Auth";
  const canLoadAccess = ["profile", "workspace", "agency", "members", "billing"].includes(section);
  const canCheckManage = ["workspace", "agency", "members", "billing"].includes(section);

  let role = "";
  let sectionError = "";
  if (canLoadAccess) {
    const access = await ctx.supabase.from("agency_members").select("role").eq("id", ctx.user.id).maybeSingle();
    role = access.data?.role ?? "";
    if (access.error) sectionError = "Hak akses akun tidak dapat dimuat. Coba muat ulang halaman.";
  }
  const { data: canManageResult, error: managerCheckError } = canCheckManage
    ? await ctx.supabase.rpc("can_manage_agency_members")
    : { data: false, error: null };
  const canManage = canManageResult === true;
  if (managerCheckError) sectionError = "Hak akses pengelolaan tidak dapat diverifikasi.";

  let profile: ProfileData | null = null;
  let agency: AgencyData | null = null;
  let billing: BillingData | null = null;
  let preferences: PreferencesData | null = null;
  let notifications: NotificationData | null = null;
  let reminderPreferences: { email_enabled: boolean; reminder_offsets_days: number[]; reminder_time: string; timezone: string } | null = null;
  let members: MemberData[] | null = null;
  let drive: Awaited<ReturnType<typeof googleDriveStatus>> | null = null;
  let accessManagerId: string | null = null;
  let accessCandidates: Pick<MemberData, "id" | "full_name" | "role">[] = [];
  let accessAudit: WorkspaceAuditData[] = [];

  if (section === "profile") {
    const response = await ctx.supabase.from("agency_members").select("full_name,email,phone,job_title,is_active,joined_at,avatar_path").eq("id", ctx.user.id).maybeSingle();
    profile = response.data;
    if (response.error) sectionError = "Informasi profil gagal dimuat.";
  } else if (section === "workspace") {
    const [settingsResult, candidatesResult, auditResult] = await Promise.all([
      ctx.supabase.from("agency_settings").select("access_manager_member_id").eq("is_singleton", true).maybeSingle(),
      ctx.supabase.from("agency_members").select("id,full_name,role").eq("is_active", true).order("full_name").limit(100),
      canManage ? ctx.supabase.from("workspace_access_audit").select("id,actor_id,subject_id,action,created_at").order("created_at", { ascending: false }).limit(20) : Promise.resolve({ data: [], error: null }),
    ]);
    accessManagerId = settingsResult.data?.access_manager_member_id ?? null;
    accessCandidates = candidatesResult.data ?? [];
    accessAudit = auditResult.data ?? [];
    if (settingsResult.error || candidatesResult.error || auditResult.error) sectionError = "Informasi workspace atau riwayat akses gagal dimuat. Pastikan pembaruan pengelola akses sudah diterapkan.";
  } else if (section === "agency") {
    const response = await ctx.supabase.from("agency_settings")
      .select("agency_name,description,email,phone,website,address,logo_url,primary_color,secondary_color,timezone,currency,date_format")
      .eq("is_singleton", true).maybeSingle();
    agency = response.data;
    if (response.error) sectionError = "Profil agency gagal dimuat.";
  } else if (section === "members" && canManage) {
    const response = await ctx.supabase.from("agency_members")
      .select("id,full_name,email,job_title,role,is_active,joined_at")
      .order("full_name").limit(100);
    members = response.data;
    if (response.error) sectionError = "Daftar anggota gagal dimuat.";
  } else if (section === "billing" && canManage) {
    const response = await ctx.supabase.from("agency_billing_profiles")
      .select("agency_name,address,email,phone,bank_name,bank_account_number,bank_account_holder,logo_url,tax_identifier,authorized_signatory,signatory_title,default_payment_terms,tax_configuration")
      .eq("is_singleton", true).maybeSingle();
    billing = response.data;
    if (response.error) sectionError = "Informasi tagihan gagal dimuat.";
  } else if (section === "preferences") {
    const response = await ctx.supabase.from("user_preferences")
      .select("language,date_format,time_format,timezone,theme,default_landing_page,default_task_view,selected_month_behavior")
      .eq("member_id", ctx.user.id).maybeSingle();
    preferences = response.data;
    if (response.error) sectionError = "Preferensi gagal dimuat. Pastikan migrasi pengaturan sudah diterapkan.";
    if (isLocale(preferences?.language)) locale = preferences.language;
  } else if (section === "notifications") {
    const [notificationResponse, reminderResponse] = await Promise.all([
      ctx.supabase.from("notification_preferences")
        .select("task_assignment,collaborator_updates,deadline_reminders,overdue_tasks,task_status_updates,approval_updates,workspace_announcements,in_app_enabled,email_enabled,push_enabled,quiet_hours_enabled,quiet_hours_start,quiet_hours_end,quiet_hours_days,allow_critical_during_quiet_hours,push_high_priority,push_normal_priority,push_low_priority,category_invoice,category_purchase_order,category_sales,category_inventory,category_system,category_announcements")
        .eq("member_id", ctx.user.id).maybeSingle(),
      ctx.supabase.from("task_notification_preferences").select("email_enabled,reminder_offsets_days,reminder_time,timezone").eq("member_id", ctx.user.id).maybeSingle(),
    ]);
    notifications = notificationResponse.data;
    reminderPreferences = reminderResponse.data;
    if (notificationResponse.error || reminderResponse.error) sectionError = "Preferensi notifikasi gagal dimuat. Pastikan migrasi pengaturan sudah diterapkan.";
  } else if (section === "integrations") {
    drive = await googleDriveStatus();
  }

  const sectionInfo = sections.find(([key]) => key === section);

  return <WorkspaceShell title="Pengaturan" section="Ruang kerja / Pengaturan" memberName={ctx.member.full_name} memberEmail={email}>
    <div className="settings-layout">
      <nav className="settings-nav" aria-label={t("Bagian pengaturan")}>
        <p className="settings-nav-heading">{t("PENGATURAN")}</p>
        {sections.map(([key, label]) => <Link
          key={key}
          href={`/settings?section=${key}`}
          prefetch={false}
          aria-current={section === key ? "page" : undefined}
          className={section === key ? "settings-nav-link settings-nav-active" : "settings-nav-link"}
        >{t(label)}</Link>)}
      </nav>
      <section className="settings-content" aria-labelledby="settings-title">
        <header className="settings-section-heading">
          <div><h2 id="settings-title">{sectionInfo ? t(sectionInfo[1]) : ""}</h2><p>{sectionInfo ? t(sectionInfo[2]) : ""}</p></div>
        </header>
        {sectionError && <FormError>{sectionError}</FormError>}

        {section === "workspace" && !sectionError && <>
          <div className="settings-panel">
            <p className="settings-subheading">Pengelola akses workspace</p>
            <p className="settings-note">Hanya owner dan satu anggota yang ditunjuk secara khusus dapat mengundang anggota, mengubah akses workspace, atau mengelola izin keuangan. Peran admin saja tidak memberikan kewenangan tersebut.</p>
            <dl className="settings-details">
              <div><dt>Owner</dt><dd>{accessCandidates.find(member => member.role === "owner")?.full_name ?? "Owner workspace"} · Pengelola utama</dd></div>
              <div><dt>Pengelola kedua</dt><dd>{accessCandidates.find(member => member.id === accessManagerId)?.full_name ?? "Belum ditetapkan"}</dd></div>
              <div><dt>Peran akun saya</dt><dd>{role || "Anggota"}</dd></div>
              <div><dt>Akses pengelolaan</dt><dd>{canManage ? "Dapat mengelola akses" : "Informasi saja"}</dd></div>
            </dl>
            {role === "owner" && <SettingsForm action={designateWorkspaceAccessManagerAction} submitLabel={accessManagerId ? "Simpan pengelola" : "Tetapkan pengelola"} confirmSubmit="Perubahan pengelola akses akan langsung memberi atau mencabut kewenangan mengelola anggota dan izin keuangan. Lanjutkan?">
              <Field label="Pilih satu anggota aktif"><Select name="member_id" defaultValue={accessManagerId ?? ""}><option value="">Tidak ada pengelola kedua</option>{accessCandidates.filter(member => member.role !== "owner").map(member => <option value={member.id} key={member.id}>{member.full_name} · {member.role}</option>)}</Select></Field>
              <p className="settings-note">Owner tetap menjadi pengelola utama. Anggota yang dipilih tidak otomatis menjadi admin workspace.</p>
            </SettingsForm>}
            <div className="settings-actions-row">
              <Link className="settings-primary-link" href="/settings/workspace/financial-access">Kelola akses keuangan</Link>
            </div>
          </div>
          <div className="settings-panel settings-secondary-panel">
            <p className="settings-subheading">Riwayat pengelolaan akses</p>
            {accessAudit.length ? <ul className="settings-access-audit">{accessAudit.map(entry => {
              const actor = accessCandidates.find(member => member.id === entry.actor_id)?.full_name ?? "Pengelola workspace";
              const subject = accessCandidates.find(member => member.id === entry.subject_id)?.full_name ?? "anggota workspace";
              const event = entry.action === "second_manager_designated" ? `Menunjuk ${subject} sebagai pengelola kedua`
                : entry.action === "second_manager_removed" ? `Menghapus penunjukan pengelola kedua untuk ${subject}`
                  : entry.action === "member_role_changed" ? `Mengubah peran ${subject}`
                    : entry.action === "member_deactivated" ? `Menonaktifkan ${subject}` : `Mengaktifkan kembali ${subject}`;
              return <li key={entry.id}><span>{event}<small> oleh {actor}</small></span><time dateTime={entry.created_at}>{formatDate(entry.created_at)}</time></li>;
            })}</ul> : <p className="settings-note">Belum ada perubahan akses yang tercatat.</p>}
            <p className="settings-note">Akses lain tetap diatur melalui izin masing-masing modul. Perubahan owner memerlukan alur transfer khusus dan tidak tersedia di halaman ini.</p>
          </div>
        </>}

        {section === "profile" && !sectionError && profile && <>
          <div className="settings-panel">
            <div className="settings-profile-head">
              <MemberAvatar name={profile.full_name || ctx.member.full_name} className="settings-avatar" />
              <div><strong>{profile.full_name || ctx.member.full_name}</strong><span>{email}</span></div>
              <span className="settings-status">{profile.is_active ? "Aktif" : "Nonaktif"}</span>
            </div>
            <dl className="settings-details">
              <div><dt>Email akun</dt><dd>{email}</dd></div>
              <div><dt>Peran workspace</dt><dd>{role || "Anggota"}</dd></div>
              <div><dt>Status akun</dt><dd>{profile.is_active ? "Aktif" : "Nonaktif"}</dd></div>
              <div><dt>Akun dibuat</dt><dd>{formatDate(ctx.user.created_at)}</dd></div>
            </dl>
          </div>
          <div className="settings-panel settings-secondary-panel"><ProfilePhotoEditor userId={ctx.user.id} name={profile.full_name || ctx.member.full_name} hasAvatar={Boolean(profile.avatar_path)} /></div>
          <SettingsForm action={saveProfileAction}>
            <p className="settings-subheading">Informasi profil</p>
            <Field label="Nama tampilan"><Input name="full_name" defaultValue={profile.full_name ?? ""} required minLength={2} maxLength={120} /></Field>
            <div className="settings-form-grid">
              <Field label="Nomor telepon"><Input name="phone" type="tel" defaultValue={profile.phone ?? ""} maxLength={40} autoComplete="tel" /></Field>
              <Field label="Jabatan"><Input name="job_title" defaultValue={profile.job_title ?? ""} maxLength={120} /></Field>
            </div>
          </SettingsForm>
          <div className="settings-panel settings-secondary-panel">
            <p className="settings-subheading">Perubahan email</p>
            <p className="settings-note">Email hanya berubah setelah tautan verifikasi Supabase dikonfirmasi.</p>
            <EmailChangeForm email={email} />
          </div>
        </>}

        {section === "agency" && !sectionError && canManage && <SettingsForm action={saveAgencySettingsAction}>
          <p className="settings-subheading">Identitas agency</p>
          <div className="settings-form-grid">
            <Field label="Nama agency"><Input name="agency_name" defaultValue={agency?.agency_name ?? "BABE AGENCY"} required minLength={2} maxLength={120} /></Field>
            <Field label="Email agency"><Input name="email" type="email" defaultValue={agency?.email ?? ""} maxLength={254} /></Field>
            <Field label="Telepon"><Input name="phone" type="tel" defaultValue={agency?.phone ?? ""} maxLength={40} /></Field>
            <Field label="Situs web"><Input name="website" type="url" defaultValue={agency?.website ?? ""} maxLength={500} placeholder="https://" /></Field>
          </div>
          <Field label="Deskripsi"><Textarea name="description" rows={3} defaultValue={agency?.description ?? ""} maxLength={1200} /></Field>
          <Field label="Alamat agency"><Textarea name="address" rows={2} defaultValue={agency?.address ?? ""} maxLength={1200} /></Field>
          <Field label="URL logo (HTTPS)"><Input name="logo_url" type="url" defaultValue={agency?.logo_url ?? ""} maxLength={1000} placeholder="https://" /></Field>
          <p className="settings-note">Unggah file logo belum tersedia; gunakan URL gambar yang dapat diakses. Logo untuk dokumen invoice tetap dikelola di Informasi tagihan.</p>
          <p className="settings-subheading">Identitas brand dan wilayah</p>
          <div className="settings-form-grid">
            <Field label="Warna utama"><Input name="primary_color" type="color" defaultValue={agency?.primary_color ?? "#173E31"} /></Field>
            <Field label="Warna sekunder"><Input name="secondary_color" type="color" defaultValue={agency?.secondary_color ?? "#DCE8DF"} /></Field>
            <Field label="Zona waktu"><Input name="timezone" defaultValue={agency?.timezone ?? "Asia/Jakarta"} required maxLength={80} /></Field>
            <Field label="Mata uang"><Input name="currency" defaultValue={agency?.currency ?? "IDR"} required maxLength={3} /></Field>
            <Field label="Format tanggal"><Select name="date_format" defaultValue={agency?.date_format ?? "dd MMM yyyy"}><option value="dd MMM yyyy">05 Nov 2026</option><option value="yyyy-MM-dd">2026-11-05</option><option value="MM/dd/yyyy">11/05/2026</option></Select></Field>
          </div>
        </SettingsForm>}
        {section === "agency" && !sectionError && !canManage && <div className="settings-panel">
          <p className="settings-subheading">Identitas agency</p>
          <dl className="settings-details">
            <div><dt>Nama</dt><dd>{agency?.agency_name ?? "Belum diatur"}</dd></div>
            <div><dt>Email</dt><dd>{agency?.email || "Belum diatur"}</dd></div>
            <div><dt>Telepon</dt><dd>{agency?.phone || "Belum diatur"}</dd></div>
            <div><dt>Situs web</dt><dd>{agency?.website || "Belum diatur"}</dd></div>
            <div><dt>Alamat</dt><dd>{agency?.address || "Belum diatur"}</dd></div>
            <div><dt>Zona waktu</dt><dd>{agency?.timezone ?? "Asia/Jakarta"}</dd></div>
          </dl>
          <p className="settings-note">Hanya pengelola workspace yang dapat mengubah identitas agency.</p>
        </div>}

        {section === "members" && !sectionError && (canManage
          ? <div className="settings-stack">
            <SettingsForm action={inviteTeamMemberAction} submitLabel="Kirim undangan">
              <p className="settings-subheading">Undang anggota</p>
              <div className="settings-form-grid">
                <Field label="Nama lengkap"><Input name="full_name" required minLength={2} maxLength={120} /></Field>
                <Field label="Email kerja"><Input name="email" type="email" required maxLength={254} /></Field>
                <Field label="Peran workspace"><Select name="role" defaultValue="member"><option value="member">Anggota</option>{role === "owner" && <option value="admin">Admin</option>}</Select></Field>
              </div>
              <p className="settings-note">Undangan dikirim melalui Supabase Auth. Admin mengelola workspace; peran tidak membatasi akses operasional ke task atau pekerjaan client.</p>
            </SettingsForm>
            {members === null
              ? <FormError>Daftar anggota belum tersedia.</FormError>
              : !members.length
              ? <EmptyState title="Belum ada anggota">Anggota agency akan muncul di sini setelah mereka bergabung.</EmptyState>
              : <div className="settings-member-list">{members.map(member => <article className="settings-panel settings-member-card" key={member.id}>
                <div className="settings-member-heading">
                  <MemberAvatar name={member.full_name} memberId={member.id} className="settings-avatar" />
                  <div><strong>{member.full_name}</strong><span>{member.email || "Email belum tersedia"}</span></div>
                  <span className={member.is_active ? "settings-status" : "settings-status settings-status-muted"}>{member.is_active ? "Aktif" : "Nonaktif"}</span>
                </div>
                <dl className="settings-details">
                  <div><dt>Peran</dt><dd>{roleName(member.role)}</dd></div>
                  <div><dt>Jabatan</dt><dd>{member.job_title || "Belum diatur"}</dd></div>
                  <div><dt>Bergabung</dt><dd>{member.is_active ? formatDate(member.joined_at) : "Belum aktif"}</dd></div>
                </dl>
                <SettingsForm action={manageTeamMemberAction} submitLabel="Simpan anggota">
                  <input type="hidden" name="id" value={member.id} />
                  <input type="hidden" name="action" value="profile" />
                  <div className="settings-form-grid">
                    <Field label="Nama"><Input name="full_name" defaultValue={member.full_name} required minLength={2} maxLength={120} /></Field>
                    <Field label="Jabatan"><Input name="job_title" defaultValue={member.job_title ?? ""} maxLength={120} /></Field>
                  </div>
                </SettingsForm>
                <div className="settings-member-actions">
                  {member.id !== ctx.user.id && <SettingsForm action={manageTeamMemberAction} submitLabel="Ubah peran">
                    <input type="hidden" name="id" value={member.id} />
                    <input type="hidden" name="action" value="role" />
                    <Field label="Peran workspace"><Select name="role" defaultValue={member.role}>
                      {role === "owner" && <option value="owner">Owner</option>}
                      <option value="admin">Admin</option><option value="member">Anggota</option>
                    </Select></Field>
                  </SettingsForm>}
                  {!member.is_active && <SettingsForm action={resendTeamInvitationAction}>
                    <input type="hidden" name="id" value={member.id} />
                    <p className="settings-note">Undangan belum diaktifkan.</p>
                    <div className="settings-actions"><Button type="submit" variant="secondary">Kirim ulang aktivasi</Button></div>
                  </SettingsForm>}
                  {member.id !== ctx.user.id && member.role !== "owner" && <SettingsForm action={manageTeamMemberAction} submitLabel={member.is_active ? "Nonaktifkan anggota" : "Aktifkan anggota"}>
                    <input type="hidden" name="id" value={member.id} />
                    <input type="hidden" name="action" value={member.is_active ? "deactivate" : "reactivate"} />
                  </SettingsForm>}
                </div>
              </article>)}</div>}
            <p className="settings-note">Menampilkan maksimal 100 anggota. Data anggota terbatas pada informasi workspace.</p>
          </div>
          : <EmptyState title="Perlu akses pengelola workspace">Bagian ini hanya dapat dibuka owner atau anggota yang ditunjuk.</EmptyState>)}

        {section === "billing" && !sectionError && (canManage
          ? <div className="settings-stack">
            {!billing && <p className="settings-notice" role="status">Profil identitas penagihan belum dikonfigurasi. Isi dan simpan data di bawah agar dapat digunakan pada dokumen dan invoice. Informasi rekening mendukung pembayaran manual; langganan dan pemrosesan pembayaran online tidak termasuk pengaturan ini.</p>}
            <SettingsForm action={saveBillingProfileAction}>
              <p className="settings-subheading">Identitas penagihan</p>
              <div className="settings-form-grid">
                <Field label="Nama agency"><Input name="agency_name" defaultValue={billing?.agency_name ?? ""} maxLength={160} /></Field>
                <Field label="Email tagihan"><Input name="email" type="email" defaultValue={billing?.email ?? ""} maxLength={254} /></Field>
                <Field label="Telepon"><Input name="phone" defaultValue={billing?.phone ?? ""} maxLength={40} /></Field>
              </div>
              <Field label="Alamat tagihan"><Textarea name="address" defaultValue={billing?.address ?? ""} rows={3} maxLength={1200} /></Field>
              <Field label="Logo pada invoice (URL)"><Input name="logo_url" type="url" defaultValue={billing?.logo_url ?? ""} maxLength={1000} placeholder="https://" /></Field>
              <p className="settings-subheading">Informasi pembayaran</p>
              <div className="settings-form-grid">
                <Field label="Nama bank"><Input name="bank_name" defaultValue={billing?.bank_name ?? ""} maxLength={120} /></Field>
                <Field label="Nomor rekening"><Input name="bank_account_number" defaultValue={billing?.bank_account_number ?? ""} maxLength={80} autoComplete="off" /></Field>
                <Field label="Nama pemilik rekening"><Input name="bank_account_holder" defaultValue={billing?.bank_account_holder ?? ""} maxLength={160} /></Field>
              </div>
              <p className="settings-subheading">Informasi invoice</p>
              <div className="settings-form-grid">
                <Field label="Penanggung jawab"><Input name="authorized_signatory" defaultValue={billing?.authorized_signatory ?? ""} maxLength={160} /></Field>
                <Field label="Jabatan penanggung jawab"><Input name="signatory_title" defaultValue={billing?.signatory_title ?? ""} maxLength={120} /></Field>
              </div>
              <Field label="Ketentuan pembayaran"><Textarea name="default_payment_terms" defaultValue={billing?.default_payment_terms ?? ""} rows={2} maxLength={500} /></Field>
              <p className="settings-subheading">Pajak</p>
              <Field label="NPWP / identitas pajak"><Input name="tax_identifier" defaultValue={billing?.tax_identifier ?? ""} maxLength={80} /></Field>
              <div className="settings-form-grid">
                <label className="settings-toggle-row"><span><strong>Aktifkan pajak</strong></span><input type="checkbox" name="tax_enabled" defaultChecked={taxConfiguration(billing?.tax_configuration).enabled} /></label>
                <Field label="Tarif pajak (%)"><Input name="tax_rate_percent" type="number" min="0" max="100" step="0.01" defaultValue={taxConfiguration(billing?.tax_configuration).rate * 100} /></Field>
              </div>
              <p className="settings-note">Pajak hanya dihitung jika diaktifkan. Perubahan berlaku untuk invoice baru; invoice final tidak berubah.</p>
            </SettingsForm>
          </div>
          : <EmptyState title="Perlu akses pengelola workspace">Bagian ini hanya dapat dibuka owner atau anggota yang ditunjuk.</EmptyState>)}

        {section === "integrations" && drive && <div className="settings-panel settings-integrations">
          <div className="settings-integration-row">
            <div><strong>Google Drive</strong><p>Tempat penyimpanan dokumen dan file kerja BABE AGENCY. File yang diunggah dapat dibuka dan dikelola sesuai akses workspace.{drive.state !== "connected" ? " Saat koneksi tidak tersedia, file Drive mungkin belum dapat dibuka atau disimpan; coba lagi nanti atau hubungi pengelola workspace." : ""}</p></div>
            <span className={drive.state === "connected" ? "settings-status" : "settings-status settings-status-muted"}>
              {drive.state === "connected" ? "Terhubung" : drive.state === "unavailable" ? "Belum dikonfigurasi" : "Perlu diperiksa"}
            </span>
          </div>
          <p className="settings-note">Pemeriksaan dilakukan saat halaman ini dibuka. {drive.state === "connected" ? "Koneksi Drive berhasil diperiksa." : "Hubungi pengelola workspace untuk memeriksa kembali koneksi Drive."}</p>
        </div>}

        {section === "notifications" && !sectionError && <SettingsForm action={saveNotificationPreferencesAction}>
          <PushNotificationSettings publicKey={process.env.NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY ?? ""} />
          <fieldset className="settings-preference-group">
            <legend>Jam tenang</legend>
            <p className="settings-note">Notifikasi normal dan prioritas rendah ditahan selama jadwal ini, lalu dikirim setelah jam tenang selesai.</p>
            <label className="settings-toggle-row"><span><strong>Aktifkan jam tenang</strong><small>Atur waktu dan hari saat notifikasi ditunda.</small></span><input type="checkbox" name="quiet_hours_enabled" defaultChecked={notifications?.quiet_hours_enabled ?? false} /></label>
            <div className="settings-form-grid"><Field label="Mulai"><Input name="quiet_hours_start" type="time" defaultValue={(notifications?.quiet_hours_start ?? "22:00").slice(0, 5)} required /></Field><Field label="Selesai"><Input name="quiet_hours_end" type="time" defaultValue={(notifications?.quiet_hours_end ?? "07:00").slice(0, 5)} required /></Field></div>
            <p className="settings-note">Zona waktu: {(await ctx.supabase.from("user_preferences").select("timezone").eq("member_id",ctx.user.id).maybeSingle()).data?.timezone ?? "Asia/Jakarta"}. Rentang yang melewati tengah malam didukung.</p>
            <div className="settings-reminder-offsets" role="group" aria-label="Hari dengan jam tenang">{([[0,"Minggu"],[1,"Senin"],[2,"Selasa"],[3,"Rabu"],[4,"Kamis"],[5,"Jumat"],[6,"Sabtu"]] as const).map(([day,label])=><label key={day}><input type="checkbox" name="quiet_hours_day" value={day} defaultChecked={(notifications?.quiet_hours_days ?? [0,1,2,3,4,5,6]).includes(day)}/>{label}</label>)}</div>
            <label className="settings-toggle-row"><span><strong>Izinkan prioritas tinggi saat jam tenang</strong><small>Gunakan hanya untuk peringatan yang benar-benar kritis.</small></span><input type="checkbox" name="allow_critical_during_quiet_hours" defaultChecked={notifications?.allow_critical_during_quiet_hours ?? false}/></label>
          </fieldset>
          <fieldset className="settings-preference-group">
            <legend>Notifikasi push</legend>
            <p className="settings-note">Pilih kategori dan tingkat prioritas yang boleh dikirim ke perangkat terdaftar.</p>
            <p className="settings-subheading">Kategori</p>
            {([["category_invoice","Invoice"],["category_purchase_order","Purchase Order"],["category_sales","Penjualan"],["category_inventory","Inventaris"],["category_system","Sistem"],["category_announcements","Pengumuman umum"]] as const).map(([name,label])=><label className="settings-toggle-row" key={name}><span><strong>{label}</strong></span><input type="checkbox" name={name} defaultChecked={notifications?.[name] ?? true}/></label>)}
            <p className="settings-subheading">Prioritas</p>
            {([["push_high_priority","Tinggi"],["push_normal_priority","Normal"],["push_low_priority","Rendah"]] as const).map(([name,label])=><label className="settings-toggle-row" key={name}><span><strong>{label}</strong></span><input type="checkbox" name={name} defaultChecked={notifications?.[name] ?? (name !== "push_low_priority")}/></label>)}
          </fieldset>
          <fieldset className="settings-preference-group">
            <legend>Peristiwa yang diikuti</legend>
            <p className="settings-note">Notifikasi dalam aplikasi mengikuti aktivitas yang tersedia. Email hanya digunakan untuk pengingat deadline task.</p>
          {([
            ["task_assignment", "Penugasan task", "Saat task ditugaskan kepadamu."],
            ["collaborator_updates", "Perubahan kolaborator", "Saat kamu ditambahkan atau dihapus dari kolaborasi."],
            ["deadline_reminders", "Pengingat deadline", "Pengingat task sebelum tenggat."],
            ["task_status_updates", "Perubahan status task", "Saat status task yang kamu ikuti berubah."],
            ["approval_updates", "Persetujuan konten", "Saat konten diajukan atau keputusan review dibuat."],
          ] as const).map(([name, label, description]) => <label className="settings-toggle-row" key={name}>
            <span><strong>{label}</strong><small>{description}</small></span>
            <input type="checkbox" name={name} defaultChecked={notifications?.[name] ?? true} />
          </label>)}
            <p className="settings-note">Pengingat task terlambat, publikasi mendatang, isu penerbitan, dan pengumuman workspace belum memiliki kanal pengiriman khusus.</p>
          </fieldset>
          <fieldset className="settings-preference-group">
            <legend>Kanal penyampaian</legend>
            <label className="settings-toggle-row"><span><strong>Notifikasi dalam aplikasi</strong><small>Untuk penugasan task, kolaborasi, perubahan deadline, dan persetujuan konten yang didukung.</small></span><input type="checkbox" name="in_app_enabled" defaultChecked={notifications?.in_app_enabled ?? true} /></label>
            <label className="settings-toggle-row"><span><strong>Email pengingat deadline</strong><small>Pengiriman email bergantung pada konfigurasi worker reminder; kategori email lain belum didukung.</small></span><input type="checkbox" name="email_enabled" defaultChecked={reminderPreferences?.email_enabled ?? notifications?.email_enabled ?? false} /></label>
          </fieldset>
          <fieldset className="settings-preference-group">
            <legend>Jadwal pengingat deadline</legend>
            <p className="settings-note">Jadwal memakai zona waktu pada Preferensi. Perubahan akan memperbarui pengingat untuk task yang sudah memiliki tenggat.</p>
            <div className="settings-reminder-offsets" role="group" aria-label="Waktu pengingat sebelum deadline">
              {([[7, "7 hari sebelumnya"], [3, "3 hari sebelumnya"], [1, "1 hari sebelumnya"], [0, "Pada hari tenggat"]] as const).map(([offset, label]) => <label key={offset}><input type="checkbox" name="reminder_offset" value={offset} defaultChecked={(reminderPreferences?.reminder_offsets_days ?? [3, 1, 0]).includes(offset)} />{label}</label>)}
            </div>
            <Field label="Waktu pengiriman"><Input name="reminder_time" type="time" defaultValue={(reminderPreferences?.reminder_time ?? "09:00").slice(0, 5)} required /></Field>
          </fieldset>
        </SettingsForm>}

        {section === "preferences" && !sectionError && <SettingsForm action={saveUserPreferencesAction} themeStorageKey={`babe-theme:${email}`}>
          <p className="settings-subheading">{t("Bahasa dan wilayah")}</p>
          <div className="settings-form-grid">
            <Field label={t("Bahasa")}><Select name="language" defaultValue={preferences?.language ?? "id"}><option value="id">Bahasa Indonesia</option><option value="en">English</option></Select></Field>
            <Field label={t("Zona waktu")}><Input name="timezone" defaultValue={preferences?.timezone ?? "Asia/Jakarta"} required maxLength={80} /></Field>
          </div>
          <p className="settings-subheading">{t("Tampilan dan alur kerja")}</p>
          <div className="settings-form-grid">
            <Field label={t("Halaman awal")}><Select name="default_landing_page" defaultValue={preferences?.default_landing_page ?? "/dashboard"}><option value="/dashboard">{t("Ringkasan studio")}</option><option value="/tasks">{t("Daftar task")}</option></Select></Field>
            <Field label={t("Tampilan task")}><Select name="default_task_view" defaultValue={preferences?.default_task_view ?? "table"}><option value="table">{t("Tabel")}</option><option value="board">{t("Kanban")}</option></Select></Field>
          </div>
          <ThemePreference storageKey={`babe-theme:${email}`} initialTheme={preferences?.theme ?? "system"} />
          <p className="settings-note">{t("Bahasa mengubah bahasa antarmuka aplikasi. Zona waktu mengubah jadwal pengingat deadline. Halaman awal diterapkan setelah masuk dan tampilan task digunakan di Daftar task.")}</p>
        </SettingsForm>}

        {section === "security" && (
          <div className="settings-security-layout">
            <section className="settings-panel">
              <div className="settings-security-heading">
                <div>
                  <p className="settings-eyebrow">KEAMANAN AKUN</p>
                  <h3>Ubah password</h3>
                  <p>
                    Gunakan password yang kuat untuk menjaga keamanan
                    akun BABE Studio.
                  </p>
                </div>
                <span className="settings-security-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none">
                    <rect x="4" y="10" width="16" height="11" rx="2" />
                    <path d="M8 10V7a4 4 0 0 1 8 0v3" />
                  </svg>
                </span>
              </div>

              <ChangePasswordForm email={email} />

              <div className="settings-recovery">
                <span>Lupa password saat ini?</span>
                <Link href="/auth/forgot-password">
                  Reset password melalui email
                </Link>
              </div>
            </section>

            <section className="settings-panel settings-account-panel">
              <div className="settings-security-heading">
                <div>
                  <p className="settings-eyebrow">INFORMASI AKUN</p>
                  <h3>Sesi dan akun</h3>
                  <p>Informasi akun yang sedang digunakan.</p>
                </div>
              </div>

              <dl className="settings-details settings-security-details">
                <div>
                  <dt>Email akun</dt>
                  <dd>{email}</dd>
                </div>
                <div>
                  <dt>Penyedia autentikasi</dt>
                  <dd>{provider}</dd>
                </div>
                <div>
                  <dt>Masuk terakhir</dt>
                  <dd>
                    {ctx.user.last_sign_in_at
                      ? new Intl.DateTimeFormat("id-ID", {
                          dateStyle: "medium",
                          timeStyle: "short",
                          timeZone: "Asia/Jakarta",
                        }).format(new Date(ctx.user.last_sign_in_at))
                      : "Tidak tersedia"}
                  </dd>
                </div>
                <div>
                  <dt>Status workspace</dt>
                  <dd>
                    <span className="settings-status">
                      {ctx.member.is_active ? "Anggota aktif" : "Tidak aktif"}
                    </span>
                  </dd>
                </div>
              </dl>

              <div className="settings-danger-zone">
                <div>
                  <strong>Keluar dari akun</strong>
                  <p>
                    Akhiri sesi login pada akun yang sedang digunakan.
                  </p>
                </div>
                <form action="/auth/signout" method="post">
                  <button
                    className="settings-signout-button"
                    type="submit"
                  >
                    Keluar dari akun ini
                  </button>
                </form>
              </div>

              <p className="settings-note">
                Pengelolaan daftar perangkat dan sesi individual belum
                tersedia pada konfigurasi autentikasi saat ini.
              </p>
            </section>
          </div>
        )}
      </section>
    </div>
  </WorkspaceShell>;
}
