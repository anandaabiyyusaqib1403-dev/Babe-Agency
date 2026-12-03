import { EmptyState } from "@/components/ui";
import { WorkspaceShell } from "@/components/workspace-shell";
import { SetupNotice } from "@/components/setup-notice";
import { getAuthorizedFinancePageContext } from "@/lib/finance";

export default async function VendorsPage() {
  const ctx = await getAuthorizedFinancePageContext("finance.read");
  if (!ctx) return <SetupNotice />;
  return <WorkspaceShell title="Vendor" section="Rencana / Vendor" memberName={ctx.member.full_name} memberEmail={ctx.member.email}>
    <div className="workspace-page invoice-management-page">
      <header className="workspace-page-intro"><div><p>Direktori client tetap menjadi sumber data client untuk invoice keluar.</p></div></header>
      <section className="workspace-panel"><div className="invoice-management-notice"><strong>Direncanakan · di luar MVP</strong><p>Vendor memiliki relasi berbeda dari client dan belum memiliki penyimpanan khusus. Halaman ini tidak membuat atau menampilkan data vendor.</p></div><EmptyState title="Direktori vendor belum tersedia">Pencatatan vendor tidak termasuk alur utama invoice keluar.</EmptyState></section>
    </div>
  </WorkspaceShell>;
}
