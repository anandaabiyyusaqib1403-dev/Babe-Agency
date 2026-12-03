"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { Button, Input, Select, Textarea } from "@/components/ui";
import { ConfirmationDialog, Dialog } from "@/components/ui-overlays";
import { deriveLeaderOverviewState, deriveTeamMembershipState } from "@/lib/leader-overview-model";
import type { LeaderOverviewCapabilities, TeamCapabilities } from "@/lib/leader-overview-model";
import type { LeaderHubCapabilities } from "@/lib/leader-hub";
import { deriveTeamDirectoryEmptyState } from "@/lib/leader-team-model";
import { calculateCompletionRate, formatCompletionRate, resolveLeaderPerformanceScope } from "@/lib/leader-performance-model";
import { safeAnnouncementDestination } from "@/lib/announcement-media-validation.mjs";

type HubContextValue = { overviewCapabilities: LeaderOverviewCapabilities; canManage: boolean; scope: "agency" | "team"; refreshKey: number; refresh: () => void; toast: (message: string, tone?: "success" | "error") => void };
const HubContext = createContext<HubContextValue | null>(null);

export function LeaderHubWorkspace({ activePath, capabilities, overviewCapabilities, children }: { activePath: string; capabilities: LeaderHubCapabilities; overviewCapabilities: LeaderOverviewCapabilities; children: ReactNode }) {
  const [refreshKey, setRefreshKey] = useState(0);
  const [notice, setNotice] = useState<{ message: string; tone: "success" | "error" } | null>(null);
  const refresh = useCallback(() => setRefreshKey(key => key + 1), []);
  const toast = useCallback((message: string, tone: "success" | "error" = "success") => {
    setNotice({ message, tone });
    window.setTimeout(() => setNotice(current => current?.message === message ? null : current), 4200);
  }, []);
  const value = useMemo(() => ({ overviewCapabilities, canManage: capabilities.canManage, scope: capabilities.scope, refreshKey, refresh, toast }), [overviewCapabilities, capabilities.canManage, capabilities.scope, refreshKey, refresh, toast]);
  return <HubContext.Provider value={value}>
    <div className="leader-hub-page" data-page={activePath}>{children}</div>
    {notice && <div className={`leader-hub-toast is-${notice.tone}`} role={notice.tone === "error" ? "alert" : "status"}>{notice.message}</div>}
  </HubContext.Provider>;
}

function useHub() {
  const context = useContext(HubContext);
  if (!context) throw new Error("Leader Hub controls must be inside LeaderHubWorkspace");
  return context;
}

type OverviewSection<T> = { status: "ready"; data: T } | { status: "error"; message: string; referenceId: string };
type Overview = { activeMembers?: number; membersWithoutTeam?: number; metrics: OverviewSection<{ activeTeams: number; inactiveTeams: number; activeMembers: number; membersWithoutTeam: number; publishedAnnouncements: number; scheduledAnnouncements: number; evaluations: number }>; activity: OverviewSection<Activity[]>; announcements: OverviewSection<Announcement[]>; teamDistribution: OverviewSection<{ id: string; name: string; memberCount: number }[]> };
type Activity = { id: string; actorName: string; action: string; resource_type: string; created_at: string };
type Announcement = { id: string; title: string; content: string; category: string; priority: string; author_id?: string; author_name?: string | null; authorName?: string | null; publication_status: string; target: { scope?: string; team_ids?: string[]; member_ids?: string[] } | null; published_at: string | null; scheduled_at?: string | null; expires_at?: string | null; image_path?: string | null; destination_url?: string | null; cta_label?: string | null; created_at: string; updated_at?: string };
type TeamLeader = { id: string; fullName: string; jobTitle?: string | null };
type Team = { capabilities?: TeamCapabilities; id: string; name: string; description: string; status: "active" | "inactive"; created_at?: string | null; updated_at?: string; membershipCount: number | null; countKind?: "active" | "recorded"; leaders?: TeamLeader[] };
type Member = { id: string; fullName: string; isActive: boolean; joinedAt: string; jobTitle: string | null; role?: string | null; leaderEligible?: boolean; teams: { teamId: string; teamName: string; status: string; teamStatus?: string; position: string; department: string }[] };
type Evaluation = { id: string; team_id: string; member_id: string; evaluator_id: string; period_start: string; period_end: string; ratings: Record<string, unknown>; observations: string; strengths: string; improvement_areas: string; recommendations: string; status: string; created_at: string };
type CreatedTeam = { id: string; complete: boolean; leaderFailure: boolean; membershipFailures: string[] };

function isAbortError(error: unknown) {
  return typeof error === "object" && error !== null && "name" in error && error.name === "AbortError";
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { ...init, headers: { ...(init?.body ? { "content-type": "application/json" } : {}), ...init?.headers }, cache: "no-store" });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: unknown; referenceId?: unknown } | null;
    const messages: Record<string, string> = { leader_access_required: "Akun Anda tidak memiliki akses untuk tindakan ini.", agency_scope_required: "Cakupan akses agency belum dapat diverifikasi.", agency_leader_access_required: "Perubahan struktur hanya tersedia untuk Leader dengan akses agency.", leader_team_access_required: "Akun Anda tidak memiliki akses ke tim yang dipilih.", leader_team_name_conflict: "Nama tim sudah digunakan. Pilih nama yang berbeda.", member_filters_unavailable: "Filter anggota lanjutan belum tersedia di environment ini.", team_creation_workflow_unavailable: "Layanan pembuatan tim lengkap belum tersedia di project ini. Data belum disimpan.", team_directory_feature_unavailable: "Pemilahan berdasarkan jumlah anggota belum tersedia di project ini.", leader_hub_unavailable: "Layanan Leader Hub belum siap atau belum dikonfigurasi.", performance_service_unavailable: "Layanan performa tugas belum tersedia di environment ini.", invalid_team: "Periksa kembali nama dan deskripsi tim.", invalid_team_membership: "Periksa kembali anggota yang dipilih.", invalid_announcement: "Periksa kembali isi pengumuman.", invalid_announcement_target: "Pilih target audiens yang valid dalam cakupan akses Anda.", announcement_target_access_required: "Audiens pengumuman tidak lagi berada dalam cakupan akses Anda.", announcement_team_access_required: "Satu atau beberapa tim tidak termasuk dalam cakupan akses Anda.", announcement_member_scope_required: "Satu atau beberapa anggota tidak termasuk dalam cakupan akses Anda.", announcement_author_required: "Hanya pembuat pengumuman atau Super Admin yang dapat menerbitkannya.", announcement_not_publishable: "Status pengumuman sudah berubah. Muat ulang daftar sebelum mencoba lagi.", announcement_not_due: "Waktu terbit pengumuman terjadwal belum tiba.", announcement_already_expired: "Masa berlaku pengumuman telah lewat.", invalid_leader_evaluation: "Periksa kembali data evaluasi.", announcement_no_active_recipients: "Pengumuman tidak memiliki penerima aktif selain penulis. Pilih audiens lain sebelum menerbitkan atau menjadwalkan." };
    const errorCode = typeof body?.error === "string" ? body.error : "";
    const referenceId = typeof body?.referenceId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.referenceId)
      ? body.referenceId
      : null;
    throw new Error(messages[errorCode] ?? (referenceId
      ? `Permintaan belum berhasil. Hubungi administrator dengan ID referensi ${referenceId}.`
      : "Permintaan belum berhasil. Coba lagi atau hubungi administrator."));
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

function useApiData<T>(path: string | null, refreshKey: number, params = "") {
  const [state, setState] = useState<{ data: T | null; pagination: { page: number; pageSize: number; total: number } | null; summary: Record<string, number> | null; capabilities: Record<string, boolean | string> | null; loading: boolean; error: string | null }>({ data: null, pagination: null, summary: null, capabilities: null, loading: true, error: null });
  const requestController = useRef<AbortController | null>(null);
  const reload = useCallback(async () => {
    requestController.current?.abort();
    if (!path) {
      requestController.current = null;
      setState({ data: null, pagination: null, summary: null, capabilities: null, loading: false, error: null });
      return;
    }
    const controller = new AbortController();
    requestController.current = controller;
    setState(current => ({ ...current, loading: true, error: null }));
    try {
      const result = await api<{ data: T; pagination?: { page: number; pageSize: number; total: number }; summary?: Record<string, number> | null; capabilities?: Record<string, boolean | string> | null }>(`${path}${params}`, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setState({ data: result.data, pagination: result.pagination ?? null, summary: result.summary ?? null, capabilities: result.capabilities ?? null, loading: false, error: null });
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error)) return;
      setState(current => ({ ...current, loading: false, error: error instanceof Error ? error.message : "Data tidak dapat dimuat." }));
    } finally {
      if (requestController.current === controller) requestController.current = null;
    }
  }, [path, params]);
  useEffect(() => {
    void reload();
    return () => {
      const controller = requestController.current;
      requestController.current = null;
      if (controller && !controller.signal.aborted) controller.abort();
    };
  }, [reload, refreshKey]);
  return { ...state, reload };
}

function useHubAction() {
  const hub = useHub();
  const [pending, setPending] = useState(false);
  const run = useCallback(async <T,>(operation: () => Promise<T>, options?: { suppressSuccessToast?: boolean }) => {
    setPending(true);
    try { const result = await operation(); if (!options?.suppressSuccessToast) hub.toast("Perubahan berhasil disimpan."); hub.refresh(); return result; }
    catch (error) { hub.toast(error instanceof Error ? error.message : "Perubahan belum berhasil.", "error"); return null; }
    finally { setPending(false); }
  }, [hub]);
  return { pending, run };
}

function MetricIcon({ type }: { type: "teams" | "members" | "announcements" | "evaluations" | "assigned" | "completed" | "progress" | "rate" }) {
  const paths = {
    teams: <><rect x="3" y="4" width="7" height="6" rx="1" /><rect x="14" y="4" width="7" height="6" rx="1" /><rect x="8.5" y="14" width="7" height="6" rx="1" /><path d="M6.5 10v2h5M17.5 10v2h-5" /></>,
    members: <><circle cx="9" cy="8" r="3" /><path d="M3.5 20v-1.5a5.5 5.5 0 0 1 11 0V20M16 5.5a3 3 0 0 1 0 5.8M18 15a4.5 4.5 0 0 1 2.5 4v1" /></>,
    announcements: <><path d="M4 13V8a2 2 0 0 1 2-2h2l9-3v17l-9-3H6a2 2 0 0 1-2-2v-2" /><path d="m8 17 1 4h4l-2-3.3M4 9v5" /></>,
    evaluations: <><path d="M7 3h10a2 2 0 0 1 2 2v16H5V5a2 2 0 0 1 2-2Z" /><path d="M9 8h6M9 12h6M9 16l2 2 4-4" /></>,
    assigned: <><path d="M8 6h13M8 12h13M8 18h13" /><path d="M3 6h.01M3 12h.01M3 18h.01" /></>,
    completed: <><circle cx="12" cy="12" r="9" /><path d="m8 12 2.5 2.5L16 9" /></>,
    progress: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    rate: <><circle cx="12" cy="12" r="9" /><path d="m15 9-6 6M9 9h.01M15 15h.01" /></>,
  };
  return <span className="leader-hub-metric-mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">{paths[type]}</svg></span>;
}

function Metric({ label, value, detail, mark, type, loading, error, referenceId, onRetry }: { label: string; value: number | string | null | undefined; detail?: string; mark?: string; type?: "teams" | "members" | "announcements" | "evaluations" | "assigned" | "completed" | "progress" | "rate"; loading?: boolean; error?: string; referenceId?: string; onRetry?: () => void }) {
  return <article className="leader-hub-metric">{type ? <MetricIcon type={type} /> : <span className="leader-hub-metric-mark" aria-hidden="true">{mark}</span>}<p>{label}</p>{loading ? <span className="leader-hub-metric-skeleton" aria-label="Memuat" /> : error ? <div className="leader-hub-metric-error"><strong>-</strong><small>{error}</small>{referenceId && <small>Ref. {referenceId}</small>}{onRetry && <button type="button" onClick={onRetry}>Coba lagi</button>}</div> : <><strong>{typeof value === "number" ? new Intl.NumberFormat("id-ID").format(value) : (typeof value === "string" ? value : "Belum tersedia")}</strong>{detail && <small>{detail}</small>}</>}</article>;
}

function Section({ title, eyebrow, action, children, className = "" }: { title: string; eyebrow?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`leader-hub-panel ${className}`}><header className="leader-hub-panel-heading"><div>{eyebrow && <p className="leader-hub-eyebrow">{eyebrow}</p>}<h2>{title}</h2></div>{action}</header>{children}</section>;
}

function State({ loading, error, empty, children, onRetry }: { loading: boolean; error: string | null; empty: boolean; children: ReactNode; onRetry?: () => void }) {
  if (loading) return <div className="leader-hub-skeleton-list" aria-label="Memuat data" aria-busy="true"><span /><span /><span /></div>;
  if (error) return <div className="leader-hub-inline-error" role="alert"><span>{error}</span>{onRetry && <Button onClick={onRetry}>Coba lagi</Button>}</div>;
  if (empty) return null;
  return <>{children}</>;
}

function Pill({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "success" | "warning" | "danger" | "info" }) {
  return <span className={`leader-hub-pill is-${tone}`}>{children}</span>;
}

function statusText(status: string) {
  return ({ active: "Aktif", inactive: "Nonaktif", on_leave: "Cuti", draft: "Draft", scheduled: "Terjadwal", published: "Terbit", cancelled: "Dibatalkan", expired: "Kedaluwarsa", archived: "Diarsipkan", finalized: "Final", pending: "Menunggu", delivered: "Terkirim", failed: "Gagal", processing: "Diproses" } as Record<string, string>)[status] ?? status;
}

function toneFor(status: string): "neutral" | "success" | "warning" | "danger" | "info" {
  if (["active", "published", "finalized", "delivered"].includes(status)) return "success";
  if (["scheduled", "pending", "processing", "on_leave"].includes(status)) return "warning";
  if (["inactive", "cancelled", "expired", "archived", "failed"].includes(status)) return "neutral";
  return "info";
}

function dateLabel(value: string | null | undefined, withTime = false) {
  if (!value) return "Belum tersedia";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Tanggal tidak valid" : new Intl.DateTimeFormat("id-ID", withTime ? { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" } : { dateStyle: "medium", timeZone: "Asia/Jakarta" }).format(date);
}

