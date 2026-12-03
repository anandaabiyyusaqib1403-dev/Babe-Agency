"use client";

import type { InvoicePackageQuotaDetail } from "@/lib/invoice-package-details";

export function InvoicePackageDetails({
  packageName,
  description,
  details,
}: {
  packageName: string;
  description?: string;
  details: InvoicePackageQuotaDetail[];
}) {
  return (
    <section className="invoice-package-inclusions" aria-label="Rincian layanan paket">
      <div>
        <h3>Rincian layanan paket</h3>
        <strong>{packageName}</strong>
        {description && <p>{description}</p>}
        <p>Layanan di bawah ini termasuk dalam harga paket dan tidak ditagih terpisah.</p>
      </div>
      {details.length > 0
        ? <ul>{details.map(detail => <li key={detail.content_type}><span>{detail.content_type}</span><strong>{detail.quota} kuota</strong></li>)}</ul>
        : <p className="invoice-package-inclusions-empty">Rincian layanan paket belum tersedia.</p>}
    </section>
  );
}
