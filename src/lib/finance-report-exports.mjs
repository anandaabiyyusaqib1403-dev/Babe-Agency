import { strToU8, zipSync } from "fflate";
import { buildPresentationCsv, createBrandedWorkbook } from "./export-design.mjs";

export function reportExportRows(snapshot) {
  const summary = snapshot.summary ?? {};
  const cash = snapshot.cash_flow ?? {};
  const reportType = snapshot.report_type;
  const breakdown = reportType === "income"
    ? (summary.income_by_category ?? []).map(row => ["Kategori pemasukan", row.label, row.amount])
    : reportType === "expense"
      ? (summary.expense_by_category ?? []).map(row => ["Kategori pengeluaran", row.label, row.amount])
      : (summary.income_by_category ?? []).map(row => ["Pemasukan", row.label, row.amount])
        .concat((summary.expense_by_category ?? []).map(row => ["Pengeluaran", row.label, row.amount]));
  const accountRows = (summary.account_report ?? []).map(row => [
    row.name, row.opening_balance, row.opening_balance_added, row.income, row.expenses,
    row.transfer_in, row.transfer_out, row.closing_balance,
  ]);
  const transactions = (snapshot.transactions ?? []).filter(row => reportType === "income"
    ? row.transaction_type === "income"
    : reportType === "expense"
      ? row.transaction_type === "expense"
      : true);
  const metrics = reportType === "cash_flow"
    ? [
        ["Saldo awal", cash.opening_balance],
        ["Saldo awal akun yang dibuka pada periode", cash.opening_balance_added],
        ["Kas masuk", cash.inflow],
        ["Kas keluar", cash.outflow],
        ["Arus kas bersih", cash.net],
        ["Saldo akhir", cash.closing_balance],
      ]
    : [
        ["Total pemasukan", summary.income],
        ["Total pengeluaran", summary.expenses],
        ["Hasil bersih", summary.net_result],
      ];
  metrics.push(["Jumlah transaksi", String(transactions.length)]);
  return { metrics, breakdown, accountRows, transactions };
}

function csvCell(value) {
  const text = String(value ?? "");
  const safe = /^[\t\r\n ]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function createFinanceReportCsv(snapshot, versionNumber) {
  const { metrics, transactions } = reportExportRows(snapshot);
  const net = snapshot.report_type === "cash_flow" ? snapshot.cash_flow?.net : snapshot.summary?.net_result;
  const csv = buildPresentationCsv({
    title: `Laporan ${snapshot.report_type}`, period: `${snapshot.period_start} – ${snapshot.period_end}`,
    client: snapshot.client_name ?? "Semua client", generatedAt: snapshot.finalized_at ?? new Date().toISOString(),
    summary: [["Nomor laporan", snapshot.report_number], ["Versi", versionNumber], ["Disiapkan oleh", snapshot.prepared_by ?? ""], ...metrics.map(([label, value]) => [label, value]), ["Hasil bersih", net ?? ""]],
    columns: ["report_number", "version", "report_type", "period_start", "period_end", "currency", "transaction_date", "transaction_number", "description", "reference_number", "transaction_type", "amount", "account", "destination_account", "category", "client"],
    rows: transactions.map(row => [snapshot.report_number, String(versionNumber), snapshot.report_type, snapshot.period_start, snapshot.period_end, snapshot.currency, row.transaction_date, row.transaction_number, row.description, row.reference_number ?? "", row.transaction_type, row.amount, row.account_name ?? "", row.destination_account_name ?? "", row.category_name ?? "", row.client_name ?? ""]),
    note: "CSV adalah data tabular tanpa gaya visual. XLSX dan PDF berisi tata letak BABE AGENCY.",
  });
  return Buffer.from(csv, "utf8");
}

function html(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

export function createFinanceReportWorkbook(snapshot, job) {
  const { metrics, breakdown, accountRows, transactions } = reportExportRows(snapshot);
  const sheets = [
    { name: "Ringkasan", rows: [["Metrik", "Nilai (IDR)"], ...metrics, ["Nomor laporan", snapshot.report_number], ["Versi", String(job.version_number)], ["Disiapkan oleh", snapshot.prepared_by ?? ""]], headerRow: 1, widths: [46, 26] },
  ];
  if (transactions.length) {
    sheets.push({ name: "Transaksi", rows: [
      ["Tanggal", "Nomor transaksi", "Deskripsi", "Referensi", "Jenis", "Jumlah (IDR)", "Akun", "Akun tujuan", "Kategori", "Client"],
      ...transactions.map(row => [
        row.transaction_date, row.transaction_number, row.description, row.reference_number ?? "",
        row.transaction_type, row.amount, row.account_name ?? "", row.destination_account_name ?? "",
        row.category_name ?? "", row.client_name ?? "",
      ]),
    ] });
  }
  if (breakdown.length) sheets.push({ name: "Kategori", rows: [["Jenis", "Kategori", "Jumlah (IDR)"], ...breakdown] });
  if (accountRows.length) sheets.push({ name: "Akun", rows: [
    ["Akun", "Saldo awal (IDR)", "Saldo awal akun baru (IDR)", "Pemasukan (IDR)", "Pengeluaran (IDR)", "Transfer masuk (IDR)", "Transfer keluar (IDR)", "Saldo akhir (IDR)"],
    ...accountRows,
  ] });

  const numericColumns = { Transaksi: [5], Kategori: [2], Akun: [1, 2, 3, 4, 5, 6, 7], Ringkasan: [1] };
  const styled = sheets.map(sheet => ({ ...sheet, numericColumns: numericColumns[sheet.name] ?? [] }));
  return createBrandedWorkbook(styled, { title: `Laporan ${snapshot.report_type}`, period: `${snapshot.period_start} – ${snapshot.period_end}`, client: snapshot.client_name ?? "Semua client", generatedAt: snapshot.finalized_at ?? new Date().toISOString() });
}