export function LeaderOverviewExperience({ currentDate }: { currentDate: string }) {
  const hub = useHub();
  const { data: overview, loading, error, reload } = useApiData<Overview>(hub.overviewCapabilities.canViewAgencySummary ? "/api/leader/overview?recentLimit=8" : null, hub.refreshKey);
  const metrics = overview?.metrics.status === "ready" ? overview.metrics.data : null;
  const activities = overview?.activity.status === "ready" ? overview.activity.data : null;
  const announcements = overview?.announcements.status === "ready" ? overview.announcements.data : null;
  const teams = overview?.teamDistribution.status === "ready" ? overview.teamDistribution.data : null;
  const sectionError = error ? { message: error, referenceId: "" } : null;
  const metricsError = sectionError ?? (overview?.metrics.status === "error" ? overview.metrics : null);
  const activityError = sectionError ?? (overview?.activity.status === "error" ? overview.activity : null);
  const announcementsError = sectionError ?? (overview?.announcements.status === "error" ? overview.announcements : null);
  const teamDistributionError = sectionError ?? (overview?.teamDistribution.status === "error" ? overview.teamDistribution : null);
  const directory = useApiData<Team[]>("/api/leader/teams?page=1&pageSize=4&includeTeamCapabilities=1", hub.refreshKey);
  const welcome = <header className="leader-overview-header"><div><p className="leader-hub-eyebrow">LEADER HUB</p><h2>Ruang kerja tim Anda</h2><p>Kelola anggota, koordinasikan pekerjaan, dan pantau perkembangan tim BABE AGENCY dalam satu tempat.</p></div><div><Pill tone="success">{hub.scope === "agency" ? "Workspace agency" : "Workspace tim"}</Pill><time>{currentDate}</time></div></header>;
  const view = deriveLeaderOverviewState({
    access: "authorized", // Access loading/errors/denial are handled by the server shell before mounting.
    capabilities: hub.overviewCapabilities,
    teams: { loading: directory.loading, error: directory.error, data: directory.data, total: directory.pagination?.total ?? null },
    summary: { loading, error: metricsError?.message ?? activityError?.message ?? announcementsError?.message ?? teamDistributionError?.message ?? null, ready: Boolean(overview) },
  });
  if (view.state === "DATA_LOADING") return <div className="leader-hub-stack">{welcome}<LeaderOverviewSkeleton /></div>;
  if (view.state === "DATA_ERROR") return <div className="leader-hub-stack">{welcome}<OverviewError message={view.error ?? "Data belum dapat dimuat."} referenceId={directory.error ? "" : (metricsError ?? activityError ?? announcementsError ?? teamDistributionError)?.referenceId ?? ""} onRetry={() => { void directory.reload(); if (view.capabilities.canViewAgencySummary) void reload(); }} /><OverviewQuickAccess capabilities={view.capabilities} performanceTeamId={view.performanceTeamId} /></div>;
  if (view.state !== "AGENCY_SCOPE_READY") return <div className="leader-hub-stack">
    {welcome}
    {view.state === "TEAM_SCOPE_READY" ? <OverviewTeams teams={directory.data ?? []} /> : <OverviewOnboarding canCreateTeam={view.capabilities.canCreateTeam} />}
    <OverviewQuickAccess capabilities={view.capabilities} performanceTeamId={view.performanceTeamId} />
    {!view.capabilities.canViewAgencySummary && <section className="leader-hub-scope-notice" role="status"><strong>Tampilan ringkasan agency-wide tidak tersedia dalam cakupan akses Anda.</strong><p>Anda tetap dapat mengelola dan memantau tim yang ditugaskan kepada Anda.</p></section>}
  </div>;
  return <div className="leader-hub-stack">
    {welcome}
    <div className="leader-hub-metrics" aria-label="Ringkasan Leader Hub"><Metric label="Tim aktif" value={metrics?.activeTeams} detail={metrics ? `${new Intl.NumberFormat("id-ID").format(metrics.inactiveTeams)} tim nonaktif` : undefined} type="teams" loading={hub.scope === "agency" && loading} error={metricsError?.message} referenceId={metricsError?.referenceId} onRetry={() => void reload()} /><Metric label="Anggota aktif" value={metrics?.activeMembers} detail={metrics ? `${new Intl.NumberFormat("id-ID").format(metrics.membersWithoutTeam)} belum bergabung ke tim` : undefined} type="members" loading={hub.scope === "agency" && loading} error={metricsError?.message} referenceId={metricsError?.referenceId} onRetry={() => void reload()} /><Metric label="Pengumuman terbit" value={metrics?.publishedAnnouncements} detail={metrics ? `${new Intl.NumberFormat("id-ID").format(metrics.scheduledAnnouncements)} terjadwal` : undefined} type="announcements" loading={hub.scope === "agency" && loading} error={metricsError?.message} referenceId={metricsError?.referenceId} onRetry={() => void reload()} /><Metric label="Evaluasi tercatat" value={metrics?.evaluations} detail="Evaluasi tersimpan" type="evaluations" loading={hub.scope === "agency" && loading} error={metricsError?.message} referenceId={metricsError?.referenceId} onRetry={() => void reload()} /></div>
    <div className="leader-hub-overview-grid">
      <Section title="Jejak Operasional" eyebrow="Aktivitas terbaru" action={activities && <span className="leader-hub-section-count">{activities.length} aktivitas</span>}>
        {metrics?.activeTeams === 0 && teams?.length === 0 && <div className="leader-hub-empty-inline leader-hub-no-teams"><strong>Struktur tim belum tersedia</strong><p>Belum ada tim yang terdaftar. Struktur organisasi dapat disusun melalui Manajemen Tim.</p><Link className="leader-hub-text-link" href={LEADER_HUB_ROUTES.teams}>Kelola Struktur Tim <span aria-hidden="true">→</span></Link></div>}
        {loading ? <div className="leader-hub-skeleton-list" aria-label="Memuat aktivitas" aria-busy="true"><span /><span /><span /></div> : activityError ? <OverviewError message={activityError.message} referenceId={activityError.referenceId} onRetry={() => void reload()} /> : activities?.length ? <ol className="leader-hub-activity-list">{activities.map(item => <li key={item.id}><ActivityIcon resourceType={item.resource_type} /><div><strong>{activityLabel(item)}</strong><span>{item.actorName} · {dateLabel(item.created_at, true)}</span></div><Pill tone="info">{item.resource_type}</Pill></li>)}</ol> : <div className="leader-hub-empty-compact"><strong>Belum ada aktivitas tercatat</strong><p>Riwayat aktivitas BABE AGENCY akan muncul di sini setelah ada aktivitas yang tercatat.</p></div>}
      </Section>
      <Section title="Komunikasi Agensi" eyebrow="Pengumuman terbaru" action={<Link className="leader-hub-text-link" href={LEADER_HUB_ROUTES.announcements}>Lihat semua <span aria-hidden="true">→</span></Link>}>
        {loading ? <div className="leader-hub-skeleton-list" aria-label="Memuat pengumuman" aria-busy="true"><span /><span /><span /></div> : announcementsError ? <OverviewError message={announcementsError.message} referenceId={announcementsError.referenceId} onRetry={() => void reload()} /> : announcements?.length ? <div className="leader-hub-announcement-list">{announcements.map(item => <article key={item.id}><div><Pill tone={item.priority === "urgent" ? "danger" : item.priority === "high" ? "warning" : "neutral"}>{priorityLabel(item.priority)}</Pill><Pill tone="success">{statusText(item.publication_status)}</Pill><time>{dateLabel(item.published_at)}</time></div><Link href={`${LEADER_HUB_ROUTES.announcements}?selected=${encodeURIComponent(item.id)}`}><strong>{item.title}</strong></Link><p>{truncate(item.content, 118)}</p><small className="leader-hub-announcement-author">{item.authorName ?? "BABE AGENCY"}</small></article>)}</div> : <div className="leader-hub-empty-compact"><strong>Belum ada pengumuman terbit</strong><p>Pengumuman aktif dari BABE AGENCY akan tampil di sini.</p></div>}
      </Section>
    </div>
    <div className="leader-hub-overview-bottom"><Section title="Struktur BABE AGENCY" eyebrow="Komposisi organisasi">{metrics ? <><div className="leader-hub-structure-stats"><div><strong>{new Intl.NumberFormat("id-ID").format(metrics.activeMembers)}</strong><span>Anggota aktif</span></div><div><strong>{new Intl.NumberFormat("id-ID").format(metrics.activeMembers - metrics.membersWithoutTeam)}</strong><span>Anggota dalam tim</span></div><div><strong>{new Intl.NumberFormat("id-ID").format(metrics.membersWithoutTeam)}</strong><span>Belum memiliki tim</span></div><div><strong>{new Intl.NumberFormat("id-ID").format(metrics.activeTeams)}</strong><span>Tim aktif</span></div></div>{loading ? <div className="leader-hub-skeleton-list" aria-label="Memuat distribusi tim" aria-busy="true"><span /><span /></div> : teams?.length ? <div className="leader-hub-team-distribution"><div className="leader-hub-team-distribution-heading"><strong>Distribusi anggota</strong><Link href={LEADER_HUB_ROUTES.teams}>Semua tim <span aria-hidden="true">→</span></Link></div>{teams.map(team => <div className="leader-hub-team-distribution-row" key={team.id}><span>{team.name}</span><strong>{new Intl.NumberFormat("id-ID").format(team.memberCount)} <small>anggota tercatat</small></strong></div>)}</div> : teamDistributionError ? <OverviewError message={teamDistributionError.message} referenceId={teamDistributionError.referenceId} onRetry={() => void reload()} /> : teams && metrics.activeTeams === 0 ? <div className="leader-hub-structure-empty"><strong>Struktur tim belum tersedia</strong><p>Belum ada tim yang terdaftar. Struktur organisasi dapat disusun melalui Manajemen Tim.</p><Link className="leader-hub-button-link" href={LEADER_HUB_ROUTES.teams}>Kelola Struktur Tim <span aria-hidden="true">→</span></Link></div> : null}</> : loading ? <div className="leader-hub-skeleton-list" aria-label="Memuat struktur" aria-busy="true"><span /><span /></div> : metricsError ? <OverviewError message={metricsError.message} referenceId={metricsError.referenceId} onRetry={() => void reload()} /> : <p className="leader-hub-muted-copy">Ringkasan struktur memerlukan cakupan akses agency.</p>}</Section>
      <OverviewQuickAccess capabilities={view.capabilities} performanceTeamId={view.performanceTeamId} /></div>
  </div>;
}


function OverviewTeams({ teams }: { teams: Team[] }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = teams.find(team => team.id === selectedId) ?? null;
  return <Section title="Tim dalam ruang kerja Anda" eyebrow="TEAM WORKSPACE">
    <div className="leader-overview-team-grid">{teams.map(team => <OverviewTeam key={team.id} team={team} onOpen={() => setSelectedId(team.id)} />)}</div>
    <Link className="leader-hub-text-link" href={LEADER_HUB_ROUTES.teams}>Lihat semua tim <span aria-hidden="true">&rarr;</span></Link>
    <TeamManagementDialog team={selected} teams={teams.filter(team => team.capabilities?.canManageMemberships)} canManage={selected?.capabilities?.canManageMemberships === true} membershipOnly onClose={() => setSelectedId(null)} />
  </Section>;
}

function OverviewTeam({ team, onOpen }: { team: Team; onOpen: () => void }) {
  const hub = useHub();
  const roster = useApiData<TeamMember[]>(team.status === "active" ? `/api/leader/teams/${team.id}/members?page=1&pageSize=1` : null, hub.refreshKey);
  const membershipState = deriveTeamMembershipState({ loading: roster.loading, error: roster.error, total: roster.pagination?.total ?? null });
  return <article className="leader-overview-team"><div><MetricIcon type="teams" /><Pill tone={toneFor(team.status)}>{statusText(team.status)}</Pill></div><h3>{team.name}</h3>
    {team.status !== "active" ? <p>Tim nonaktif. Buka Manajemen Tim untuk melihat struktur yang tersimpan.</p> : membershipState === "LOADING" ? <div className="leader-hub-skeleton-list" aria-label={`Memuat anggota ${team.name}`} aria-busy="true"><span /><span /></div> : membershipState === "ERROR" ? <OverviewError message={roster.error ?? "Keanggotaan tim belum dapat diverifikasi."} referenceId="" onRetry={() => void roster.reload()} /> : <>
      {membershipState === "EMPTY" ? <><strong>Tim sudah tersedia</strong><p>Mulai lengkapi struktur tim dengan menambahkan anggota yang sesuai.</p></> : <p>{roster.pagination?.total} anggota dalam tim. {team.description || "Koordinasikan pekerjaan dan perkembangan anggota di sini."}</p>}
      <Button onClick={onOpen}>{team.capabilities?.canManageMemberships ? "Kelola anggota" : "Lihat anggota"}</Button>
    </>}
  </article>;
}

function useTeamCreation() {
  const hub = useHub();
  const { pending, run } = useHubAction();
  const createTeam = async (payload: { name: string; description: string; leaderId?: string | null; initialMemberIds?: string[] }, onCreated: (team: CreatedTeam) => void) => {
    if (!hub.overviewCapabilities.canCreateTeam) return;
    const result = await run(() => api<{ data: CreatedTeam }>("/api/leader/teams", { method: "POST", body: JSON.stringify(payload) }), { suppressSuccessToast: true });
    if (!result) return;
    if (result.data.complete) hub.toast("Tim berhasil dibuat beserta anggota awal.");
    else {
      const failures = [
        result.data.membershipFailures.length ? `${result.data.membershipFailures.length} penambahan anggota awal` : null,
        result.data.leaderFailure ? "penetapan ketua" : null,
      ].filter(Boolean).join(" dan ");
      hub.toast(`Tim dibuat, tetapi ${failures} belum berhasil. Periksa dan lengkapi dari detail tim.`, "error");
    }
    onCreated(result.data);
    hub.refresh();
  };
  return { pending, createTeam };
}

export function LeaderOverviewSkeleton() {
  return <div className="leader-overview-skeleton" role="status" aria-label="Memuat ruang kerja tim" aria-busy="true"><div className="leader-hub-skeleton-list"><span /><span /><span /></div><div className="leader-overview-skeleton-steps">{[1, 2, 3].map(step => <div className="leader-hub-skeleton-list" key={step}><span /><span /></div>)}</div></div>;
}

function OverviewOnboarding({ canCreateTeam }: { canCreateTeam: boolean }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLDivElement>(null);
  const { pending, createTeam } = useTeamCreation();
  return <>
    <section className="leader-onboarding" aria-labelledby="leader-onboarding-title">
      <div className="leader-onboarding-orbit" aria-hidden="true">
        <span className="leader-onboarding-orbit-ring is-outer" /><span className="leader-onboarding-orbit-ring is-middle" /><span className="leader-onboarding-orbit-ring is-inner" />
        <span className="leader-onboarding-avatar is-one"><span /></span><span className="leader-onboarding-avatar is-two"><span /></span><span className="leader-onboarding-avatar is-three"><span /></span><span className="leader-onboarding-avatar is-four"><span /></span><span className="leader-onboarding-avatar is-five"><span /></span>
        <span className="leader-onboarding-add-mark"><MemberAddMark /></span>
      </div>
      <div className="leader-onboarding-copy"><p className="leader-hub-eyebrow">TEAM WORKSPACE</p><h2 id="leader-onboarding-title">{canCreateTeam ? "Bangun tim pertama BABE." : "Belum ada tim yang ditugaskan."}</h2><p>{canCreateTeam ? "Buat struktur tim dan pilih anggota yang akan bekerja bersama dalam satu ruang kerja BABE AGENCY." : "Tim yang berada dalam cakupan akses Anda akan muncul di sini setelah administrator memberikan penugasan."}</p>{canCreateTeam && <div className="leader-onboarding-actions" ref={triggerRef}><Link className="leader-onboarding-secondary" href={`${LEADER_HUB_ROUTES.teams}?view=members`}>Lihat Direktori Anggota</Link><Button variant="primary" onClick={() => setOpen(true)}>Buat Tim Pertama</Button></div>}</div>
    </section>
    {canCreateTeam && <TeamForm open={open} team={null} onClose={() => { if (!pending) { setOpen(false); requestAnimationFrame(() => triggerRef.current?.querySelector("button")?.focus()); } }} onSave={payload => createTeam(payload, () => setOpen(false))} pending={pending} />}
  </>;
}

function MemberAddMark() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="7" r="3" /><path d="M3.5 19c.7-3 2.6-4.6 5.5-4.6 1.8 0 3.2.6 4.2 1.8" /><path d="M17.5 11.5v7M14 15h7" /></svg>;
}

