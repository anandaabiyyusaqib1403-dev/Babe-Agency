import { EmptyState } from "@/components/ui";
import { SetupNotice } from "@/components/setup-notice";
import { WorkspaceShell } from "@/components/workspace-shell";
import { getAuthorizedFinancePageContext } from "@/lib/finance";

export default async function IncomingInvoicesPage() {
  const ctx = await getAuthorizedFinancePageContext("finance.read");
  if (!ctx) return <SetupNotice />;
  return <WorkspaceShell title="Invoice Masuk" section="Rencana / Invoice Masuk" memberName={ctx.member.full_name} memberEmail={ctx.member.email}>
    <div className="workspace-page invoice-management-page">
      <header className="workspace-page-intro"><div><p>Invoice keluar menjadi fokus utama modul ini.</p></div></header>
      <section className="workspace-panel"><div className="invoice-management-notice"><strong>Direncanakan · di luar MVP</strong><p>Pencatatan tagihan vendor, verifikasi, dan pembayaran belum tersedia. Modul ini tidak menyimpan data invoice masuk.</p></div><EmptyState title="Invoice masuk belum tersedia">Tidak ada data utang vendor yang dicatat di aplikasi.</EmptyState></section>
    </div>
  </WorkspaceShell>;
}
