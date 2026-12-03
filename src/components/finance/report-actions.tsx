"use client";

export function ReportActions({ csvHref, xlsxHref, pdfHref }: { csvHref: string; xlsxHref: string; pdfHref: string }) {
  return <div className="finance-actions">
    <a className="finance-link-button" href={csvHref}>Unduh CSV</a>
    <a className="finance-link-button" href={xlsxHref}>Unduh Excel (.xlsx)</a>
    <a className="finance-link-button" href={pdfHref}>Unduh PDF</a>
    <button className="finance-button" type="button" onClick={() => window.print()}>Cetak laporan</button>
  </div>;
}