function OverviewQuickAccess({ capabilities, performanceTeamId }: { capabilities: LeaderOverviewCapabilities; performanceTeamId?: string }) {
  return <Section title="Akses cepat" eyebrow="MODUL LEADER HUB" className="leader-overview-access"><nav className="leader-hub-shortcuts" aria-label="Akses cepat Leader Hub">{[
    { enabled: true, href: LEADER_HUB_ROUTES.teams, type: "teams" as const, name: "Manajemen Tim", description: "Atur struktur dan anggota tim." },
    { enabled: capabilities.canViewTeamPerformance, href: performanceTeamId ? `${LEADER_HUB_ROUTES.performance}?teamId=${encodeURIComponent(performanceTeamId)}` : LEADER_HUB_ROUTES.performance, type: "evaluations" as const, name: "Performa Tim", description: "Pantau pekerjaan dan evaluasi tim." },
    { enabled: capabilities.canViewAnnouncements, href: LEADER_HUB_ROUTES.announcements, type: "announcements" as const, name: "Pengumuman", description: "Sampaikan informasi dan arahan." },
    { enabled: capabilities.canViewAnnouncementHistory, href: LEADER_HUB_ROUTES.history, type: "progress" as const, name: "Riwayat Pengumuman", description: "Telusuri publikasi dan pengiriman." },
  ].map(item => item.enabled ? <Link key={item.href} href={item.href}><MetricIcon type={item.type} /><strong>{item.name}</strong><small>{item.description}</small><span className="leader-hub-shortcut-arrow" aria-hidden="true">&#8599;</span></Link> : <div className="leader-overview-restricted" key={item.href}><MetricIcon type={item.type} /><strong>{item.name}</strong><small>Tersedia setelah tim ditugaskan kepada Anda.</small></div>)}</nav></Section>;
}

const LEADER_HUB_ROUTES = { teams: "/leader/team", performance: "/leader/performance", announcements: "/leader/announcements", history: "/leader/announcements/history" } as const;

function OverviewError({ message, referenceId, onRetry }: { message: string; referenceId: string; onRetry: () => void }) {
  return <div className="leader-hub-inline-error" role="alert"><div><strong>Bagian ini belum dapat dimuat</strong><p>{message}</p>{referenceId && <small>Referensi: {referenceId}</small>}</div><Button onClick={onRetry}>Coba lagi</Button></div>;
}

function ActivityIcon({ resourceType }: { resourceType: string }) {
  const value = resourceType.toLocaleLowerCase("id-ID");
  const type = value.includes("announcement") ? "announcements" : value.includes("evaluation") ? "evaluations" : value.includes("member") ? "members" : "teams";
  return <span className="leader-hub-activity-icon"><MetricIcon type={type} /></span>;
}

function activityLabel(item: Activity) {
  const action = item.action.replace(/[._-]+/g, " ").trim();
  const resource = item.resource_type.replace(/[._-]+/g, " ").trim();
  return `${capitalize(action)} · ${capitalize(resource)}`;
}
function priorityLabel(priority: string) { return ({ normal: "Normal", high: "Penting", urgent: "Mendesak" } as Record<string, string>)[priority] ?? priority; }
function truncate(value: string, length: number) { return value.length > length ? `${value.slice(0, length).trimEnd()}…` : value; }
function capitalize(value: string) { return value ? value[0].toLocaleUpperCase("id-ID") + value.slice(1) : value; }

export function LeaderTeamExperience({ initialView = "teams" }: { initialView?: "teams" | "members" }) {
  const hub = useHub();
  const { createTeam, pending: creatingTeam } = useTeamCreation();
  const [view, setView] = useState<"teams" | "members">(initialView);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState("name_asc");
  const [teamDialog, setTeamDialog] = useState(false);
  const [editTeam, setEditTeam] = useState<Team | null>(null);
  const [assignMember, setAssignMember] = useState<Member | null>(null);
  const [teamDetails, setTeamDetails] = useState<Team | null>(null);
  const [memberStatus, setMemberStatus] = useState("active");
  const [assignment, setAssignment] = useState("all");
  const teamPageSize = 25;
  const memberPageSize = 25;
  const teamQuery = useMemo(() => `?page=${page}&pageSize=${teamPageSize}&sort=${sort}${search ? `&search=${encodeURIComponent(search)}` : ""}${status !== "all" ? `&status=${status}` : ""}`, [page, search, status, sort]);
  const memberQuery = useMemo(() => `?page=${page}&pageSize=${memberPageSize}&status=${memberStatus}&assignment=${assignment}${search ? `&search=${encodeURIComponent(search)}` : ""}`, [page, search, memberStatus, assignment]);
  const teams = useApiData<Team[]>(`/api/leader/teams`, hub.refreshKey, teamQuery);
  const availableTeams = useApiData<Team[]>(hub.canManage ? "/api/leader/teams?page=1&pageSize=100&status=active" : null, hub.refreshKey);
  const members = useApiData<Member[]>(`/api/leader/members`, hub.refreshKey, memberQuery);
  const teamTotal = useApiData<Team[]>("/api/leader/teams?page=1&pageSize=1", hub.refreshKey);
  const activeTeamTotal = useApiData<Team[]>("/api/leader/teams?page=1&pageSize=1&status=active", hub.refreshKey);
  const agencySummary = useApiData<Overview>(hub.scope === "agency" ? "/api/leader/overview?recentLimit=1" : null, hub.refreshKey);
  const { pending, run } = useHubAction();
  const [confirm, setConfirm] = useState<Team | null>(null);
  const shownTeams = teams.data ?? [];
  const loadedTotal = view === "teams" ? teams.pagination?.total : members.pagination?.total;
  const metricData = hub.scope === "agency" && agencySummary.data?.metrics.status === "ready" ? agencySummary.data.metrics.data : null;
  const metricFailure = agencySummary.data?.metrics.status === "error" ? agencySummary.data.metrics : null;
  const memberFiltersAvailable = hub.scope === "agency" && members.capabilities?.memberStatus === true;
  const assignmentFilterAvailable = members.capabilities?.assignmentFilter === true;
  const totalAssignedTeams = teamTotal.pagination?.total ?? null;
  const pageSize = view === "teams" ? teamPageSize : memberPageSize;
  const totalPages = Math.max(1, Math.ceil((loadedTotal ?? 0) / pageSize));
  useEffect(() => {
    if (!teamDetails) return;
    const latest = teams.data?.find(team => team.id === teamDetails.id);
    if (latest && latest !== teamDetails) setTeamDetails(latest);
  }, [teams.data, teamDetails]);
  return <div className="leader-hub-stack">
    <div className={`leader-hub-metrics leader-hub-metrics-compact${hub.scope !== "agency" ? " leader-hub-team-scope-metrics" : ""}`}><Metric label="Total tim" value={teamTotal.pagination?.total} detail="Tim dalam cakupan akses Anda" type="teams" loading={teamTotal.loading} error={teamTotal.error ?? undefined} onRetry={() => void teamTotal.reload()} /><Metric label="Tim aktif" value={activeTeamTotal.pagination?.total} detail="Tim berstatus aktif" type="teams" loading={activeTeamTotal.loading} error={activeTeamTotal.error ?? undefined} onRetry={() => void activeTeamTotal.reload()} />{hub.scope === "agency" && <><Metric label="Anggota aktif" value={metricData?.activeMembers} detail="Anggota aktif BABE AGENCY" type="members" loading={agencySummary.loading} error={agencySummary.error ?? metricFailure?.message} referenceId={metricFailure?.referenceId} onRetry={() => void agencySummary.reload()} /><Metric label="Belum tergabung" value={metricData?.membersWithoutTeam} detail="Tanpa keanggotaan tim aktif" type="members" loading={agencySummary.loading} error={agencySummary.error ?? metricFailure?.message} referenceId={metricFailure?.referenceId} onRetry={() => void agencySummary.reload()} /></>}</div>
    {hub.scope !== "agency" && <p className="leader-team-scope-note" role="note">Metrik dan direktori anggota agency-wide memerlukan cakupan akses agency. Daftar ini mengikuti tim yang ditugaskan kepada Anda.</p>}
    <Section title={view === "teams" ? "Struktur Tim" : "Direktori Anggota"} eyebrow="Organisasi BABE AGENCY" action={hub.canManage && view === "teams" ? <Button variant="primary" onClick={() => setTeamDialog(true)}>Buat Tim</Button> : undefined}>
      <p className="leader-team-section-copy">{view === "teams" ? "Kelola susunan organisasi, anggota, dan pembagian tanggung jawab BABE AGENCY." : hub.scope === "agency" ? "Direktori anggota aktif BABE AGENCY, terpisah dari daftar anggota pada tiap tim." : "Anggota aktif yang ditampilkan hanya berasal dari tim dalam cakupan akses Anda."}</p>
      <div className="leader-hub-toolbar"><div className="leader-hub-segmented" role="tablist" aria-label="Tampilan manajemen"><button type="button" role="tab" aria-selected={view === "teams"} onClick={() => { setView("teams"); setPage(1); }}>Tim</button><button type="button" role="tab" aria-selected={view === "members"} onClick={() => { setView("members"); setPage(1); }}>Direktori anggota</button></div><label className="leader-hub-search"><span className="visually-hidden">Cari {view === "teams" ? "tim, deskripsi, atau ketua" : "anggota atau tim"}</span><span aria-hidden="true"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="8.5" cy="8.5" r="5.5"/><path d="m13 13 4 4"/></svg></span><Input value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} placeholder={view === "teams" ? "Cari tim, deskripsi, atau ketua" : "Cari nama anggota"} /></label>{view === "teams" ? <><Select aria-label="Filter status tim" value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}><option value="all">Semua status</option><option value="active">Tim aktif</option><option value="inactive">Tim nonaktif</option></Select><Select aria-label="Urutkan tim" value={sort} onChange={event => { setSort(event.target.value); setPage(1); }}><option value="name_asc">Nama A–Z</option><option value="name_desc">Nama Z–A</option><option value="newest">Terbaru</option><option value="oldest">Terlama</option><option value="members" disabled={teams.capabilities?.memberSort !== true}>Jumlah anggota</option></Select></> : <><Select aria-label="Filter status anggota" value={memberStatus} onChange={event => { setMemberStatus(event.target.value); setAssignment("all"); setPage(1); }}><option value="active">Anggota aktif</option><option value="all" disabled={!memberFiltersAvailable}>Semua anggota</option><option value="inactive" disabled={!memberFiltersAvailable}>Nonaktif</option></Select><Select aria-label="Filter penempatan tim" value={assignment} disabled={!assignmentFilterAvailable} onChange={event => { setAssignment(event.target.value); setPage(1); }}><option value="all">Semua penempatan</option><option value="assigned">Sudah tergabung</option><option value="unassigned" disabled={hub.scope !== "agency"}>Belum tergabung</option></Select></>}</div>
      {view === "members" && !memberFiltersAvailable && !members.loading && <div className="leader-team-filter-note" role="note"><strong>{hub.scope === "agency" ? "Filter direktori terbatas" : "Direktori dibatasi ke tim dalam cakupan akses"}</strong><p>{hub.scope === "agency" ? "Direktori ini saat ini mendukung anggota aktif dan pencarian nama." : "Hanya anggota aktif pada tim yang ditugaskan yang tersedia. Data agency-wide tidak termasuk dalam cakupan ini."}</p></div>}
      {view === "members" && memberFiltersAvailable && members.summary && <div className="leader-hub-member-summary"><Metric label="Anggota aktif" value={members.summary.activeMembers} type="members" /><Metric label="Sudah tergabung" value={members.summary.assignedMembers} type="teams" /><Metric label="Belum tergabung" value={members.summary.unassignedMembers} type="members" /><Metric label="Nonaktif" value={members.summary.inactiveMembers} type="members" /></div>}
      {view === "teams" ? <State loading={teams.loading} error={teams.error} empty={!teams.error && !teams.loading && !shownTeams.length} onRetry={() => void teams.reload()}>{shownTeams.length ? <div className="leader-hub-team-grid">{shownTeams.map(team => <TeamCard key={team.id} team={team} canManage={hub.canManage} onManage={() => setTeamDetails(team)} onEdit={() => setEditTeam(team)} onDeactivate={() => setConfirm(team)} onActivate={() => { void run(() => api(`/api/leader/teams/${team.id}`, { method: "PATCH", body: JSON.stringify({ name: team.name, description: team.description, status: "active" }) })).then(result => { if (result !== null) hub.toast("Tim berhasil diaktifkan kembali."); }); }} />)}</div> : null}</State> : <State loading={members.loading} error={members.error} empty={!members.error && !members.loading && !(members.data?.length)} onRetry={() => void members.reload()}>{members.data?.length ? <><p className="leader-team-table-hint">Geser tabel secara horizontal untuk melihat semua kolom.</p><div className="leader-hub-table-wrap" role="region" aria-label="Direktori anggota" tabIndex={0}><table className="leader-hub-table"><thead><tr><th>Anggota</th><th>Peran</th><th>Tim</th><th>Status</th><th>Bergabung</th><th>Tindakan</th></tr></thead><tbody>{members.data.map(member => <tr key={member.id}><td><strong>{member.fullName}</strong></td><td>{member.jobTitle || member.role || "Belum diatur"}</td><td>{member.teams.length ? member.teams.map(team => <span className="leader-hub-team-tag" key={team.teamId}>{team.teamName}</span>) : <span className="leader-hub-no-team">Belum tergabung</span>}</td><td><Pill tone={member.isActive ? "success" : "neutral"}>{member.isActive ? "Aktif" : "Nonaktif"}</Pill></td><td>{dateLabel(member.joinedAt)}</td><td>{hub.canManage && member.isActive && (member.teams[0] ? <Button onClick={() => { const assigned = member.teams[0]; if (!assigned) return; setTeamDetails(shownTeams.find(team => team.id === assigned.teamId) ?? { id: assigned.teamId, name: assigned.teamName, description: "", status: assigned.teamStatus === "inactive" ? "inactive" : "active", created_at: null, membershipCount: null }); }}>Kelola tim</Button> : <Button onClick={() => setAssignMember(member)} disabled={!(availableTeams.data ?? shownTeams).some(team => team.status === "active")}>Tambahkan ke tim</Button>)}</td></tr>)}</tbody></table></div></> : null}</State>}
      {view === "teams" && !teams.loading && !teams.error && !shownTeams.length && <div className="leader-hub-empty-inline"><strong>{search || status !== "all" ? "Tidak ada tim yang cocok dengan pencarian atau filter." : hub.scope === "team" && !hub.canManage && totalAssignedTeams === 0 ? "Belum ada tim yang ditugaskan." : "Belum ada struktur tim"}</strong><p>{search || status !== "all" ? "Ubah kata kunci atau status untuk melihat tim lain." : hub.scope === "team" && !hub.canManage && totalAssignedTeams === 0 ? "Daftar ini hanya menampilkan tim yang ditugaskan kepada Anda. Hubungi administrator jika Anda memerlukan akses ke tim." : "Mulai susun struktur organisasi BABE AGENCY agar pengelolaan anggota lebih terarah."}</p>{!search && status === "all" && hub.canManage && <Button variant="primary" onClick={() => setTeamDialog(true)}>Buat Tim Pertama</Button>}</div>}
      {view === "members" && !members.loading && !members.error && !members.data?.length && <MemberDirectoryEmpty state={deriveTeamDirectoryEmptyState({ search, assignment, memberFiltersAvailable, memberStatus, scope: hub.scope, totalAssignedTeams })} />}
      {!teams.error && !members.error && (loadedTotal ?? 0) > 0 && <div className="leader-hub-pagination"><span>{loadedTotal} catatan</span><div><Button disabled={page <= 1} onClick={() => setPage(value => Math.max(1, value - 1))}>Sebelumnya</Button><span>Halaman {page} dari {totalPages}</span><Button disabled={page >= totalPages} onClick={() => setPage(value => value + 1)}>Berikutnya</Button></div></div>}
    </Section>
    {!hub.canManage && <p className="leader-hub-permission-note">Anda dapat melihat tim dan direktori sesuai cakupan akses. Hubungi Super Admin untuk perubahan struktur.</p>}
    <TeamForm open={teamDialog || Boolean(editTeam)} team={editTeam} onClose={() => { setTeamDialog(false); setEditTeam(null); }} onSave={async payload => { if (editTeam) { const result = await run(() => api(`/api/leader/teams/${editTeam.id}`, { method: "PATCH", body: JSON.stringify({ ...payload, status: editTeam.status }) })); if (result) { hub.toast("Perubahan tim berhasil disimpan."); setTeamDialog(false); setEditTeam(null); hub.refresh(); } return; } await createTeam(payload, result => { setTeamDialog(false); setEditTeam(null); if (!result.complete) setTeamDetails({ id: result.id, name: payload.name, description: payload.description, status: "active", membershipCount: null }); }); }} pending={pending || creatingTeam} stickyActions />
    <MemberAssignmentDialog member={assignMember} teams={availableTeams.data ?? shownTeams} onClose={() => setAssignMember(null)} /><TeamManagementDialog team={teamDetails} teams={availableTeams.data ?? shownTeams} canManage={hub.canManage} onEdit={team => { setTeamDetails(null); setEditTeam(team); }} onClose={() => setTeamDetails(null)} />
    <ConfirmationDialog open={Boolean(confirm)} title="Nonaktifkan tim ini?" onCancel={() => setConfirm(null)} onConfirm={() => { const team = confirm; if (!team) return; void run(() => api(`/api/leader/teams/${team.id}`, { method: "DELETE" })).then(result => { if (result !== null) setConfirm(null); }); }} confirmLabel="Nonaktifkan tim" cancelLabel="Kembali"><p>Tim “{confirm?.name}” akan ditandai nonaktif. {confirm?.membershipCount ?? 0} keanggotaan tetap tercatat; anggota tidak dipindahkan atau dilepas otomatis.</p></ConfirmationDialog>
  </div>;
}

function TeamCard({ team, canManage, onManage, onEdit, onDeactivate, onActivate }: { team: Team; canManage: boolean; onManage: () => void; onEdit: () => void; onDeactivate: () => void; onActivate: () => void }) {
  return <article className="leader-hub-team-card"><div className="leader-hub-team-card-head"><div><Pill tone={toneFor(team.status)}>{statusText(team.status)}</Pill><h3>{team.name}</h3></div><span className="leader-hub-team-count">{typeof team.membershipCount === "number" ? team.membershipCount : "-"}<small>{team.countKind === "recorded" ? "keanggotaan tercatat" : "anggota aktif"}</small></span></div><p>{team.description || "Belum ada deskripsi tim."}</p><div className="leader-hub-team-leaders"><strong>Ketua tim</strong><span>{team.leaders?.length ? team.leaders.map(leader => leader.fullName).join(", ") : "Belum ditetapkan"}</span></div><div className="leader-hub-team-card-foot"><span>Dibuat {dateLabel(team.created_at)}{team.updated_at ? ` · Diperbarui ${dateLabel(team.updated_at)}` : ""}</span><div><Button onClick={onManage}>Lihat detail</Button>{canManage && <Button onClick={onEdit}>Edit</Button>}{canManage && team.status === "active" && <Button onClick={onDeactivate}>Nonaktifkan</Button>}{canManage && team.status === "inactive" && <Button onClick={onActivate}>Aktifkan kembali</Button>}</div></div></article>;
}

function MemberDirectoryEmpty({ state }: { state: ReturnType<typeof deriveTeamDirectoryEmptyState> }) {
  const copy = {
    NO_SEARCH_RESULTS: { title: "Tidak ada anggota yang cocok dengan pencarian Anda.", description: "Periksa ejaan atau coba kata kunci lain." },
    NO_ELIGIBLE_MEMBERS: { title: "Belum ada anggota yang memenuhi kriteria untuk ditambahkan.", description: "Semua anggota aktif yang memenuhi cakupan saat ini sudah memiliki penempatan." },
    NO_ASSIGNED_TEAMS: { title: "Belum ada tim yang ditugaskan.", description: "Direktori anggota mengikuti tim dalam cakupan akses Anda. Hubungi administrator untuk mendapatkan penugasan tim." },
    NO_ACTIVE_MEMBERS: { title: "Belum ada anggota aktif yang tersedia.", description: "Anggota aktif yang diizinkan dalam cakupan ini akan muncul di sini." },
    NO_MEMBERS_MATCH: { title: "Tidak ada anggota yang cocok dengan filter saat ini.", description: "Ubah filter untuk melihat anggota lain." },
  }[state];
  return <div className="leader-hub-empty-inline" role="status"><strong>{copy.title}</strong><p>{copy.description}</p></div>;
}

type TeamMember = { membership_id: string; member_id: string; full_name: string; position: string; department: string; status: string; joined_at: string };
type TeamHistory = { membership: { id: string; member_id: string; action_type: string; old_values: Record<string, unknown> | null; new_values: Record<string, unknown> | null; changed_by: string | null; member_name?: string; actor_name?: string; previous_team_name?: string | null; new_team_name?: string | null; created_at: string }[]; activity: { id: string; actor_id: string | null; actor_name: string; action: string; resource_type: string; resource_id: string | null; old_values: Record<string, unknown> | null; new_values: Record<string, unknown> | null; created_at: string }[] };

