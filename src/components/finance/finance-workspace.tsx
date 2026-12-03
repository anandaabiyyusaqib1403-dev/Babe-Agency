import Link from "next/link";
import { SetupNotice } from "@/components/setup-notice";
import { WorkspaceShell } from "@/components/workspace-shell";
import { FinanceRetryButton } from "@/components/finance/finance-retry-button";
import type { FinancePageContext } from "@/lib/finance";

export function FinanceWorkspace({
  context,
  title,
  section,
  description,
  children,
  hidePageHeading = false,
}: {
  context: FinancePageContext | null;
  title: string;
  section: string;
  description: string;
  children?: React.ReactNode;
  hidePageHeading?: boolean;
}) {
  if (!context) return <SetupNotice />;

  const memberName = context.status === "authorized" || context.status === "forbidden"
    ? context.member.full_name
    : "Anggota BABE";
  const memberEmail = context.status === "authorized" || context.status === "forbidden"
    ? context.member.email
    : null;

  return <WorkspaceShell
    title={title}
    section={section}
    description={description}
    memberName={memberName}
    memberEmail={memberEmail}
    hidePageHeading={hidePageHeading}
  >
    {context.status === "unavailable"
      ? <section className="finance-notice" role="alert"><h2>Modul keuangan belum siap</h2><p>{context.message}</p><Link href={section.includes("Akun") ? "/finance/accounts" : "/finance/overview"}>Coba lagi</Link></section>
      : context.status === "forbidden"
        ? <section className="finance-notice"><h2>Tidak ada akses keuangan aktif</h2><p>Hubungi pemilik workspace untuk meminta kapabilitas akses yang sesuai. Data keuangan tidak dimuat.</p><Link href="/settings/workspace/financial-access">Pengelolaan akses pemilik</Link><br /><Link href="/dashboard">Kembali ke ringkasan studio</Link></section>
        : children}
  </WorkspaceShell>;
}

export function FinanceError({ message, href }: { message: string; href: string }) {
  return <section className="finance-notice" role="alert">
    <h2>Data keuangan tidak dapat dimuat</h2>
    <p>{message}</p>
    <FinanceRetryButton />
    <Link href={href} className="finance-error-link">Buka ulang halaman</Link>
  </section>;
}

export function FinanceEmpty({ children }: { children: React.ReactNode }) {
  return <div className="finance-empty">{children}</div>;
}
