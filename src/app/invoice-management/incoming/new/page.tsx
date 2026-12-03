import Link from "next/link";
import { WorkspaceShell } from "@/components/workspace-shell";
import { SetupNotice } from "@/components/setup-notice";
import { getAuthorizedFinancePageContext } from "@/lib/finance";

export default async function NewIncomingInvoiceEntry() {
  const ctx = await getAuthorizedFinancePageContext("finance.read");
  if (!ctx) return <SetupNotice />;
  return <WorkspaceShell title="Invoice Masuk" section="Invoice Management / Invoice Masuk / Tambah" memberName={ctx.member.full_name} memberEmail={ctx.member.email}>
    <div className="workspace-page invoice-management-page">
      <header className="workspace-page-intro"><div><p><Link href="/invoice-management/incoming">Invoice Masuk</Link> / Tambah</p><h2>Siapkan pencatatan tagihan vendor</h2></div></header>
      <section className="workspace-panel"><div className="invoice-management-notice"><strong>Form penyimpanan belum tersedia.</strong><p>Model data purchase invoice dan relasi Finance masih perlu dibuat dan ditinjau. Halaman ini belum menerima atau menyimpan data tagihan.</p></div>
        <div className="invoice-management-form-preview" aria-label="Data yang akan diperlukan untuk invoice masuk"><h3>Informasi yang akan dicatat</h3><dl><div><dt>Vendor</dt><dd>Memilih vendor terdaftar</dd></div><div><dt>Nomor invoice vendor</dt><dd>Nomor pada dokumen asli</dd></div><div><dt>Tanggal dan jatuh tempo</dt><dd>Tanggal invoice dan batas pembayaran</dd></div><div><dt>Rincian biaya</dt><dd>Item, diskon, pajak, dan total IDR</dd></div><div><dt>Dokumen sumber</dt><dd>File asli melalui arsip dokumen agency</dd></div></dl></div>
        <div className="form-actions"><Link className="ui-button" href="/invoice-management/incoming">Kembali</Link><Link className="ui-button ui-button-primary" href="/invoice-management/vendors">Kelola vendor</Link></div>
      </section>
    </div>
  </WorkspaceShell>;
}