function TeamManagementDialog({ team, teams, canManage, membershipOnly = false, onEdit, onClose }: { team: Team | null; teams: Team[]; canManage: boolean; membershipOnly?: boolean; onEdit?: (team: Team) => void; onClose: () => void }) {
  const hub = useHub(); const path = team ? `/api/leader/teams/${team.id}/members?page=1&pageSize=100` : null;
  const roster = useApiData<TeamMember[]>(path, hub.refreshKey);
  const directory = useApiData<Member[]>(team && canManage ? "/api/leader/members?page=1&pageSize=100" : null, hub.refreshKey);
  const history = useApiData<TeamHistory>(team ? `/api/leader/teams/${team.id}/history?page=1&pageSize=10` : null, hub.refreshKey);
  const [memberId, setMemberId] = useState(""); const [position, setPosition] = useState(""); const [targetTeam, setTargetTeam] = useState(""); const [transferMember, setTransferMember] = useState<TeamMember | null>(null); const [removing, setRemoving] = useState<TeamMember | null>(null);
  const { pending, run } = useHubAction();
  const rows = roster.data ?? [];
  const activeMembers = directory.data?.filter(member => member.isActive && !member.teams.some(existing => existing.teamId === team?.id)) ?? [];
  const leaderOptions = directory.data?.filter(member => member.isActive && member.leaderEligible && member.teams.some(existing => existing.teamId === team?.id)) ?? [];
  return <Dialog open={Boolean(team)} title={team ? `Detail tim · ${team.name}` : "Detail tim"} onClose={onClose}><div className="leader-hub-detail"><div className="leader-hub-team-dialog-summary"><Pill tone={toneFor(team?.status ?? "inactive")}>{statusText(team?.status ?? "inactive")}</Pill><span>{team?.description || "Belum ada deskripsi tim."}</span><small>Dibuat {dateLabel(team?.created_at)}{team?.updated_at ? ` · Diperbarui ${dateLabel(team.updated_at)}` : ""}</small>{!membershipOnly && canManage && team && onEdit && <Button onClick={() => onEdit(team)}>Edit tim</Button>}</div>{!membershipOnly && <Section title="Kepemimpinan tim" eyebrow="Ketua tim"><div className="leader-hub-leader-management">{team?.leaders?.length ? team.leaders.map(leader => <div key={leader.id}><strong>{leader.fullName}</strong><Button disabled={membershipOnly || !canManage || pending || team.status !== "active"} onClick={() => { if (team) void run(() => api(`/api/leader/teams/${team.id}/leaders`, { method: "DELETE", body: JSON.stringify({ memberId: leader.id }) })); }}>Lepas ketua</Button></div>) : <p className="leader-hub-muted-copy">Belum ada ketua tim yang ditetapkan.</p>}{!membershipOnly && canManage && team?.status === "active" && <Select aria-label="Pilih ketua tim" value="" onChange={event => { if (team && event.target.value) void run(() => api(`/api/leader/teams/${team.id}/leaders`, { method: "POST", body: JSON.stringify({ memberId: event.target.value }) })); }}><option value="">Tetapkan ketua dari anggota tim…</option>{leaderOptions.filter(member => !team?.leaders?.some(leader => leader.id === member.id)).map(member => <option key={member.id} value={member.id}>{member.fullName}{member.jobTitle || member.role ? ` · ${member.jobTitle ?? member.role}` : ""}</option>)}</Select>}</div></Section>}{canManage && team?.status === "active" && <form className="leader-hub-add-member" onSubmit={event => { event.preventDefault(); if (!team || !memberId) return; void run(() => api(`/api/leader/teams/${team.id}/members`, { method: "POST", body: JSON.stringify({ memberId, position }) })).then(result => { if (result !== null) { setMemberId(""); setPosition(""); } }); }}><label>Tambahkan anggota<Select value={memberId} onChange={event => setMemberId(event.target.value)} required><option value="">Pilih anggota aktif</option>{activeMembers.map(member => <option key={member.id} value={member.id}>{member.fullName}{member.jobTitle || member.role ? ` · ${member.jobTitle ?? member.role}` : ""}</option>)}</Select></label><label>Posisi<Input value={position} maxLength={120} onChange={event => setPosition(event.target.value)} placeholder="Opsional" /></label><Button variant="primary" type="submit" loading={pending}>Tambahkan</Button></form>}<Section title="Anggota tim" eyebrow={`${rows.length} anggota`}><State loading={roster.loading} error={roster.error} empty={!rows.length} onRetry={() => void roster.reload()}>{rows.length ? <div className="leader-hub-roster">{rows.map(member => <article key={member.membership_id}><div><strong>{member.full_name}</strong><span>{member.position || "Posisi belum diatur"}{member.department ? ` · ${member.department}` : ""}</span></div><Pill tone={toneFor(member.status)}>{statusText(member.status)}</Pill>{canManage && team?.status === "active" && <><Select aria-label={`Pindahkan ${member.full_name} ke tim`} value={targetTeam} onChange={event => setTargetTeam(event.target.value)}><option value="">Pindahkan ke…</option>{teams.filter(other => other.status === "active" && other.id !== team.id).map(other => <option key={other.id} value={other.id}>{other.name}</option>)}</Select><Button disabled={!targetTeam} onClick={() => setTransferMember(member)}>Pindahkan</Button><Button onClick={() => setRemoving(member)}>Lepaskan</Button></>}</article>)}</div> : null}</State>{!roster.loading && !roster.error && !rows.length && <div className="leader-hub-empty-inline"><strong>Belum ada anggota di tim ini</strong><p>Tambahkan anggota aktif agar struktur tim mulai terisi.</p></div>}</Section><Section title="Riwayat keanggotaan" eyebrow="Aktivitas tim"><State loading={history.loading} error={history.error} empty={!history.data?.membership.length} onRetry={() => void history.reload()}>{history.data?.membership.length ? <div className="leader-hub-history-list">{history.data.membership.map(item => <div key={item.id}><strong>{humanize(item.action_type)} · {item.member_name ?? "Anggota agensi"} · {item.previous_team_name ? `dari ${item.previous_team_name}` : ""}{item.new_team_name ? ` ke ${item.new_team_name}` : ""} · oleh {item.actor_name ?? "Sistem"}</strong><time>{dateLabel(item.created_at, true)}</time></div>)}</div> : null}</State>{!history.loading && !history.error && !history.data?.membership.length && <p className="leader-hub-muted-copy">Belum ada perubahan keanggotaan yang tercatat.</p>}</Section><Section title="Aktivitas tim" eyebrow="Audit operasional"><State loading={history.loading} error={history.error} empty={!history.data?.activity.length} onRetry={() => void history.reload()}>{history.data?.activity.length ? <div className="leader-hub-history-list">{history.data.activity.map(item => <div key={item.id}><strong>{humanize(item.action)} · {item.resource_type.replaceAll("_", " ")} · oleh {item.actor_name}</strong><time>{dateLabel(item.created_at, true)}</time></div>)}</div> : null}</State>{!history.loading && !history.error && !history.data?.activity.length && <p className="leader-hub-muted-copy">Belum ada aktivitas tim yang tercatat.</p>}</Section></div><ConfirmationDialog open={Boolean(removing)} title="Lepaskan Anggota dari Tim?" onCancel={() => setRemoving(null)} onConfirm={() => { if (!team || !removing) return; void run(() => api(`/api/leader/teams/${team.id}/members`, { method: "DELETE", body: JSON.stringify({ membershipId: removing.membership_id }) })).then(result => { if (result !== null) setRemoving(null); }); }} confirmLabel="Lepaskan dari Tim" cancelLabel="Batal"><p>{removing?.full_name} akan dilepas dari tim ini, tetapi tetap menjadi anggota BABE AGENCY.</p></ConfirmationDialog><ConfirmationDialog open={Boolean(transferMember)} title="Konfirmasi pemindahan anggota" onCancel={() => setTransferMember(null)} onConfirm={() => { if (!team || !transferMember || !targetTeam) return; void run(() => api(`/api/leader/teams/${team.id}/transfer`, { method: "POST", body: JSON.stringify({ membershipId: transferMember.membership_id, targetTeamId: targetTeam }) })).then(result => { if (result !== null) { setTargetTeam(""); setTransferMember(null); } }); }} confirmLabel="Pindahkan anggota" cancelLabel="Batal"><p>{transferMember?.full_name} akan dipindahkan dari {team?.name} ke {teams.find(item => item.id === targetTeam)?.name ?? "tim tujuan"}. Riwayat keanggotaan akan disimpan.</p></ConfirmationDialog></Dialog>;
}

