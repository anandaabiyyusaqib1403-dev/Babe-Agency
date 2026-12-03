import Link from "next/link";
import { WorkspaceShell } from "@/components/workspace-shell";
import { SetupNotice } from "@/components/setup-notice";
import { InvoiceManagementTabs } from "@/components/invoice-management-tabs";
import { getAuthorizedFinancePageContext } from "@/lib/finance";

export default async function InvoiceSettingsPage() {
  const ctx = await getAuthorizedFinancePageContext("finance.read");
  if (!ctx) return <SetupNotice />;
  return <WorkspaceShell title="Pengaturan Invoice" section="Invoice Management / Pengaturan" memberName={ctx.member.full_name} memberEmail={ctx.member.email}>
    <div className="workspace-page invoice-management-page">
      <header className="workspace-page-intro"><div><p>Identitas, penagihan, dan ketentuan yang tampil pada invoice keluar.</p></div></header>
      <InvoiceManagementTabs active="settings" />
      <section className="workspace-panel">
        <div className="workspace-panel-header"><div><h2>Profil agency dan tagihan</h2><p>Pengaturan ini dipakai untuk identitas dan instruksi pembayaran invoice.</p></div></div>
        <div className="invoice-management-settings-links">
          <Link className="invoice-management-settings-link" href="/settings?section=agency"><strong>Identitas agency</strong><span>Nama, alamat, kontak, website, dan logo BABE AGENCY.</span><span>Buka profil agency</span></Link>
          <Link className="invoice-management-settings-link" href="/settings?section=billing"><strong>Informasi tagihan</strong><span>Alamat penagihan, rekening, ketentuan pembayaran, logo invoice, dan konfigurasi pajak default.</span><span>Buka informasi tagihan</span></Link>
        </div>
      </section>
      <section className="workspace-panel invoice-settings-status">
        <h2>Nomor invoice dan dokumen</h2>
        <dl className="invoice-settings-list">
          <div><dt>Nomor invoice</dt><dd>Nomor dibuat otomatis saat draft disimpan. Format dan urutan belum dapat diatur dari halaman ini.</dd></div>
          <div><dt>Pajak</dt><dd>Pengaturan pajak default tersedia pada Informasi Tagihan. Perubahan skema pajak per invoice memerlukan penyesuaian backend.</dd></div>
          <div><dt>Catatan dan footer</dt><dd>Catatan dapat ditambahkan pada tiap draft. Pengaturan footer default belum tersedia.</dd></div>
          <div><dt>Dokumen terbit</dt><dd>Invoice terbit memakai snapshot yang sudah ada; PDF dibuat melalui antrean ekspor invoice.</dd></div>
        </dl>
      </section>
    </div>
  </WorkspaceShell>;
}
