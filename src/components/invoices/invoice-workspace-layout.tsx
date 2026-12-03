import Link from "next/link";
import {
  ArrowLeft,
  Eye,
  FileText,
} from "lucide-react";
import type { ReactNode } from "react";

type InvoiceWorkspaceLayoutProps = {
  preview: ReactNode;
  editor: ReactNode;
  saveAction: ReactNode;
  backHref: string;
  title: string;
  description: string;
  draftLabel: string;
};

export default function InvoiceWorkspaceLayout({
  preview,
  editor,
  saveAction,
  backHref,
  title,
  description,
  draftLabel,
}: InvoiceWorkspaceLayoutProps) {
  return (
    <section className="invoice-workspace" aria-labelledby="invoice-workspace-title">
      <header className="invoice-workspace-header">
        <div className="invoice-header-left">
          <Link
            href={backHref}
            className="invoice-back-button"
            aria-label="Kembali ke daftar invoice"
          >
            <ArrowLeft size={17} aria-hidden="true" />
          </Link>

          <div>
            <nav className="invoice-breadcrumb" aria-label="Breadcrumb">
              <span>BABE STUDIO</span>
              <span aria-hidden="true">/</span>
              <span>KEUANGAN</span>
              <span aria-hidden="true">/</span>
              <span>INVOICE KELUAR</span>
            </nav>
            <h1 id="invoice-workspace-title">{title}</h1>
            <p>{description}</p>
          </div>
        </div>

        <span className="invoice-draft-indicator">
          <span aria-hidden="true" />
          {draftLabel}
        </span>
      </header>

      <div className="invoice-workspace-grid">
        <section className="invoice-preview-column" aria-labelledby="invoice-preview-title">
          <div className="invoice-column-heading">
            <div>
              <h2 id="invoice-preview-title">Pratinjau invoice</h2>
              <p>Tampilan dokumen invoice</p>
            </div>
            <span className="invoice-preview-label">
              <Eye size={14} aria-hidden="true" />
              Pratinjau langsung
            </span>
          </div>

          <div className="invoice-paper-wrapper">
            <div className="invoice-paper">{preview}</div>
          </div>

          <div className="invoice-preview-note">
            <FileText size={15} aria-hidden="true" />
            <span>Pratinjau mengikuti data invoice yang sedang diedit.</span>
          </div>
        </section>

        <section className="invoice-editor-column" aria-labelledby="invoice-editor-title">
          <div className="invoice-column-heading">
            <div>
              <h2 id="invoice-editor-title">Detail invoice</h2>
              <p>Lengkapi informasi dan rincian layanan.</p>
            </div>
          </div>

          <div className="invoice-editor-content">{editor}</div>

          <footer className="invoice-workspace-footer">
            <Link href={backHref} className="invoice-secondary-button">
              Batal
            </Link>
            {saveAction}
          </footer>
        </section>
      </div>
    </section>
  );
}