function MemberAssignmentDialog({ member, teams, onClose }: { member: Member | null; teams: Team[]; onClose: () => void }) {
  const { pending, run } = useHubAction();
  const [teamId, setTeamId] = useState("");
  useEffect(() => { setTeamId(teams.find(team => team.status === "active")?.id ?? ""); }, [member?.id, teams]);
  return <Dialog open={Boolean(member)} title="Tambahkan Anggota ke Tim" onClose={onClose}><form className="leader-hub-form" onSubmit={event => { event.preventDefault(); if (!member || !teamId) return; void run(() => api(`/api/leader/teams/${teamId}/members`, { method: "POST", body: JSON.stringify({ memberId: member.id }) })).then(result => { if (result !== null) { onClose(); } }); }}><p className="leader-hub-muted-copy"><strong>{member?.fullName}</strong> tetap menjadi anggota BABE AGENCY. Aksi ini hanya membuat keanggotaan tim.</p><label>Tim tujuan<Select value={teamId} onChange={event => setTeamId(event.target.value)} required><option value="">Pilih tim aktif</option>{teams.filter(team => team.status === "active").map(team => <option value={team.id} key={team.id}>{team.name}</option>)}</Select></label><div className="leader-hub-dialog-actions"><Button onClick={onClose}>Batal</Button><Button variant="primary" type="submit" loading={pending} disabled={!teamId}>Tambahkan anggota</Button></div></form></Dialog>;
}
function TeamForm({ open, team, onClose, onSave, pending, stickyActions = false }: { open: boolean; team: Team | null; onClose: () => void; onSave: (payload: { name: string; description: string; leaderId?: string | null; initialMemberIds?: string[] }) => void; pending: boolean; stickyActions?: boolean }) {
  const hub = useHub();
  const submitLock = useRef(false);
  const [name, setName] = useState(team?.name ?? ""); const [description, setDescription] = useState(team?.description ?? ""); const [leaderId, setLeaderId] = useState(team?.leaders?.[0]?.id ?? ""); const [memberIds, setMemberIds] = useState<string[]>([]); const [memberSearch, setMemberSearch] = useState(""); const [error, setError] = useState("");
  useEffect(() => { setName(team?.name ?? ""); setDescription(team?.description ?? ""); setLeaderId(team?.leaders?.[0]?.id ?? ""); setMemberIds([]); setMemberSearch(""); setError(""); submitLock.current = false; }, [team, open]);
  const directory = useApiData<Member[]>(open && !team && hub.overviewCapabilities.canCreateTeam && hub.overviewCapabilities.canListAgencyMemberDirectory ? "/api/leader/members?page=1&pageSize=100" : null, hub.refreshKey);
  const members = directory.data?.filter(member => member.isActive) ?? [];
  const filtered = members.filter(member => `${member.fullName} ${member.jobTitle ?? ""}`.toLocaleLowerCase("id-ID").includes(memberSearch.toLocaleLowerCase("id-ID")));
  const toggleMember = (id: string) => {
    if (memberIds.includes(id)) {
      setMemberIds(current => current.filter(value => value !== id));
      if (leaderId === id) setLeaderId("");
    } else setMemberIds(current => current.includes(id) ? current : [...current, id]);
  };
  return <Dialog open={open} title={team ? "Edit Tim" : "Buat Tim Baru"} onClose={() => { if (!pending && !submitLock.current) onClose(); }}><form className={`leader-hub-form${stickyActions ? " leader-team-form" : ""}`} onSubmit={event => {
    event.preventDefault();
    if (pending || submitLock.current) return;
    if (!name.trim()) { setError("Nama tim wajib diisi."); return; }
    setError("");
    submitLock.current = true;
    void Promise.resolve(onSave({ name: name.trim(), description: description.trim(), ...(team ? {} : { leaderId: leaderId || null, initialMemberIds: memberIds }) })).finally(() => { submitLock.current = false; });
  }}><p className="leader-hub-muted-copy">{team ? "Perbarui informasi tim tanpa mengubah data anggotanya." : "Tambahkan struktur tim untuk mengorganisasi aktivitas BABE AGENCY."}</p><label>Nama tim<Input disabled={pending} required maxLength={100} autoFocus value={name} onChange={event => setName(event.target.value)} placeholder="Contoh: Creative Team" aria-invalid={Boolean(error)} aria-describedby={error ? "team-name-error" : undefined} /></label>{error && <span id="team-name-error" className="leader-hub-field-error">{error}</span>}<label>Deskripsi<Textarea disabled={pending} maxLength={2000} rows={4} value={description} onChange={event => setDescription(event.target.value)} placeholder="Jelaskan fokus, tanggung jawab, dan ruang lingkup tim." /><small>{description.length}/2000 karakter · Opsional</small></label>{!team && hub.overviewCapabilities.canCreateTeam && hub.overviewCapabilities.canListAgencyMemberDirectory && <><label>Ketua tim (opsional)<Select disabled={pending} value={leaderId} onChange={event => { const id = event.target.value; setLeaderId(id); if (id) setMemberIds(current => current.includes(id) ? current : [...current, id]); }}><option value="">Belum ditetapkan</option>{members.filter(member => member.leaderEligible).map(member => <option key={member.id} value={member.id}>{member.fullName}{member.jobTitle || member.role ? ` · ${member.jobTitle ?? member.role}` : ""}</option>)}</Select></label><label>Cari anggota awal<Input disabled={pending} value={memberSearch} onChange={event => setMemberSearch(event.target.value)} placeholder="Nama atau posisi" /></label><div className="leader-hub-member-picker" aria-label="Anggota awal"><div className="leader-hub-picked-count">{memberIds.length} anggota dipilih</div>{directory.loading ? <span>Memuat anggota aktif…</span> : directory.error ? <div role="alert"><p>{directory.error}</p><Button disabled={pending} onClick={() => void directory.reload()}>Muat ulang anggota</Button></div> : filtered.length ? filtered.map(member => <label key={member.id} className="leader-hub-member-option"><input disabled={pending} type="checkbox" checked={memberIds.includes(member.id)} onChange={() => toggleMember(member.id)} /><span><strong>{member.fullName}</strong><small>{member.jobTitle || member.role || "Posisi belum diatur"}</small></span></label>) : <p role="status">{memberSearch ? "Tidak ada anggota yang cocok dengan pencarian Anda." : "Belum ada anggota aktif yang memenuhi kriteria untuk ditambahkan."}</p>}</div></>}<div className="leader-hub-dialog-actions"><Button disabled={pending} onClick={onClose}>Batal</Button><Button variant="primary" type="submit" loading={pending}>{team ? "Simpan perubahan" : "Buat Tim"}</Button></div></form></Dialog>;
}
export function LeaderPerformanceExperience({ initialTeamId = "all" }: { initialTeamId?: string } = {}) {
  const hub = useHub();
  const defaultPeriod = useMemo(() => {
    const now = new Date();
    const end = localDateInput(now);
    const start = new Date(now);
    start.setDate(now.getDate() - 29);
    return { from: localDateInput(start), to: end };
  }, []);

  const [range, setRange] = useState("last_30_days");
  const [from, setFrom] = useState(defaultPeriod.from);
  const [to, setTo] = useState(defaultPeriod.to);
  const [memberId, setMemberId] = useState("all");
  const [teamId, setTeamId] = useState(initialTeamId);
  const [status, setStatus] = useState("all");
  const [evaluationStatus, setEvaluationStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("name_asc");
  const [page, setPage] = useState(1);
  const [evaluationPage, setEvaluationPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [selectedMember, setSelectedMember] = useState<Record<string, unknown> | null>(null);

  const members = useApiData<Member[]>(`/api/leader/members?page=1&pageSize=100`, hub.refreshKey);
  const teams = useApiData<Team[]>("/api/leader/teams?page=1&pageSize=100", hub.refreshKey);

  const rawTeams = useMemo(() => (teams.data ?? []).map(t => ({ id: t.id, name: t.name, status: t.status })), [teams.data]);
  const scopeResolution = useMemo(() => {
    return resolveLeaderPerformanceScope({
      scope: hub.scope,
      teams: rawTeams,
      teamsLoaded: !teams.loading,
      requestedTeamId: teamId,
    });
  }, [hub.scope, rawTeams, teams.loading, teamId]);

  useEffect(() => {
    if (hub.scope === "team" && !teams.loading && scopeResolution.effectiveTeamId && teamId !== scopeResolution.effectiveTeamId) {
      setTeamId(scopeResolution.effectiveTeamId);
    }
  }, [hub.scope, teams.loading, scopeResolution.effectiveTeamId, teamId]);

  const effectiveQueryTeamId = hub.scope === "team"
    ? (scopeResolution.effectiveTeamId || null)
    : (teamId !== "all" ? teamId : null);

  const shouldFetchPerformance = !(hub.scope === "team" && !teams.loading && scopeResolution.noAssignedTeams);

  const performanceQuery = useMemo(() => {
    const q = new URLSearchParams({ from, to, page: String(page), pageSize: "25", sort });
    if (search.trim()) q.set("search", search.trim());
    if (memberId !== "all") q.set("memberId", memberId);
    if (effectiveQueryTeamId) q.set("teamId", effectiveQueryTeamId);
    if (status !== "all") q.set("status", status);
    return q.toString();
  }, [from, to, page, sort, search, memberId, effectiveQueryTeamId, status]);

  const performance = useApiData<unknown>(shouldFetchPerformance ? `/api/leader/performance?${performanceQuery}` : null, hub.refreshKey);

  const evaluationQuery = useMemo(() => {
    const q = new URLSearchParams({ page: String(evaluationPage), pageSize: "25", from, to });
    if (memberId !== "all") q.set("memberId", memberId);
    if (effectiveQueryTeamId) q.set("teamId", effectiveQueryTeamId);
    if (evaluationStatus !== "all") q.set("status", evaluationStatus);
    if (search.trim()) q.set("search", search.trim());
    return q.toString();
  }, [evaluationPage, from, to, memberId, effectiveQueryTeamId, evaluationStatus, search]);

  const evaluations = useApiData<Evaluation[]>(`/api/leader/evaluations?${evaluationQuery}`, hub.refreshKey);

  const result = extractPerformance(performance.data);
  const summary = (result.summary ?? {}) as Record<string, unknown>;
  const memberNames = new Map((members.data ?? []).map(member => [member.id, member.fullName]));
  const teamNames = new Map((teams.data ?? []).map(team => [team.id, team.name]));
  const selectedTeam = teamId !== "all" ? (teams.data ?? []).find(t => t.id === teamId) : null;
  const shownEvaluations = evaluations.data ?? [];

  useEffect(() => { setEvaluationPage(1); }, [from, to, memberId, teamId, evaluationStatus, search]);

  const setPreset = (preset: string) => {
    setRange(preset);
    const now = new Date(); const start = new Date(now);
    if (preset === "today") { setFrom(localDateInput(now)); setTo(localDateInput(now)); }
    else if (preset === "week") { const day = (now.getDay() + 6) % 7; start.setDate(now.getDate() - day); setFrom(localDateInput(start)); setTo(localDateInput(now)); }
    else if (preset === "month") { start.setDate(1); setFrom(localDateInput(start)); setTo(localDateInput(now)); }
    else if (preset === "last_month") { start.setDate(1); start.setMonth(start.getMonth() - 1); const end = new Date(now.getFullYear(), now.getMonth(), 0); setFrom(localDateInput(start)); setTo(localDateInput(end)); }
    else if (preset === "last_30_days") { setFrom(defaultPeriod.from); setTo(defaultPeriod.to); }
    setPage(1);
  };

  const resetFilters = () => {
    setRange("last_30_days");
    setFrom(defaultPeriod.from);
    setTo(defaultPeriod.to);
    setMemberId("all");
    setTeamId(hub.scope === "team" ? (scopeResolution.allowedTeamIds[0] ?? "") : "all");
    setStatus("all");
    setEvaluationStatus("all");
    setSearch("");
    setSort("name_asc");
    setPage(1);
    setEvaluationPage(1);
  };

  const assignedTasksCount = numberFrom(summary, ["assignedTasks"]);
  const completedTasksCount = numberFrom(summary, ["completedTasks"]);
  const rateValue = calculateCompletionRate(assignedTasksCount, completedTasksCount);
  const rateFormatted = formatCompletionRate(rateValue);

  if (hub.scope === "team" && !teams.loading && scopeResolution.noAssignedTeams) {
    return (
      <div className="leader-hub-stack">
        <header className="leader-performance-header">
          <div>
            <div className="leader-hub-eyebrow">
              LEADER HUB · CAKUPAN TIM
            </div>
            <h2>Performa Tim</h2>
            <p>
              Pantau penyelesaian pekerjaan, aktivitas anggota,
              dan perkembangan kinerja tim BABE AGENCY.
            </p>
          </div>
        </header>

        <section
          className="leader-performance-empty"
          aria-labelledby="leader-empty-title"
          role="status"
        >
          <div className="leader-performance-empty-content">
            <div className="leader-performance-empty-visual" aria-hidden="true">
              <div className="leader-empty-orbit leader-empty-orbit-one" />
              <div className="leader-empty-orbit leader-empty-orbit-two" />

              <div className="leader-empty-team-card">
                <div className="leader-empty-avatar leader-empty-avatar-one" />
                <div className="leader-empty-avatar leader-empty-avatar-two" />
                <div className="leader-empty-avatar leader-empty-avatar-three" />
                <div className="leader-empty-plus">+</div>
              </div>

              <span className="leader-empty-decoration leader-empty-dot-one" />
              <span className="leader-empty-decoration leader-empty-dot-two" />
              <span className="leader-empty-decoration leader-empty-dot-three" />
            </div>

            <span className="leader-performance-empty-label">
              TEAM ASSIGNMENT
            </span>

            <h3 id="leader-empty-title">
              Saatnya menemukan tim Anda.
            </h3>

            <p>
              Anda belum ditugaskan sebagai leader pada tim aktif BABE AGENCY.
              Setelah administrator menetapkan tim, data performa dan aktivitas
              anggota akan tersedia di halaman ini.
            </p>

            <div className="leader-performance-empty-actions">
              <Button variant="primary" onClick={() => hub.refresh()}>
                Muat ulang tim
              </Button>
            </div>

            <div className="leader-performance-empty-note">
              <span aria-hidden="true">i</span>
              <span>
                Belum mendapatkan penugasan? Hubungi administrator BABE AGENCY.
              </span>
            </div>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="leader-hub-stack">
      <header className="leader-performance-header">
        <div>
          <div className="leader-hub-eyebrow">
            LEADER HUB · {hub.scope === "agency" ? "CAKUPAN AGENCY" : "CAKUPAN TIM"}
            {selectedTeam && <><span> · </span><span>{selectedTeam.name}</span></>}
          </div>
          <h2>Performa Tim</h2>
          <p>Pantau penyelesaian pekerjaan, aktivitas anggota, dan perkembangan kinerja tim BABE AGENCY.</p>
        </div>
        <div className="leader-performance-header-meta">
          <span className="leader-performance-scope-badge">
            {hub.scope === "agency" ? (teamId === "all" ? "Seluruh Agensi" : (selectedTeam?.name ?? "Tim Terpilih")) : (selectedTeam?.name ?? "Tim Ditugaskan")}
          </span>
          <time className="leader-performance-period-tag">{dateLabel(from)} – {dateLabel(to)}</time>
        </div>
      </header>

      <section className="leader-hub-panel">
        <header className="leader-hub-panel-heading">
          <div>
            <p className="leader-hub-eyebrow">Pekerjaan BABE AGENCY</p>
            <h2>Produktivitas</h2>
          </div>
        </header>
        <div className="leader-hub-toolbar leader-hub-performance-filters">
          <label>
            Periode
            <Select aria-label="Rentang tanggal" value={range} onChange={event => setPreset(event.target.value)}>
              <option value="last_30_days">30 hari terakhir</option>
              <option value="today">Hari ini</option>
              <option value="week">Minggu ini</option>
              <option value="month">Bulan ini</option>
              <option value="last_month">Bulan lalu</option>
              <option value="custom">Rentang khusus</option>
            </Select>
          </label>
          <label>
            Dari
            <Input type="date" value={from} max={to} onChange={event => { setRange("custom"); setFrom(event.target.value); setPage(1); }} />
          </label>
          <label>
            Sampai
            <Input type="date" value={to} min={from} onChange={event => { setRange("custom"); setTo(event.target.value); setPage(1); }} />
          </label>
          <label>
            Tim
            <Select aria-label="Filter tim" value={teamId} onChange={event => { setTeamId(event.target.value); setPage(1); }}>
              {hub.scope === "agency" && <option value="all">Semua tim</option>}
              {(teams.data ?? []).map(team => <option key={team.id} value={team.id}>{team.name}</option>)}
            </Select>
          </label>
          <label>
            Anggota
            <Select aria-label="Filter anggota" value={memberId} onChange={event => { setMemberId(event.target.value); setPage(1); }}>
              <option value="all">Semua anggota</option>
              {(members.data ?? []).filter(member => member.isActive).map(member => <option key={member.id} value={member.id}>{member.fullName}</option>)}
            </Select>
          </label>
          <label>
            Status task
            <Select aria-label="Filter status task" value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}>
              <option value="all">Semua status</option>
              {["todo", "in_progress", "review", "revision", "done", "cancelled"].map(value => <option key={value} value={value}>{statusText(value)}</option>)}
            </Select>
          </label>
          <Button onClick={resetFilters}>Reset filter</Button>
        </div>
        <div className="leader-hub-performance-context">
          Rentang tanggal memakai zona waktu agensi. Ditugaskan = task non-batal yang dibuat pada periode; selesai = task yang diselesaikan pada periode; sedang dikerjakan = status saat ini <strong>in progress</strong>. Task dihitung menurut PIC utama, bukan kolaborator.
        </div>
        {!performance.loading && !performance.error && !result.hasActivity && result.available && !result.scopedNoTeam && (
          <div className="leader-hub-performance-empty-note" role="status">
            <strong>Belum ada aktivitas tugas pada periode ini.</strong>
            <span>Anggota aktif tetap ditampilkan; nilai penyelesaian kosong jika tidak ada tugas yang memenuhi dasar perhitungan.</span>
          </div>
        )}
        {!performance.loading && !performance.error && !result.available && (
          <div className="leader-hub-performance-empty-note" role="status">
            <strong>Sumber task belum tersedia.</strong>
            <span>Ringkasan belum dapat dihitung karena workspace task belum dikonfigurasi.</span>
          </div>
        )}
        <div className="leader-hub-metrics leader-hub-metrics-compact">
          <Metric
            label="Tugas ditugaskan"
            value={performance.error ? null : assignedTasksCount}
            detail="Non-batal, dibuat pada periode"
            type="assigned"
            loading={performance.loading}
            error={performance.error ? "Data belum tersedia" : undefined}
            onRetry={() => void performance.reload()}
          />
          <Metric
            label="Tugas selesai"
            value={performance.error ? null : completedTasksCount}
            detail="Diselesaikan pada periode"
            type="completed"
            loading={performance.loading}
            error={performance.error ? "Data belum tersedia" : undefined}
            onRetry={() => void performance.reload()}
          />
          <Metric
            label="Sedang dikerjakan"
            value={performance.error ? null : numberFrom(summary, ["inProgressTasks"])}
            detail="Status saat ini: in progress"
            type="progress"
            loading={performance.loading}
            error={performance.error ? "Data belum tersedia" : undefined}
            onRetry={() => void performance.reload()}
          />
          <Metric
            label="Tingkat penyelesaian"
            value={performance.error ? null : rateFormatted}
            detail={typeof assignedTasksCount === "number" && assignedTasksCount > 0 ? "Rasio selesai vs ditugaskan" : "Belum ada tugas ditugaskan"}
            type="rate"
            loading={performance.loading}
            error={performance.error ? "Data belum tersedia" : undefined}
            onRetry={() => void performance.reload()}
          />
        </div>

        <Section title="Tren penyelesaian" eyebrow="Task selesai per hari pada rentang terpilih">
          {performance.loading ? (
            <div className="leader-hub-skeleton-list" aria-label="Memuat tren penyelesaian" aria-busy="true"><span /><span /><span /></div>
          ) : performance.error ? (
            <PerformanceInlineError error={performance.error} onRetry={() => void performance.reload()} />
          ) : result.completions.length ? (
            <div className="leader-hub-performance-trend" role="img" aria-label="Grafik jumlah task selesai per hari">
              <div className="leader-hub-performance-bars">
                {result.completions.map(point => {
                  const maxCompletions = Math.max(1, ...result.completions.map(item => item.completedTasks));
                  const barPct = Math.max(4, Math.round((point.completedTasks / maxCompletions) * 100));
                  return (
                    <div key={point.date} className="leader-hub-performance-bar-row" title={`${dateLabel(point.date)}: ${formatCount(point.completedTasks)} task selesai`}>
                      <time>{dateLabel(point.date)}</time>
                      <span>
                        <i style={{ width: `${barPct}%` }} />
                      </span>
                      <strong>{formatCount(point.completedTasks)}</strong>
                    </div>
                  );
                })}
              </div>
              <p>Jumlah task unik dengan status selesai dan waktu penyelesaian dalam rentang terpilih.</p>
            </div>
          ) : (
            <div className="leader-hub-empty-compact">
              <strong>Belum ada aktivitas penyelesaian</strong>
              <p>Aktivitas tugas yang selesai pada periode ini akan ditampilkan di sini.</p>
            </div>
          )}
        </Section>

        <Section title="Aktivitas Operasional" eyebrow="Ringkasan pekerjaan dan produktivitas anggota BABE AGENCY">
          <div className="leader-hub-toolbar">
            <label className="leader-hub-search">
              <span className="visually-hidden">Cari anggota</span>
              <Input value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} placeholder="Cari anggota" />
            </label>
            <label>
              Urutkan
              <Select value={sort} onChange={event => { setSort(event.target.value); setPage(1); }}>
                <option value="name_asc">Nama A–Z</option>
                <option value="name_desc">Nama Z–A</option>
                <option value="assigned_desc">Tugas ditugaskan</option>
                <option value="completed_desc">Tugas selesai</option>
              </Select>
            </label>
          </div>
          {performance.loading ? (
            <div className="leader-hub-skeleton-list" aria-label="Memuat aktivitas operasional" aria-busy="true"><span /><span /><span /></div>
          ) : performance.error ? (
            <PerformanceInlineError error={performance.error} onRetry={() => void performance.reload()} />
          ) : result.rows.length ? (
            <div className="leader-hub-table-wrap" tabIndex={0} aria-label="Tabel aktivitas operasional anggota">
              <table className="leader-hub-table">
                <thead>
                  <tr>
                    <th>Anggota</th>
                    <th>Tim</th>
                    <th>Tugas ditugaskan</th>
                    <th>Tugas selesai</th>
                    <th>Sedang dikerjakan</th>
                    <th>Tingkat penyelesaian</th>
                    <th>Aktivitas terakhir</th>
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((raw, index) => {
                    const row = raw as Record<string, unknown>;
                    const teamsForMember = Array.isArray(row.teams) ? row.teams as string[] : [];
                    return (
                      <tr key={`${String(row.member_id || row.full_name)}-${index}`}>
                        <td>
                          <button type="button" className="leader-hub-title-button" onClick={() => setSelectedMember(row)}>
                            <strong>{String(row.full_name ?? "Anggota")}</strong>
                            <small>Lihat ringkasan anggota</small>
                          </button>
                        </td>
                        <td>{teamsForMember.length ? teamsForMember.join(", ") : <span className="leader-hub-no-team">Belum tergabung</span>}</td>
                        <td>{formatCount(row.assigned_tasks)}</td>
                        <td>{formatCount(row.completed_tasks)}</td>
                        <td>{formatCount(row.in_progress_tasks)}</td>
                        <td>{typeof row.completion_rate === "number" ? `${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 }).format(row.completion_rate)}%` : "-"}</td>
                        <td>{dateLabel(typeof row.last_activity_at === "string" ? row.last_activity_at : null, true)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="leader-hub-empty-inline">
              <strong>{result.scopedNoTeam ? "Belum ada tim yang ditugaskan" : search ? "Anggota tidak ditemukan" : "Belum ada aktivitas operasional"}</strong>
              <p>{result.scopedNoTeam ? "Anda belum ditugaskan sebagai ketua tim untuk memantau performa anggota." : search ? "Ubah kata kunci atau filter yang digunakan." : "Aktivitas anggota pada cakupan tim dan periode ini akan muncul setelah terdapat data pekerjaan."}</p>
            </div>
          )}
          <div className="leader-hub-pagination">
            <span>{performance.pagination?.total ?? result.rows.length} anggota · halaman {page}</span>
            <div>
              <Button disabled={page <= 1} onClick={() => setPage(value => value - 1)}>Sebelumnya</Button>
              <Button disabled={typeof performance.pagination?.total === "number" ? page * 25 >= performance.pagination.total : result.rows.length < 25} onClick={() => setPage(value => value + 1)}>Berikutnya</Button>
            </div>
          </div>
        </Section>
      </section>

      <Section
        title="Evaluasi Anggota"
        eyebrow="Catatan penilaian terpisah dari metrik operasional"
        action={hub.canManage ? <Button variant="primary" onClick={() => setFormOpen(true)}>+ Buat evaluasi</Button> : undefined}
      >
        <div className="leader-hub-toolbar">
          <label>
            Status evaluasi
            <Select value={evaluationStatus} onChange={event => { setEvaluationStatus(event.target.value); setEvaluationPage(1); }}>
              <option value="all">Semua status</option>
              <option value="draft">Draft</option>
              <option value="finalized">Final</option>
            </Select>
          </label>
          <span className="leader-hub-muted-copy">Filter anggota, tim, pencarian, dan periode mengikuti toolbar di atas.</span>
        </div>
        <div className="leader-hub-evaluation-list">
          <State loading={evaluations.loading} error={evaluations.error} empty={!shownEvaluations.length} onRetry={() => void evaluations.reload()}>
            {shownEvaluations.map(item => (
              <article key={item.id}>
                <div>
                  <Pill tone={toneFor(item.status)}>{statusText(item.status)}</Pill>
                  <time>{dateLabel(item.period_start)} – {dateLabel(item.period_end)}</time>
                  <strong>{memberNames.get(item.member_id) ?? "Anggota agensi"}</strong>
                  <span>{teamNames.get(item.team_id) ?? "Tim tercatat"}</span>
                </div>
                <h3>{item.observations || "Evaluasi anggota"}</h3>
                <div className="leader-hub-evaluation-copy">
                  {item.strengths && <p><strong>Kekuatan</strong>{item.strengths}</p>}
                  {item.improvement_areas && <p><strong>Area pengembangan</strong>{item.improvement_areas}</p>}
                  {item.recommendations && <p><strong>Rekomendasi</strong>{item.recommendations}</p>}
                </div>
              </article>
            ))}
          </State>
        </div>
        {!evaluations.loading && !evaluations.error && !shownEvaluations.length && (
          <div className="leader-hub-empty-inline">
            <strong>{evaluations.pagination?.total ? "Tidak ada evaluasi pada filter ini" : "Belum ada evaluasi tercatat"}</strong>
            <p>{evaluations.pagination?.total ? "Ubah filter atau kembali ke halaman sebelumnya." : "Catatan evaluasi manual akan ditampilkan di sini setelah tersedia."}</p>
          </div>
        )}
        <div className="leader-hub-pagination">
          <span>{evaluations.pagination?.total ?? 0} evaluasi · halaman {evaluationPage}</span>
          <div>
            <Button disabled={evaluationPage <= 1} onClick={() => setEvaluationPage(value => value - 1)}>Sebelumnya</Button>
            <Button disabled={shownEvaluations.length < 25} onClick={() => setEvaluationPage(value => value + 1)}>Berikutnya</Button>
          </div>
        </div>
      </Section>

      {hub.canManage && (
        <EvaluationForm
          open={formOpen}
          onClose={() => setFormOpen(false)}
          members={(members.data ?? []).filter(member => member.isActive)}
          onSave={async payload => {
            const saved = await runApi("/api/leader/evaluations", payload);
            if (saved) {
              hub.toast("Evaluasi berhasil disimpan.");
              hub.refresh();
              setFormOpen(false);
            } else hub.toast("Evaluasi belum berhasil disimpan.", "error");
            return saved;
          }}
        />
      )}
      <MemberPerformanceDetail member={selectedMember} evaluations={evaluations.data ?? []} memberNames={memberNames} teamNames={teamNames} onClose={() => setSelectedMember(null)} />
    </div>
  );
}

function PerformanceInlineError({ error, onRetry }: { error: string; onRetry?: () => void }) {
  const [retrying, setRetrying] = useState(false);
  const handleRetry = async () => {
    if (retrying || !onRetry) return;
    setRetrying(true);
    try {
      await onRetry();
    } finally {
      setRetrying(false);
    }
  };
  return <div className="leader-hub-performance-error" role="alert">
    <div>
      <strong>Permintaan data belum berhasil</strong>
      <p>{error}</p>
    </div>
    {onRetry && <Button onClick={handleRetry} disabled={retrying} loading={retrying}>{retrying ? "Memuat ulang..." : "Coba lagi"}</Button>}
  </div>;
}

function extractPerformance(value: unknown) {
  if (typeof value !== "object" || value === null) return { available: false, hasActivity: false, message: "", rows: [] as unknown[] , summary: null as unknown, completions: [] as { date: string; completedTasks: number }[], scopedNoTeam: false };
  const source = value as Record<string, unknown>; const data = source.data && typeof source.data === "object" ? source.data as Record<string, unknown> : source;
  const rowsValue = data.byMember ?? data.members ?? data.rows ?? data.data;
  const rows = Array.isArray(rowsValue) ? rowsValue as Record<string, unknown>[] : [];
  const summary = typeof data.summary === "object" && data.summary !== null ? data.summary as Record<string, unknown> : {};
  const completions = Array.isArray(data.completionsByDate) ? data.completionsByDate.filter((row): row is { date: string; completedTasks: number } => typeof row === "object" && row !== null && typeof (row as Record<string, unknown>).date === "string" && typeof (row as Record<string, unknown>).completedTasks === "number") : [];
  const scopedNoTeam = data.scopedNoTeam === true;
  return { available: data.available !== false && data.configured !== false, hasActivity: data.hasActivity === true, message: typeof data.message === "string" ? data.message : "", rows, summary, completions, scopedNoTeam };
}
function numberFrom(value: Record<string, unknown>, keys: string[]) { for (const key of keys) if (typeof value[key] === "number") return value[key] as number; return undefined; }
function formatCount(value: unknown) { return typeof value === "number" ? new Intl.NumberFormat("id-ID").format(value) : "-"; }
function localDateInput(date: Date) { const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000); return local.toISOString().slice(0, 10); }
function humanize(value: string) { return value.replace(/([A-Z])/g, " $1").replace(/[_-]+/g, " ").replace(/^./, char => char.toLocaleUpperCase("id-ID")); }

async function runApi(path: string, body: unknown) {
  try { await api(path, { method: "POST", body: JSON.stringify(body) }); return true; } catch { return false; }
}

function EvaluationForm({ open, onClose, members, onSave }: { open: boolean; onClose: () => void; members: Member[]; onSave: (payload: unknown) => Promise<boolean> }) {
  const [memberId, setMemberId] = useState(""); const [teamId, setTeamId] = useState(""); const [periodStart, setPeriodStart] = useState(""); const [periodEnd, setPeriodEnd] = useState(""); const [observations, setObservations] = useState(""); const [strengths, setStrengths] = useState(""); const [improvements, setImprovements] = useState(""); const [recommendations, setRecommendations] = useState(""); const [status, setStatus] = useState("draft"); const [pending, setPending] = useState(false); const [error, setError] = useState("");
  const submitLock = useRef(false);
  const selected = members.find(member => member.id === memberId); const teams = selected?.teams ?? [];
  return <Dialog open={open} title="Tambah Evaluasi" onClose={onClose}><form noValidate className="leader-hub-form leader-hub-evaluation-form" onSubmit={event => {
    event.preventDefault();
    if (pending || submitLock.current) return;
    if (periodStart && periodEnd && periodEnd < periodStart) { setError("Periode selesai tidak boleh lebih awal dari periode mulai."); return; }
    if (!memberId || !teamId || !periodStart || !periodEnd) { setError("Lengkapi anggota, tim, dan periode yang valid."); return; }
    setError("");
    setPending(true);
    submitLock.current = true;
    void Promise.resolve(onSave({ memberId, teamId, periodStart, periodEnd, ratings: {}, observations, strengths, improvementAreas: improvements, recommendations, status })).finally(() => {
      setPending(false);
      submitLock.current = false;
    });
  }}><p className="leader-hub-muted-copy">Dokumentasikan perkembangan dan evaluasi kinerja anggota. Tidak ada skor buatan; catat bukti dan tindak lanjut secara kualitatif.</p><label>Anggota<Select required value={memberId} onChange={event => { const nextId = event.target.value; setMemberId(nextId); const mem = members.find(m => m.id === nextId); const memTeams = (mem?.teams ?? []).filter(t => t.status === "active" && t.teamStatus !== "inactive"); setTeamId(memTeams.length === 1 ? memTeams[0].teamId : ""); }}><option value="">Pilih anggota aktif</option>{members.map(member => <option key={member.id} value={member.id}>{member.fullName}{member.jobTitle ? ` · ${member.jobTitle}` : ""}</option>)}</Select></label><label>Tim<Select required value={teamId} onChange={event => setTeamId(event.target.value)}><option value="">Pilih tim aktif</option>{teams.filter(team => team.status === "active" && team.teamStatus !== "inactive").map(team => <option key={team.teamId} value={team.teamId}>{team.teamName}</option>)}</Select></label><div className="leader-hub-form-row"><label>Periode mulai<Input required type="date" value={periodStart} onChange={event => setPeriodStart(event.target.value)} /></label><label>Periode selesai<Input required type="date" min={periodStart || undefined} value={periodEnd} onChange={event => setPeriodEnd(event.target.value)} /></label></div><label>Observasi<Textarea maxLength={12000} rows={3} value={observations} onChange={event => setObservations(event.target.value)} /><small>{observations.length}/12000 karakter</small></label><label>Kekuatan<Textarea maxLength={5000} rows={2} value={strengths} onChange={event => setStrengths(event.target.value)} /><small>{strengths.length}/5000 karakter</small></label><label>Area pengembangan<Textarea maxLength={5000} rows={2} value={improvements} onChange={event => setImprovements(event.target.value)} /><small>{improvements.length}/5000 karakter</small></label><label>Rekomendasi tindak lanjut<Textarea maxLength={5000} rows={2} value={recommendations} onChange={event => setRecommendations(event.target.value)} /><small>{recommendations.length}/5000 karakter</small></label><label>Status<Select value={status} onChange={event => setStatus(event.target.value)}><option value="draft">Draft</option><option value="finalized">Final</option></Select></label>{error && <p className="leader-hub-field-error" role="alert">{error}</p>}<div className="leader-hub-dialog-actions"><Button onClick={onClose} disabled={pending}>Batal</Button><Button variant="primary" type="submit" loading={pending}>Simpan Evaluasi</Button></div></form></Dialog>;
}

function MemberPerformanceDetail({ member, evaluations, memberNames, teamNames, onClose }: { member: Record<string, unknown> | null; evaluations: Evaluation[]; memberNames: Map<string, string>; teamNames: Map<string, string>; onClose: () => void }) {
  if (!member) return null;
  const tasks = Array.isArray(member.recent_tasks) ? member.recent_tasks as Record<string, unknown>[] : [];
  const memberId = typeof member.member_id === "string" ? member.member_id : "";
  const history = evaluations.filter(item => item.member_id === memberId);
  const teams = Array.isArray(member.teams) ? member.teams as string[] : [];
  return <Dialog open title={`Performa · ${String(member.full_name ?? "Anggota")}`} onClose={onClose}><div className="leader-hub-detail"><p className="leader-hub-muted-copy">Periode terpilih: ringkasan tugas menurut PIC utama dan catatan evaluasi yang tersedia.</p><dl><div><dt>Tim</dt><dd>{teams.length ? teams.join(", ") : "Belum tergabung"}</dd></div><div><dt>Tugas ditugaskan</dt><dd>{formatCount(member.assigned_tasks)}</dd></div><div><dt>Tugas selesai</dt><dd>{formatCount(member.completed_tasks)}</dd></div><div><dt>Sedang dikerjakan</dt><dd>{formatCount(member.in_progress_tasks)}</dd></div><div><dt>Tingkat penyelesaian</dt><dd>{typeof member.completion_rate === "number" ? `${member.completion_rate}%` : "Belum ada data yang cukup"}</dd></div><div><dt>Aktivitas terakhir</dt><dd>{dateLabel(typeof member.last_activity_at === "string" ? member.last_activity_at : null, true)}</dd></div></dl><h4>Pekerjaan terbaru</h4>{tasks.length ? <div className="leader-hub-history-list">{tasks.map((task, index) => <div key={`${String(task.title)}-${index}`}><strong>{String(task.title ?? "Task")}</strong><span>{statusText(String(task.status ?? ""))} · Tenggat {dateLabel(typeof task.due_date === "string" ? task.due_date : null)} · Diperbarui {dateLabel(typeof task.updated_at === "string" ? task.updated_at : null, true)}</span></div>)}</div> : <p>Belum ada task yang cocok dengan filter dan periode ini.</p>}<h4>Riwayat evaluasi</h4>{history.length ? history.map(item => <article className="leader-hub-detail-evaluation" key={item.id}><strong>{teamNames.get(item.team_id) ?? "Tim tercatat"} · {dateLabel(item.period_start)} – {dateLabel(item.period_end)}</strong><span>Penilai: {memberNames.get(item.evaluator_id) ?? "Evaluator agensi"}</span><p>{item.observations || "Tidak ada observasi tertulis."}</p><div className="leader-hub-evaluation-copy">{item.strengths && <p><strong>Kekuatan</strong>{item.strengths}</p>}{item.improvement_areas && <p><strong>Area pengembangan</strong>{item.improvement_areas}</p>}{item.recommendations && <p><strong>Rekomendasi</strong>{item.recommendations}</p>}</div></article>) : <p>Belum ada evaluasi anggota dalam daftar yang dimuat.</p>}</div></Dialog>;
}

export function LeaderAnnouncementsExperience({ history = false }: { history?: boolean }) {
  const hub = useHub();
  const [filter, setFilter] = useState("all"); const [category, setCategory] = useState("all"); const [priority, setPriority] = useState("all"); const [authorId, setAuthorId] = useState("all");
  const [query, setQuery] = useState(""); const [from, setFrom] = useState(""); const [to, setTo] = useState(""); const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1); const [compose, setCompose] = useState(false); const [editing, setEditing] = useState<Announcement | null>(null);
  const [selected, setSelected] = useState<Announcement | null>(null); const [confirmation, setConfirmation] = useState<{ item: Announcement; action: "publish" | "archive" | "cancel" | "delete" } | null>(null);
  const [checkingAudienceId, setCheckingAudienceId] = useState<string | null>(null);
  const params = useMemo(() => {
    const searchParams = new URLSearchParams({ page: String(page), pageSize: "25", sort: history ? "newest" : sort });
    if (filter !== "all") searchParams.set("status", filter);
    if (!history) {
      if (category !== "all") searchParams.set("category", category);
      if (priority !== "all") searchParams.set("priority", priority);
      if (authorId !== "all") searchParams.set("authorId", authorId);
      if (query.trim()) searchParams.set("search", query.trim());
      if (from) searchParams.set("from", from);
      if (to) searchParams.set("to", to);
    }
    return `?${searchParams}`;
  }, [authorId, category, filter, from, history, page, priority, query, sort, to]);
  const list = useApiData<Announcement[]>("/api/leader/announcements", hub.refreshKey, params);
  const summary = list.summary ?? {};
  const shown = list.data ?? [];
  const selectedId = selected?.id ?? null;
  const delivery = useApiData<unknown>(selected && (history || selected.publication_status === "published" || selected.publication_status === "expired") ? `/api/leader/announcements/${selected.id}/delivery?page=1&pageSize=50` : null, hub.refreshKey);
  const announcementImage = useApiData<{ signedUrl: string }>(selected?.image_path ? `/api/leader/announcements/media?path=${encodeURIComponent(selected.image_path)}` : null, hub.refreshKey);

  const saveAnnouncement = async (payload: Record<string, unknown>, intent: "draft" | "publish" | "schedule", scheduledAt: string | undefined, currentId: string | null) => {
    let announcementId = currentId;
    try {
      if (announcementId) {
        await api(`/api/leader/announcements/${announcementId}`, { method: "PATCH", body: JSON.stringify({ action: "edit", ...payload }) });
      } else {
        const created = await api<{ data: { id: string } }>("/api/leader/announcements", { method: "POST", body: JSON.stringify(payload) });
        announcementId = created.data.id;
      }
    } catch (error) {
      hub.toast(error instanceof Error ? error.message : "Pengumuman belum berhasil disimpan.", "error");
      return { id: announcementId, complete: false };
    }
    if (intent !== "draft" && announcementId) {
      try {
        if (intent === "schedule" && scheduledAt) await api(`/api/leader/announcements/${announcementId}`, { method: "PATCH", body: JSON.stringify({ action: "schedule", scheduledAt }) });
        if (intent === "publish") await api(`/api/leader/announcements/${announcementId}`, { method: "PATCH", body: JSON.stringify({ action: "publish" }) });
      } catch (error) {
        hub.toast(`Draft tersimpan, tetapi ${intent === "schedule" ? "belum berhasil dijadwalkan" : "belum berhasil diterbitkan"}. ${error instanceof Error ? error.message : "Coba lagi."}`, "error");
        hub.refresh();
        return { id: announcementId, complete: false };
      }
    }
    hub.toast(intent === "draft" ? "Draft pengumuman berhasil disimpan." : intent === "schedule" ? "Pengumuman berhasil dijadwalkan." : "Pengumuman berhasil diterbitkan.");
    hub.refresh();
    return { id: announcementId, complete: true };
  };

  const updateAnnouncement = async (item: Announcement, action: "publish" | "archive" | "cancel" | "delete") => {
    try {
      if (action === "delete") await api(`/api/leader/announcements/${item.id}`, { method: "DELETE" });
      else await api(`/api/leader/announcements/${item.id}`, { method: "PATCH", body: JSON.stringify({ action }) });
      hub.toast(action === "publish" ? "Pengumuman berhasil diterbitkan." : action === "archive" ? "Pengumuman diarsipkan." : action === "cancel" ? "Jadwal pengumuman dibatalkan." : "Draft pengumuman dihapus.");
      hub.refresh(); setConfirmation(null); setSelected(null); return true;
    } catch (error) {
      hub.toast(error instanceof Error ? error.message : "Perubahan belum berhasil.", "error"); return false;
    }
  };

  const openPublishConfirmation = async (item: Announcement) => {
    const target = item.target;
    const audienceParams = new URLSearchParams();
    if (target?.scope === "all") {
      audienceParams.set("scope", "all");
    } else if (target?.scope === "teams" && target.team_ids?.length) {
      audienceParams.set("scope", "teams");
      target.team_ids.forEach(id => audienceParams.append("teamId", id));
    } else if (target?.scope === "members" && target.member_ids?.length) {
      audienceParams.set("scope", "members");
      target.member_ids.forEach(id => audienceParams.append("memberId", id));
    } else {
      hub.toast("Target audiens belum valid. Periksa kembali draft sebelum menerbitkan.", "error");
      return;
    }

    setCheckingAudienceId(item.id);
    try {
      const audience = await api<{ data: { recipientCount: number } }>(`/api/leader/announcements/audience?${audienceParams}`);
      if (!Number.isInteger(audience.data.recipientCount) || audience.data.recipientCount < 1) {
        hub.toast("Pengumuman tidak memiliki penerima aktif selain penulis. Pilih audiens lain sebelum menerbitkan.", "error");
        return;
      }
      setConfirmation({ item, action: "publish" });
    } catch (error) {
      hub.toast(error instanceof Error ? error.message : "Penerima pengumuman belum dapat diverifikasi.", "error");
    } finally {
      setCheckingAudienceId(null);
    }
  };

  return <div className="leader-hub-stack">
    {!history && !list.error && <div className="leader-hub-metrics leader-hub-metrics-compact">
      <Metric label="Total tercatat" value={summary.total} detail="Termasuk arsip dan kedaluwarsa" type="announcements" loading={list.loading} onRetry={() => void list.reload()} />
      <Metric label="Terbit" value={summary.published} detail="Pengumuman yang telah diterbitkan" type="announcements" loading={list.loading} onRetry={() => void list.reload()} />
      <Metric label="Terjadwal" value={summary.scheduled} detail="Jadwal terbit berikutnya" type="announcements" loading={list.loading} onRetry={() => void list.reload()} />
      <Metric label="Draft" value={summary.drafts} detail="Belum terbit" type="announcements" loading={list.loading} onRetry={() => void list.reload()} />
    </div>}
    <Section title={history ? "Jejak publikasi" : "Pusat Komunikasi"} eyebrow={history ? "Riwayat pengumuman" : "Pengumuman BABE AGENCY"} action={!history && hub.canManage ? <Button variant="primary" onClick={() => { setEditing(null); setCompose(true); }}>+ Buat Pengumuman</Button> : undefined}>
      <div className="leader-hub-toolbar leader-hub-announcement-filters">
        <label className="leader-hub-search"><span className="visually-hidden">Cari pengumuman</span><Input value={query} onChange={event => { setQuery(event.target.value); setPage(1); }} placeholder="Cari judul atau isi" /></label>
        <Select aria-label="Filter status pengumuman" value={filter} onChange={event => { setFilter(event.target.value); setPage(1); }}><option value="all">Semua status</option>{(history ? ["published", "archived", "cancelled", "expired"] : ["draft", "scheduled", "published", "archived", "expired"]).map(value => <option key={value} value={value}>{statusText(value)}</option>)}</Select>
        {!history && <>
          <Select aria-label="Filter kategori" value={category} onChange={event => { setCategory(event.target.value); setPage(1); }}><option value="all">Semua kategori</option>{["general", "important", "meeting", "deadline", "project_update", "policy", "emergency"].map(value => <option key={value} value={value}>{categoryLabel(value)}</option>)}</Select>
          <Select aria-label="Filter prioritas" value={priority} onChange={event => { setPriority(event.target.value); setPage(1); }}><option value="all">Semua prioritas</option>{["normal", "high", "urgent"].map(value => <option key={value} value={value}>{priorityLabel(value)}</option>)}</Select>
          <Select aria-label="Filter penulis" value={authorId} onChange={event => { setAuthorId(event.target.value); setPage(1); }}><option value="all">Semua penulis</option>{[...new Map(shown.filter(item => item.author_id).map(item => [item.author_id, item.author_name])).entries()].map(([id, name]) => <option key={id} value={id}>{name ?? "Penulis agensi"}</option>)}</Select>
          <label>Dari<Input aria-label="Tanggal mulai" type="date" value={from} max={to || undefined} onChange={event => { setFrom(event.target.value); setPage(1); }} /></label>
          <label>Sampai<Input aria-label="Tanggal akhir" type="date" value={to} min={from || undefined} onChange={event => { setTo(event.target.value); setPage(1); }} /></label>
          <Select aria-label="Urutkan pengumuman" value={sort} onChange={event => { setSort(event.target.value); setPage(1); }}><option value="newest">Terbaru</option><option value="oldest">Terlama</option><option value="title">Judul A–Z</option><option value="priority">Prioritas</option></Select>
        </>}
        {!history && (query || category !== "all" || priority !== "all" || authorId !== "all" || from || to || filter !== "all") && <Button onClick={() => { setQuery(""); setCategory("all"); setPriority("all"); setAuthorId("all"); setFrom(""); setTo(""); setFilter("all"); setSort("newest"); setPage(1); }}>Reset</Button>}
      </div>
      <State loading={list.loading} error={list.error} empty={!shown.length} onRetry={() => void list.reload()}>{shown.length ? <div className="leader-hub-announcement-table"><div className="leader-hub-table-wrap"><table className="leader-hub-table"><thead><tr><th>Pengumuman</th><th>Kategori</th><th>Penulis</th><th>Audiens</th><th>Prioritas</th><th>Status & waktu</th><th /></tr></thead><tbody>{shown.map(item => <tr key={item.id}><td><button type="button" className="leader-hub-title-button" onClick={() => setSelected(item)}><strong>{item.title}</strong><small>{truncate(item.content, 100)}</small></button></td><td>{categoryLabel(item.category)}</td><td>{item.author_name ?? "Penulis agensi"}</td><td>{audienceLabel(item.target)}</td><td><Pill tone={item.priority === "urgent" ? "danger" : item.priority === "high" ? "warning" : "neutral"}>{priorityLabel(item.priority)}</Pill></td><td><Pill tone={toneFor(item.publication_status)}>{statusText(item.publication_status)}</Pill><small className="leader-hub-announcement-time">{item.publication_status === "scheduled" && item.scheduled_at ? `Terbit ${dateLabel(item.scheduled_at, true)}` : item.publication_status === "published" && item.published_at ? `Terbit ${dateLabel(item.published_at, true)}` : `Dibuat ${dateLabel(item.created_at, true)}`}</small></td><td><Button onClick={() => setSelected(item)}>Detail</Button>{hub.canManage && item.publication_status === "draft" && <Button onClick={() => { setEditing(item); setCompose(true); }}>Edit</Button>}{hub.canManage && item.publication_status === "draft" && <Button variant="primary" onClick={() => void openPublishConfirmation(item)} loading={checkingAudienceId === item.id} disabled={checkingAudienceId !== null}>Terbitkan</Button>}{hub.canManage && item.publication_status === "scheduled" && <Button onClick={() => setConfirmation({ item, action: "cancel" })}>Batalkan jadwal</Button>}{hub.canManage && item.publication_status === "published" && !history && <Button onClick={() => setConfirmation({ item, action: "archive" })}>Arsipkan</Button>}</td></tr>)}</tbody></table></div></div> : null}</State>
      {!list.loading && !list.error && !shown.length && <div className="leader-hub-empty-inline"><strong>{query ? "Pengumuman tidak ditemukan" : history ? "Belum ada riwayat pengumuman" : "Belum ada pengumuman"}</strong><p>{query ? "Coba istilah pencarian atau filter lain." : history ? "Pengumuman yang terbit, kedaluwarsa, atau diarsipkan akan tercatat di sini." : "Informasi yang dibuat untuk BABE AGENCY akan tampil di sini."}</p>{!history && hub.canManage && !query && <Button variant="primary" onClick={() => { setEditing(null); setCompose(true); }}>Buat pengumuman pertama</Button>}</div>}
      {Boolean(list.pagination?.total) && <div className="leader-hub-pagination"><span>{shown.length} ditampilkan · {list.pagination?.total ?? 0} total</span><div><Button disabled={page <= 1} onClick={() => setPage(value => value - 1)}>Sebelumnya</Button><span>Halaman {page}</span><Button disabled={page * 25 >= (list.pagination?.total ?? 0)} onClick={() => setPage(value => value + 1)}>Berikutnya</Button></div></div>}
    </Section>
    {(compose || editing) && <AnnouncementComposer key={editing?.id ?? "new-announcement"} initial={editing} onClose={() => { setCompose(false); setEditing(null); }} onSave={saveAnnouncement} />}
    <AnnouncementDetail item={selected} delivery={delivery.data} loading={delivery.loading} imageUrl={announcementImage.data?.signedUrl ?? null} canManage={hub.canManage} onClose={() => setSelected(null)} onEdit={item => { setSelected(null); setEditing(item); setCompose(true); }} onAction={(item, action) => { if (action === "publish") void openPublishConfirmation(item); else setConfirmation({ item, action }); }} />
    <ConfirmationDialog open={Boolean(confirmation)} title={confirmation?.action === "publish" ? "Terbitkan pengumuman?" : confirmation?.action === "archive" ? "Arsipkan pengumuman?" : confirmation?.action === "delete" ? "Hapus draft pengumuman?" : "Batalkan jadwal?"} onCancel={() => setConfirmation(null)} onConfirm={() => { if (confirmation) void updateAnnouncement(confirmation.item, confirmation.action); }} confirmLabel={confirmation?.action === "publish" ? "Terbitkan" : confirmation?.action === "archive" ? "Arsipkan" : confirmation?.action === "delete" ? "Hapus draft" : "Batalkan jadwal"} cancelLabel="Kembali"><p>{confirmation?.action === "publish" ? `“${confirmation.item.title}” akan diterbitkan kepada ${audienceLabel(confirmation.item.target).toLocaleLowerCase("id-ID")}.` : confirmation?.action === "delete" ? `Draft “${confirmation?.item.title}” akan dihapus permanen.` : `Tindakan ini akan mengubah status “${confirmation?.item.title}”.`}</p></ConfirmationDialog>
  </div>;
}

function audienceLabel(target: Announcement["target"]) { if (!target || target.scope === "all") return "Seluruh agensi"; if (target.scope === "teams") return `${target.team_ids?.length ?? 0} tim`; if (target.scope === "members") return `${target.member_ids?.length ?? 0} anggota`; return "Audiens belum diketahui"; }
function categoryLabel(category: string) { return ({ general: "Umum", important: "Informasi penting", meeting: "Rapat", deadline: "Tenggat", project_update: "Pembaruan proyek", policy: "Kebijakan", emergency: "Darurat" } as Record<string, string>)[category] ?? category; }

function AnnouncementComposer({ initial, onClose, onSave }: { initial: Announcement | null; onClose: () => void; onSave: (payload: Record<string, unknown>, intent: "draft" | "publish" | "schedule", scheduledAt?: string, currentId?: string | null) => Promise<{ id: string | null; complete: boolean }> }) {
  const hub = useHub();
  const [title, setTitle] = useState(initial?.title ?? ""); const [content, setContent] = useState(initial?.content ?? ""); const [category, setCategory] = useState(initial?.category ?? "general"); const [priority, setPriority] = useState(initial?.priority ?? "normal");
  const [scope, setScope] = useState<"all" | "teams" | "members">((initial?.target?.scope as "all" | "teams" | "members") ?? (hub.scope === "agency" ? "all" : "teams"));
  const [teamIds, setTeamIds] = useState<string[]>(initial?.target?.team_ids ?? []); const [memberIds, setMemberIds] = useState<string[]>(initial?.target?.member_ids ?? []);
  const [imagePath, setImagePath] = useState(initial?.image_path ?? ""); const [imageUrl, setImageUrl] = useState<string | null>(null); const [pendingImage, setPendingImage] = useState<File | null>(null); const [pendingImagePreview, setPendingImagePreview] = useState<string | null>(null); const pendingImagePreviewRef = useRef<string | null>(null); const [imageLoading, setImageLoading] = useState(false); const [uploadedPaths, setUploadedPaths] = useState<string[]>([]);
  const [destinationUrl, setDestinationUrl] = useState(initial?.destination_url ?? ""); const [ctaLabel, setCtaLabel] = useState(initial?.cta_label ?? "");
  const [teamSearch, setTeamSearch] = useState(""); const [memberSearch, setMemberSearch] = useState(""); const [schedule, setSchedule] = useState(""); const [confirmIntent, setConfirmIntent] = useState<"publish" | "schedule" | null>(null);
  const submissionInProgress = useRef(false);
  const [pending, setPending] = useState(false); const [savedId, setSavedId] = useState<string | null>(initial?.id ?? null); const [error, setError] = useState(""); const [previewOpen, setPreviewOpen] = useState(true);
  const teams = useApiData<Team[]>("/api/leader/teams?page=1&pageSize=100&status=active", hub.refreshKey);
  const members = useApiData<Member[]>("/api/leader/members?page=1&pageSize=100&status=active", hub.refreshKey);
  const initialImage = useApiData<{ signedUrl: string }>(initial?.image_path ? `/api/leader/announcements/media?path=${encodeURIComponent(initial.image_path)}` : null, hub.refreshKey);
  useEffect(() => { if (initialImage.data?.signedUrl) setImageUrl(initialImage.data.signedUrl); }, [initialImage.data?.signedUrl]);
  useEffect(() => () => { if (pendingImagePreviewRef.current) URL.revokeObjectURL(pendingImagePreviewRef.current); }, []);
  const teamQuery = teamSearch.trim().toLocaleLowerCase("id-ID");
  const memberQuery = memberSearch.trim().toLocaleLowerCase("id-ID");
  const shownTeams = (teams.data ?? []).filter(item => !teamQuery || `${item.name} ${item.description}`.toLocaleLowerCase("id-ID").includes(teamQuery));
  const shownMembers = (members.data ?? []).filter(item => item.isActive && (!memberQuery || `${item.fullName} ${item.jobTitle ?? ""} ${item.teams.map(team => team.teamName).join(" ")}`.toLocaleLowerCase("id-ID").includes(memberQuery)));
  const audienceParams = new URLSearchParams({ scope });
  if (scope === "teams") teamIds.forEach(id => audienceParams.append("teamId", id));
  if (scope === "members") memberIds.forEach(id => audienceParams.append("memberId", id));
  const targetComplete = scope === "all" || (scope === "teams" ? teamIds.length > 0 : memberIds.length > 0);
  const audience = useApiData<{ recipientCount: number }>(targetComplete ? `/api/leader/announcements/audience?${audienceParams}` : null, hub.refreshKey);
  const recipientCount = audience.data?.recipientCount ?? 0;
  const canDistribute = targetComplete && !audience.loading && !audience.error && recipientCount > 0;
  const recipientStatus = !targetComplete ? "Pilih audiens untuk menghitung penerima." : audience.loading ? "Menghitung penerima…" : audience.error ? "Penerima belum dapat diverifikasi." : `${recipientCount} penerima aktif`;
  const target = scope === "all" ? { scope: "all" as const } : scope === "teams" ? { scope: "teams" as const, team_ids: teamIds } : { scope: "members" as const, member_ids: memberIds };
  const payload = { title: title.trim(), content, category, priority, target, expiresAt: null, imagePath: imagePath || null, destinationUrl: destinationUrl.trim() || null, ctaLabel: destinationUrl.trim() ? ctaLabel.trim() : null };
  const minSchedule = jakartaDateInput(new Date(Date.now() + 60_000));
  const scheduleIso = schedule ? jakartaDateTimeToIso(schedule) : undefined;
  const validSchedule = Boolean(scheduleIso && Date.parse(scheduleIso) > Date.now());
  const validDestination = !destinationUrl.trim() || safeAnnouncementDestination(destinationUrl.trim()) !== null;
  const toggle = (values: string[], setter: (items: string[]) => void, id: string) => setter(values.includes(id) ? values.filter(item => item !== id) : [...values, id]);
  const cleanupImages = async (paths: string[]) => {
    await Promise.all(paths.map(path => fetch("/api/leader/announcements/media", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ path }) }).catch(() => undefined)));
  };
  const clearPendingImage = () => {
    if (pendingImagePreviewRef.current) URL.revokeObjectURL(pendingImagePreviewRef.current);
    pendingImagePreviewRef.current = null; setPendingImage(null); setPendingImagePreview(null);
  };
  const closeComposer = async () => { if (submissionInProgress.current) { setError("Simpan sedang berlangsung. Tunggu hingga selesai."); return; } if (imageLoading) { setError("Tunggu hingga unggah gambar selesai."); return; } clearPendingImage(); await cleanupImages(uploadedPaths); onClose(); };
  const selectImage = (file: File) => {
    if (imageLoading) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1 || file.size > 5 * 1024 * 1024) { setError("Gunakan JPG, PNG, atau WEBP dengan ukuran maksimal 5 MB."); return; }
    clearPendingImage();
    const preview = URL.createObjectURL(file);
    pendingImagePreviewRef.current = preview;
    setPendingImage(file); setPendingImagePreview(preview); setError("");
  };
  const uploadSelectedImage = async () => {
    const file = pendingImage;
    if (!file || imageLoading) return;
    setImageLoading(true); setError("");
    try {
      const form = new FormData(); form.set("file", file);
      const response = await fetch("/api/leader/announcements/media", { method: "POST", body: form, cache: "no-store" });
      const result = await response.json().catch(() => null) as { data?: { path: string; signedUrl: string }; error?: string } | null;
      if (!response.ok || !result?.data) throw new Error("Gambar belum berhasil diunggah. Coba lagi.");
      setImagePath(result.data.path); setImageUrl(result.data.signedUrl); setUploadedPaths(paths => [...paths, result.data!.path]); clearPendingImage();
    } catch (uploadError) { setError(uploadError instanceof Error ? uploadError.message : "Gambar belum berhasil diunggah."); }
    finally { setImageLoading(false); }
  };
  const runSave = async (intent: "draft" | "publish" | "schedule") => {
    if (submissionInProgress.current) return;
    if (!title.trim() || !content.trim()) { setError("Judul dan isi pengumuman wajib diisi."); return; }
    if (!validDestination || (destinationUrl.trim() && !ctaLabel.trim())) { setError("Periksa URL HTTPS atau path internal dan isi label tombol tujuan."); return; }
    if (!targetComplete || (intent !== "draft" && (audience.error || audience.loading || (audience.data?.recipientCount ?? 0) < 1))) { setError(intent === "draft" ? "Pilih cakupan audiens sebelum menyimpan draft." : "Pilih audiens yang memiliki anggota aktif dan tunggu jumlah penerima terverifikasi."); return; }
    if (intent === "schedule" && !validSchedule) { setError("Pilih waktu terbit mendatang sesuai WIB."); return; }
    submissionInProgress.current = true;
    setError(""); setPending(true);
    try {
      const result = await onSave(payload, intent, intent === "schedule" ? scheduleIso : undefined, savedId);
      if (result.id) setSavedId(result.id);
      if (result.complete) { setConfirmIntent(null); await cleanupImages([...uploadedPaths.filter(path => path !== imagePath), ...(initial?.image_path && initial.image_path !== imagePath ? [initial.image_path] : [])]); setUploadedPaths([]); onClose(); }
    } finally { submissionInProgress.current = false; setPending(false); }
  };
  const submitIntent = (intent: "publish" | "schedule") => {
    if (!title.trim() || !content.trim()) { setError("Judul dan isi pengumuman wajib diisi."); return; }
    if (!validDestination || (destinationUrl.trim() && !ctaLabel.trim())) { setError("Periksa URL HTTPS atau path internal dan isi label tombol tujuan."); return; }
    if (!targetComplete || audience.loading || audience.error || (audience.data?.recipientCount ?? 0) < 1) { setError("Pastikan audiens memiliki penerima aktif."); return; }
    if (intent === "schedule" && !validSchedule) { setError("Pilih waktu terbit mendatang sesuai WIB."); return; }
    setConfirmIntent(intent);
  };
  const selectedAudience = scope === "teams" ? teamIds.map(id => teams.data?.find(team => team.id === id)?.name ?? "Tim") : scope === "members" ? memberIds.map(id => members.data?.find(member => member.id === id)?.fullName ?? "Anggota") : [];
  return <Dialog open title={initial ? "Edit Draft Pengumuman" : "Buat Pengumuman"} onClose={() => void closeComposer()}><form className="leader-hub-form leader-hub-announcement-form" onSubmit={event => event.preventDefault()}>
    <p className="leader-hub-muted-copy">Buat informasi dan arahan untuk anggota BABE AGENCY. Isi ditampilkan sebagai teks aman; markup HTML tidak dijalankan.</p>
    <div className="leader-hub-compose-grid">
      <div className="leader-hub-compose-fields">
        <label>Judul Pengumuman<Input autoFocus required maxLength={200} value={title} onChange={event => setTitle(event.target.value)} placeholder="Tulis judul pengumuman yang jelas." /><small>{title.length}/200 karakter</small></label>
        <label>Isi Pengumuman<Textarea required maxLength={12000} rows={8} value={content} onChange={event => setContent(event.target.value)} placeholder="Sampaikan informasi dengan ringkas dan jelas." /><small>{content.length}/12000 karakter · Teks biasa</small></label>
        <section className="leader-hub-image-field" aria-labelledby="announcement-image-label">
          <div><strong id="announcement-image-label">Gambar Pengumuman</strong><small>JPG, PNG, atau WEBP · maksimal 5 MB</small></div>
          <label className="leader-hub-image-drop" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); const file = event.dataTransfer.files[0]; if (file) selectImage(file); }}>
            <input type="file" disabled={imageLoading} accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" aria-label="Pilih gambar pengumuman" onChange={event => { const file = event.target.files?.[0]; if (file) selectImage(file); event.currentTarget.value = ""; }} />
            {(pendingImagePreview || imageUrl) ? <><img src={pendingImagePreview ?? imageUrl ?? undefined} alt="Pratinjau gambar pengumuman" />{imageLoading ? <span className="leader-hub-image-caption">Mengunggah gambar…</span> : pendingImage ? <span className="leader-hub-image-caption">Pratinjau sebelum unggah · klik untuk mengganti</span> : <span className="leader-hub-image-caption">Klik atau jatuhkan gambar untuk mengganti</span>}</> : <><span className="leader-hub-image-symbol" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="8.5" cy="9" r="1.5" /><path d="m21 15-5-5L5 20" /></svg></span><strong>Pilih gambar pengumuman</strong><span>Klik atau tarik file ke area ini untuk melihat pratinjau</span></>}
          </label>
          {pendingImage && <div className="leader-hub-image-actions"><Button type="button" onClick={clearPendingImage} disabled={imageLoading}>Batal pilih</Button><Button type="button" variant="primary" onClick={() => void uploadSelectedImage()} loading={imageLoading} disabled={imageLoading}>Unggah gambar</Button></div>}
          {imagePath && !pendingImage && <Button type="button" onClick={() => { setImagePath(""); setImageUrl(null); }} disabled={imageLoading}>Hapus gambar</Button>}
          {initialImage.error && !imageUrl && <small role="status">Pratinjau gambar lama tidak tersedia; gambar tetap tersimpan pada draft.</small>}
        </section>
        <div className="leader-hub-form-row"><label>Kategori<Select value={category} onChange={event => setCategory(event.target.value)}>{["general", "important", "meeting", "deadline", "project_update", "policy", "emergency"].map(value => <option key={value} value={value}>{categoryLabel(value)}</option>)}</Select></label><label>Prioritas<Select value={priority} onChange={event => setPriority(event.target.value)}>{["normal", "high", "urgent"].map(value => <option key={value} value={value}>{priorityLabel(value)}</option>)}</Select></label></div>
        <fieldset className="leader-hub-audience-selector"><legend>Audiens</legend>
          {hub.scope === "agency" && <label className="leader-hub-audience-choice"><input type="radio" name="announcement-audience" checked={scope === "all"} onChange={() => { setScope("all"); setTeamIds([]); setMemberIds([]); }} /><span><strong>Seluruh BABE AGENCY</strong><small>Semua anggota aktif kecuali penulis.</small></span></label>}
          <label className="leader-hub-audience-choice"><input type="radio" name="announcement-audience" checked={scope === "teams"} onChange={() => { setScope("teams"); setTeamIds([]); setMemberIds([]); }} /><span><strong>Tim tertentu</strong><small>Penerima aktif dihitung unik meskipun tergabung di lebih dari satu tim.</small></span></label>
          <label className="leader-hub-audience-choice"><input type="radio" name="announcement-audience" checked={scope === "members"} onChange={() => { setScope("members"); setTeamIds([]); setMemberIds([]); }} /><span><strong>Anggota tertentu</strong><small>Hanya anggota aktif yang berada dalam cakupan akses Anda.</small></span></label>
          {scope === "teams" && <><label>Cari tim<Input value={teamSearch} onChange={event => setTeamSearch(event.target.value)} placeholder="Nama tim" /></label><div className="leader-hub-audience-picker" aria-label="Pilih tim aktif">{teams.loading ? <span>Memuat tim…</span> : teams.error ? <span role="alert">{teams.error}</span> : shownTeams.map(team => <label key={team.id} className="leader-hub-audience-item"><input type="checkbox" checked={teamIds.includes(team.id)} onChange={() => toggle(teamIds, setTeamIds, team.id)} /><span>{team.name}</span></label>)}</div></>}
          {scope === "members" && <><label>Cari anggota<Input value={memberSearch} onChange={event => setMemberSearch(event.target.value)} placeholder="Nama, posisi, atau tim" /></label><div className="leader-hub-audience-picker" aria-label="Pilih anggota aktif">{members.loading ? <span>Memuat anggota…</span> : members.error ? <span role="alert">{members.error}</span> : shownMembers.map(member => <label key={member.id} className="leader-hub-audience-item"><input type="checkbox" checked={memberIds.includes(member.id)} onChange={() => toggle(memberIds, setMemberIds, member.id)} /><span><strong>{member.fullName}</strong><small>{member.jobTitle ?? "Posisi belum diatur"}{member.teams.length ? ` · ${member.teams.map(team => team.teamName).join(", ")}` : ""}</small></span></label>)}</div></>}
          {selectedAudience.length > 0 && <div className="leader-hub-audience-chips">{selectedAudience.map((name, index) => <button key={`${name}-${index}`} type="button" onClick={() => scope === "teams" ? toggle(teamIds, setTeamIds, teamIds[index]) : toggle(memberIds, setMemberIds, memberIds[index])}>{name} <span aria-hidden="true">×</span></button>)}<Button onClick={() => scope === "teams" ? setTeamIds([]) : setMemberIds([])}>Hapus pilihan</Button></div>}
          <div className="leader-hub-audience-count" aria-live="polite"><strong>{recipientStatus}</strong>{audience.error && <Button onClick={() => void audience.reload()}>Coba lagi</Button>}</div>
        </fieldset>
        <label>Jadwalkan terbit (opsional)<Input type="datetime-local" min={minSchedule} value={schedule} onChange={event => setSchedule(event.target.value)} /><small>Waktu publikasi mengikuti WIB (Asia/Jakarta).</small></label>
        <fieldset className="leader-hub-link-fields"><legend>Link Tujuan (Opsional)</legend><label>URL Tujuan<Input type="text" inputMode="url" maxLength={1000} value={destinationUrl} onChange={event => { setDestinationUrl(event.target.value); if (!event.target.value) setCtaLabel(""); }} placeholder="/dokumen atau https://contoh.id" /><small>Gunakan path internal atau alamat HTTPS.</small></label>{destinationUrl && <label>Label Tombol<Input maxLength={50} value={ctaLabel} onChange={event => setCtaLabel(event.target.value)} placeholder="Lihat Selengkapnya" required /></label>}</fieldset>
        {error && <p className="leader-hub-field-error" role="alert">{error}</p>}
      </div>
      <aside className={`leader-hub-preview${previewOpen ? " is-open" : ""}`}><button type="button" className="leader-hub-preview-toggle" aria-expanded={previewOpen} onClick={() => setPreviewOpen(value => !value)}>Pratinjau {previewOpen ? "−" : "+"}</button><div className="leader-hub-preview-content"><p className="leader-hub-eyebrow">PRATINJAU</p><div className="leader-hub-detail-meta"><Pill>{categoryLabel(category)}</Pill><Pill tone={priority === "urgent" ? "danger" : priority === "high" ? "warning" : "neutral"}>{priorityLabel(priority)}</Pill></div>{imageUrl && <img className="leader-hub-preview-image" src={imageUrl} alt="" />}<h3>{title || "Judul pengumuman"}</h3><p>{content || "Pratinjau isi pengumuman akan tampil di sini saat Anda mengetik."}</p><small>{scope === "all" ? "Seluruh BABE AGENCY" : scope === "teams" ? `${teamIds.length} tim dipilih` : `${memberIds.length} anggota dipilih`}</small><small>{recipientStatus}</small>{schedule && <small>Terbit {new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(new Date(scheduleIso ?? Date.now()))} WIB</small>}{destinationUrl && <span className="leader-hub-preview-cta">{ctaLabel || "Label tombol"}</span>}</div></aside>
    </div>
    <div className="leader-hub-dialog-actions"><Button onClick={() => void closeComposer()} disabled={pending || imageLoading}>Batal</Button><Button onClick={() => void runSave("draft")} loading={pending} disabled={pending || imageLoading}>Simpan Draft</Button>{schedule ? <Button variant="primary" onClick={() => submitIntent("schedule")} disabled={pending || imageLoading || !canDistribute}>Jadwalkan</Button> : <Button variant="primary" onClick={() => submitIntent("publish")} disabled={pending || imageLoading || !canDistribute}>Terbitkan</Button>}</div>
  </form><ConfirmationDialog open={Boolean(confirmIntent)} pending={pending} title={confirmIntent === "schedule" ? "Konfirmasi jadwal terbit" : "Terbitkan pengumuman ini sekarang?"} onCancel={() => setConfirmIntent(null)} onConfirm={() => { if (confirmIntent) void runSave(confirmIntent); }} confirmLabel={confirmIntent === "schedule" ? "Jadwalkan" : "Terbitkan sekarang"} cancelLabel="Kembali"><p><strong>{title}</strong> akan {confirmIntent === "schedule" ? `dijadwalkan pada ${schedule ? new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(new Date(scheduleIso ?? Date.now())) : "waktu yang dipilih"} WIB` : "diterbitkan sekarang"} kepada {audience.data?.recipientCount ?? 0} penerima. Prioritas: {priorityLabel(priority)}.</p></ConfirmationDialog></Dialog>;
}

