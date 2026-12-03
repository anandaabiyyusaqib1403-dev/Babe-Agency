import Link from "next/link";
import { WorkspaceShell } from "@/components/workspace-shell";
import { SetupNotice } from "@/components/setup-notice";
import { getAuthorizedFinancePageContext } from "@/lib/finance";

export default async function NewVendorEntry() {
  const ctx = await getAuthorizedFinancePageContext("finance.read");
  if (!ctx) return <SetupNotice />;
  return <WorkspaceShell title="Vendor" section="Invoice Management / Vendor / Tambah" memberName={ctx.member.full_name} memberEmail={ctx.member.email}>
    <div className="workspace-page invoice-management-page"><header className="workspace-page-intro"><div><p><Link href="/invoice-management/vendors">Vendor</Link> / Tambah vendor</p><h2>Profil vendor</h2></div></header>
      <section className="workspace-panel"><div className="invoice-management-notice"><strong>Profil belum dapat disimpan.</strong><p>Penyimpanan vendor belum tersedia. Field berikut adalah gambaran data yang perlu disiapkan setelah skema dan kontrol akses ditinjau.</p></div><div className="invoice-management-form-preview"><dl><div><dt>Nama vendor</dt><dd>Nama legal atau nama usaha</dd></div><div><dt>Kontak</dt><dd>Email, nomor telepon, dan alamat</dd></div><div><dt>Informasi pembayaran</dt><dd>Disimpan dengan akses terbatas setelah backend tersedia</dd></div></dl></div><Link className="ui-button" href="/invoice-management/vendors">Kembali ke Vendor</Link></section>
    </div>
  </WorkspaceShell>;
}
