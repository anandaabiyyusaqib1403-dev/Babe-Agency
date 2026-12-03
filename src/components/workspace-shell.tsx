"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { SidebarNavigation } from "@/components/sidebar-navigation";
import { AppShellFrame } from "@/components/app-shell-state";
import { FinancePermissionProvider } from "@/components/finance/finance-permission-provider";
import { UserTheme } from "@/components/user-theme";
import { MemberAvatar } from "@/components/member-avatar";
import { useLocale } from "@/components/locale-provider";
import { LocalizedTree } from "@/components/localized-tree";
import { DismissibleDetails } from "@/components/disclosure";

const workspaceTitles: Record<string, string> = {
  "Studio Overview": "Ringkasan studio",

  "Client Portfolio": "Portfolio client",
  "Task detail": "Detail task",
  "Content review": "Review konten",
  "Review & Approval": "Review & approval",
  "Edit task": "Edit task",
  "To-do List": "Daftar task",
  "Weekly Work Planner": "Weekly Work Planner",
  "Studio Settings": "Pengaturan studio",
  "Publishing Schedule": "Jadwal tayang",
  "Performance detail": "Detail performa",
  "Reports & Recap": "Laporan",
  "Performance Insights": "Performa konten",
  "Content detail": "Detail konten",
  "Document Center": "Arsip dokumen",
  "Invoice Generator": "Invoice",
  "Invoice Management": "Invoice",
  "Invoice Keluar": "Invoice Keluar",
  "Invoice Masuk": "Invoice Masuk",
  Vendor: "Vendor",
  "Pengaturan Invoice": "Pengaturan",
  "Create invoice": "Buat invoice",
  "Finance Overview": "Ringkasan keuangan",
  "Cash Flow": "Arus kas",
  Transactions: "Transaksi",
  "Financial Reports": "Laporan keuangan",
  "Accounts & Categories": "Akun & kategori",
  "Finance Access": "Akses keuangan",
  "Asset Library": "Aset",
  "Client detail": "Detail client",
  "Edit client": "Edit data client",
  "Leader Hub": "Leader Hub",
  "Manajemen Tim": "Manajemen Tim",
  "Performa Tim": "Performa Tim",
  "Pengumuman": "Pengumuman",
  "Riwayat Pengumuman": "Riwayat Pengumuman",
  "Riwayat notifikasi": "Riwayat notifikasi",
};

const workspaceSections: Record<string, string> = {
  "Creative Workflow": "Konten & publikasi",
  "Content Planner": "Kalender konten",
  "Review & Approval": "Review & approval",
  "Publishing Schedule": "Jadwal tayang",
  "Growth & Insights": "Performa",
  "Performance Insights": "Performa konten",
  Insights: "Performa",
  Management: "Operasional",
  "To-do List": "Daftar task",
  "Weekly Work Planner": "Weekly Work Planner",
  Settings: "Pengaturan",
  "Studio Settings": "Pengaturan studio",
  Documents: "Dokumen",
  "Document Center": "Arsip dokumen",
  "Invoice Generator": "Invoice",
  "Invoice Management": "Invoice",
  "Pengaturan Invoice": "Pengaturan",
  Workspace: "Workspace",
  Clients: "Client",
  "Client Portfolio": "Portfolio",
  "Studio Overview": "Ringkasan",
  "Studio Finance": "Keuangan",
  "Finance Overview": "Ringkasan keuangan",
  "Cash Flow": "Arus kas",
  Transactions: "Transaksi",
  "Financial Reports": "Laporan keuangan",
  "Accounts & Categories": "Akun & kategori",
  "Finance Access": "Akses keuangan",
  "Studio Resources": "Dokumen & aset",
  "Asset Library": "Aset",
  "Leader Hub": "Leader Hub",
  Notifications: "Notifikasi",
};

export function WorkspaceShell({
  title,
  section,
  eyebrow,
  description,
  children,
  memberName,
  memberEmail,
  actions,
  hidePageHeading = false,
}: {
  title: string;
  section: string;
  eyebrow?: string;
  description?: string;
  children: ReactNode;
  memberName: string;
  memberEmail?: string | null;
  actions?: ReactNode;
  hidePageHeading?: boolean;
}) {
  const { locale, t } = useLocale();
  const pathname = usePathname();
  const pageTitle = t(workspaceTitles[title] ?? title);
  const pageSection = section.split("/").map(part => t(workspaceSections[part.trim()] ?? part.trim())).join(" / ");
  const sectionName = pageSection.split("/")[0]?.trim() || "BABE STUDIO";

  return <AppShellFrame>
    <UserTheme storageKey={`babe-theme:${memberEmail ?? memberName}`} />
    <a className="skip-link" href="#main-content">{t("Lewati ke konten")}</a>
    <FinancePermissionProvider>
      <SidebarNavigation userKey={memberEmail ?? memberName} pageTitle={pageTitle} />
      <main className="main-area">
      <header className="topbar">
        <div className="topbar-context">
          <nav className="breadcrumbs" aria-label="Lokasi halaman">
            <Link href="/dashboard">{t("BABE STUDIO")}</Link>
            <span className="crumb-divider" aria-hidden="true">/</span>
            <span aria-current="page">{pageSection}</span>
          </nav>
          <p className="topbar-workspace-label">{t("Ruang kerja BABE")}</p>
        </div>
        <div className="topbar-tools">
          <form action="/tasks" className="topbar-search" role="search">
            <svg aria-hidden="true" viewBox="0 0 20 20"><circle cx="8.5" cy="8.5" r="5.5" /><path d="m13 13 4 4" /></svg>
            <input type="search" name="q" aria-label={t("Cari task")} placeholder={t("Cari task")} />
          </form>
          <Link className="topbar-icon-link" href="/notifications" aria-label={t("Buka riwayat notifikasi")} title={t("Notifikasi")}>
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round"><path d="M4.5 14.5h11l-1.3-1.8V8.5a4.2 4.2 0 0 0-8.4 0v4.2z" /><path d="M8 16.5h4M10 2.5v1" /></svg>
          </Link>
          <DismissibleDetails className="profile-menu">
            <summary className="profile-link" aria-label={`${t("Buka menu profil")} ${memberName}`}>
              <MemberAvatar name={memberName} className="avatar" />
              <span className="profile-copy"><strong>{memberName}</strong><small>{memberEmail || t("Anggota tim")}</small></span>
              <svg className="profile-chevron" aria-hidden="true" viewBox="0 0 16 16"><path d="m4 6 4 4 4-4" /></svg>
            </summary>
            <div className="profile-menu-panel">
              <div className="profile-menu-identity"><strong>{memberName}</strong><span>{memberEmail || t("Anggota tim")}</span></div>
              <Link href="/settings?section=profile">{t("Profil saya")}</Link>
              <Link href="/settings?section=security">{t("Keamanan akun")}</Link>
              <form action="/auth/signout" method="post"><button type="submit">{t("Keluar")}</button></form>
            </div>
          </DismissibleDetails>
        </div>
      </header>
      <div className="page-content route-enter" id="main-content" tabIndex={-1} key={pathname}>
        {!hidePageHeading && <div className="page-heading">
          <div>
            <p className="page-kicker">{eyebrow ?? sectionName}</p>
            <h1>{pageTitle}</h1>
            {description && <p className="page-description">{description}</p>}
          </div>
          {actions && <div className="page-heading-actions">{actions}</div>}
        </div>}
        <LocalizedTree locale={locale}>{children}</LocalizedTree>
      </div>
      </main>
    </FinancePermissionProvider>
  </AppShellFrame>;
}