function AnnouncementDetail({ item, delivery, loading, canManage, imageUrl, onClose, onEdit, onAction }: { item: Announcement | null; delivery: unknown; loading: boolean; canManage: boolean; imageUrl: string | null; onClose: () => void; onEdit: (item: Announcement) => void; onAction: (item: Announcement, action: "publish" | "archive" | "cancel" | "delete") => void }) {
  if (!item) return null;
  const result = typeof delivery === "object" && delivery !== null ? delivery as Record<string, unknown> : null;
  const deliveries = Array.isArray(result?.data) ? result.data as Record<string, unknown>[] : Array.isArray(delivery) ? delivery as Record<string, unknown>[] : [];
  const counts = result?.counts && typeof result.counts === "object" ? result.counts as Record<string, number> : {};
  return <Dialog open title="Detail Pengumuman" onClose={onClose}><div className="leader-hub-detail"><div className="leader-hub-detail-meta"><Pill tone={toneFor(item.publication_status)}>{statusText(item.publication_status)}</Pill><Pill tone={item.priority === "urgent" ? "danger" : item.priority === "high" ? "warning" : "neutral"}>{priorityLabel(item.priority)}</Pill><Pill>{categoryLabel(item.category)}</Pill><span>{audienceLabel(item.target)}</span></div><h3>{item.title}</h3>{imageUrl && <img className="leader-hub-detail-image" src={imageUrl} alt={item.title} /> }<p className="leader-hub-detail-content">{item.content}</p>{item.destination_url && item.cta_label && <a className="leader-hub-announcement-cta" href={item.destination_url} target={item.destination_url.startsWith("https://") ? "_blank" : undefined} rel={item.destination_url.startsWith("https://") ? "noopener noreferrer" : undefined}>{item.cta_label}</a>}<dl><div><dt>Penulis</dt><dd>{item.author_name ?? "Penulis agensi"}</dd></div><div><dt>Dibuat</dt><dd>{dateLabel(item.created_at, true)}</dd></div><div><dt>Jadwal terbit</dt><dd>{dateLabel(item.scheduled_at, true)}</dd></div><div><dt>Diterbitkan</dt><dd>{dateLabel(item.published_at, true)}</dd></div><div><dt>Kedaluwarsa</dt><dd>{dateLabel(item.expires_at, true)}</dd></div></dl>{canManage && <div className="leader-hub-dialog-actions">{item.publication_status === "draft" && <><Button onClick={() => onEdit(item)}>Edit Draft</Button><Button onClick={() => onAction(item, "delete")}>Hapus Draft</Button><Button variant="primary" onClick={() => onAction(item, "publish")}>Terbitkan</Button></>}{item.publication_status === "scheduled" && <Button onClick={() => onAction(item, "cancel")}>Batalkan Jadwal</Button>}{item.publication_status === "published" && <Button onClick={() => onAction(item, "archive")}>Arsipkan</Button>}</div>}<h4>Ringkasan pengiriman</h4>{Object.keys(counts).length > 0 && <div className="leader-hub-detail-meta">{Object.entries(counts).map(([key, value]) => <Pill key={key} tone={toneFor(key.split(":").at(-1) ?? "pending")}>{`${humanize(key.replace(":", " · "))}: ${value}`}</Pill>)}</div>}{loading ? <div className="leader-hub-skeleton-list"><span /><span /></div> : deliveries.length ? <div className="leader-hub-delivery-list">{deliveries.map((row, index) => <div key={String(row.log_id ?? row.id ?? index)}><span>{String(row.full_name ?? row.recipient_name ?? "Penerima")}</span><Pill tone={toneFor(String(row.delivery_status ?? row.status ?? "pending"))}>{statusText(String(row.delivery_status ?? row.status ?? "pending"))}</Pill></div>)}</div> : <p>{item.publication_status === "published" || item.publication_status === "expired" ? "Data penerima belum tersedia." : "Ringkasan pengiriman muncul setelah pengumuman diterbitkan."}</p>}</div></Dialog>;
}

function jakartaDateInput(date: Date) { return new Date(date.getTime() + 7 * 60 * 60_000).toISOString().slice(0, 16); }
function jakartaDateTimeToIso(value: string) { return new Date(`${value}:00+07:00`).toISOString(); }
