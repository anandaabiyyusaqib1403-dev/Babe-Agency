import Link from "next/link";
import { forbidden } from "next/navigation";
import { WorkspaceShell } from "@/components/workspace-shell";
import { LeaderHubWorkspace } from "@/components/leader-hub-workspace";
import { LeaderHubRetryButton } from "@/components/leader-hub-access-actions";
import { resolveLeaderOverviewCapabilities } from "@/lib/leader-overview-model";
import type { LeaderHubAccess, LeaderHubCapabilities } from "@/lib/leader-hub";

export function LeaderHubPage({ access, activePath, title, description, children }: {
  access: LeaderHubAccess;
  activePath: string;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  if (access.status === "forbidden") forbidden();
  if (access.status === "unauthenticated") return <LeaderHubRecoveryState title="Sesi perlu diverifikasi kembali" message="Masuk kembali untuk memeriksa akses workspace dan Leader Hub." action={<Link className="button button-primary" href="/login">Masuk kembali</Link>} />;
  if (access.status === "member_not_found") return <LeaderHubRecoveryState title="Keanggotaan workspace tidak ditemukan" message="Akun terverifikasi ini belum terhubung ke anggota BABE AGENCY. Hubungi administrator workspace." action={<Link className="button button-secondary" href="/workspace">Periksa akses workspace</Link>} />;
  if (access.status === "member_inactive") return <LeaderHubRecoveryState title="Keanggotaan workspace tidak aktif" message="Akun ini terhubung ke anggota BABE AGENCY yang sedang tidak aktif. Hubungi administrator workspace." action={<Link className="button button-secondary" href="/workspace">Periksa akses workspace</Link>} />;
  if (access.status === "unavailable") {
    if (!access.context) return <main className="leader-hub-recovery-page"><LeaderHubUnavailableState access={access} /></main>;
    return <WorkspaceShell title={title} section={`Leader Hub / ${title}`} description={description ?? "Ruang kerja untuk memantau dan mengelola BABE AGENCY."} memberName={access.context.member.full_name} memberEmail={access.context.user.email}>
      <LeaderHubUnavailableState access={access} />
    </WorkspaceShell>;
  }

  return <WorkspaceShell title={title} section={`Leader Hub / ${title}`} description={description ?? "Ruang kerja untuk memantau dan mengelola BABE AGENCY."} memberName={access.context.member.full_name} memberEmail={access.context.user.email}>
    <LeaderHubWorkspace
      activePath={activePath}
      overviewCapabilities={resolveLeaderOverviewCapabilities(access)}
      capabilities={{ role: access.role, scope: access.scope, canManage: access.canManage }}
    >
      {children}
    </LeaderHubWorkspace>
  </WorkspaceShell>;
}

function LeaderHubUnavailableState({ access }: { access: Extract<LeaderHubAccess, { status: "unavailable" }> }) {
  const title = access.reason === "configuration" ? "Layanan akses belum dikonfigurasi" : access.reason === "schema" ? "Skema Leader Hub belum tersedia" : access.reason === "membership" ? "Keanggotaan workspace belum dapat diverifikasi" : access.reason === "authentication" ? "Layanan autentikasi sedang terganggu" : "Layanan verifikasi Leader Hub sedang terganggu";
  const message = access.reason === "configuration" ? "Konfigurasi Supabase belum tersedia. Hubungi administrator workspace." : access.reason === "schema" ? "Tabel akses Leader Hub belum tersedia di database ini. Pastikan project Supabase yang digunakan benar dan migrasi Staging sudah disiapkan." : access.reason === "membership" ? "Layanan tidak dapat memeriksa keanggotaan workspace. Akses tetap ditutup sampai pemeriksaan berhasil." : access.reason === "authentication" ? "Sesi belum dapat diverifikasi. Coba lagi setelah layanan autentikasi pulih." : "Hak akses Leader Hub belum dapat diverifikasi. Coba kembali setelah layanan pulih.";
  return <LeaderHubRecoveryState title={title} message={message} referenceId={access.referenceId} action={<LeaderHubRetryButton />} />;
}

function LeaderHubRecoveryState({ title, message, referenceId, action }: { title: string; message: string; referenceId?: string; action: React.ReactNode }) {
  return <main className="leader-hub-recovery-page"><section className="leader-hub-recovery-card" role="alert" aria-live="polite"><p className="leader-hub-eyebrow">LEADER HUB · PEMERIKSAAN AKSES</p><h1>{title}</h1><p>{message}</p>{referenceId && <small className="leader-hub-reference">Referensi: {referenceId}</small>}<div className="leader-hub-recovery-actions">{action}</div></section></main>;
}

export function LeaderHubNotice({ title, children, tone = "info" }: { title: string; children: React.ReactNode; tone?: "info" | "warning" | "danger" }) {
  return <section className={`leader-hub-notice is-${tone}`} role={tone === "danger" ? "alert" : "status"}><strong>{title}</strong><p>{children}</p></section>;
}

export function LeaderHubEmpty({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return <section className="leader-hub-empty" role="status"><span className="leader-hub-empty-mark" aria-hidden="true">-</span><strong>{title}</strong><p>{children}</p>{action}</section>;
}

export function LeaderHubUnavailable({ message = "Data belum dapat dimuat. Coba lagi nanti atau hubungi administrator workspace." }: { message?: string }) {
  return <LeaderHubNotice title="Layanan Leader Hub belum tersedia" tone="warning">{message}</LeaderHubNotice>;
}

export function formatLeaderDate(value: string | null | undefined) {
  if (!value) return "Belum tersedia";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Tanggal tidak valid" : new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" }).format(date);
}

export function formatLeaderDateTime(value: string | null | undefined) {
  if (!value) return "Belum tersedia";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Tanggal tidak valid" : new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(date);
}

export type { LeaderHubCapabilities };
