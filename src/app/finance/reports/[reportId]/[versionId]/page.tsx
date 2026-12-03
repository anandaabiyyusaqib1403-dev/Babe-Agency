import Link from "next/link";
import { finalizeFinanceReport, queueFinanceReportExport } from "@/app/actions/finance-actions";
import { FinanceError, FinanceWorkspace } from "@/components/finance/finance-workspace";
import { formatFinanceDate, formatIdr, getFinancePageContext, logFinanceDatabaseError } from "@/lib/finance";

type Props = { params: Promise<{ reportId: string; versionId: string }> };
type Breakdown = { label: string; amount: string };
type AccountRow = {
  id: string;
  name: string;
  opening_balance: string;
  opening_balance_added: string;
  income: string;
  expenses: string;
  transfer_in: string;
  transfer_out: string;
  closing_balance: string;
};
type Snapshot = {
  report_number: string;
  report_type: string;
  period_start: string;
  period_end: string;
  currency: string;
  prepared_by: string;
  finalized_at: string;
  summary: {
    income: string;
    expenses: string;
    net_result: string;
    income_by_category: Breakdown[];
    expense_by_category: Breakdown[];
    income_by_client: Breakdown[];
    account_report: AccountRow[];
  };
  cash_flow: null | {
    opening_balance: string;
    opening_balance_added: string;
    inflow: string;
    outflow: string;
    net: string;
    closing_balance: string;
  };
  transactions: {
    id: string;
    transaction_number: string;
    transaction_date: string;
    description: string;
    reference_number: string | null;
    transaction_type: string;
    amount: string;
    account_name: string | null;
    destination_account_name: string | null;
    category_name: string | null;
    client_name: string | null;
  }[];
};

const reportNames: Record<string, string> = {
  profit_loss: "Ringkasan laba & rugi",
  cash_flow: "Laporan arus kas",
  income: "Laporan pemasukan",
  expense: "Laporan pengeluaran",
  account: "Laporan akun",
};
const formats = [
  { value: "pdf", label: "PDF", mime: "PDF · dokumen presentasi" },
  { value: "xlsx", label: "Excel", mime: "XLSX · workbook keuangan" },
  { value: "csv", label: "CSV", mime: "CSV · data transaksi" },
] as const;
const statusNames: Record<string, string> = {
  queued: "Antrean",
  processing: "Sedang diproses",
  completed: "Selesai",
  failed: "Gagal",
};

export default async function FinanceReportVersionPage({ params }: Props) {
  const [{ reportId, versionId }, context] = await Promise.all([
    params,
    getFinancePageContext("finance.report.read"),
  ]);
  if (context?.status !== "authorized") {
    return <FinanceWorkspace context={context} title="Laporan keuangan" section="Studio Finance / Financial Reports" description="Snapshot laporan final." />;
  }
  const versionResult = await context.supabase.from("finance_report_versions")
    .select("id,report_id,version_number,snapshot_data,snapshot_hash,finalized_by,finalized_at")
    .eq("id", versionId)
    .eq("report_id", reportId)
    .maybeSingle();
  if (versionResult.error) {
    logFinanceDatabaseError("financial_report_version", versionResult.error);
    return <FinanceWorkspace context={context} title="Laporan keuangan" section="Studio Finance / Financial Reports" description="Snapshot laporan final.">
      <FinanceError message="Versi laporan gagal dimuat." href="/finance/reports" />
    </FinanceWorkspace>;
  }
  if (!versionResult.data) {
    return <FinanceWorkspace context={context} title="Laporan keuangan" section="Studio Finance / Financial Reports" description="Snapshot laporan final.">
      <FinanceError message="Versi laporan tidak ditemukan." href="/finance/reports" />
    </FinanceWorkspace>;
  }
  const [reportResult, versionsResult, exportsResult, memberResult] = await Promise.all([
    context.supabase.from("finance_reports")
      .select("id,report_number,report_type,period_start,period_end,account_id,category_id,client_id,latest_version")
      .eq("id", reportId)
      .single(),
    context.supabase.from("finance_report_versions")
      .select("id,version_number,finalized_at")
      .eq("report_id", reportId)
      .order("version_number", { ascending: false }),
    context.supabase.from("finance_report_exports")
      .select("id,version_id,file_format,status,file_path,file_size,attempt_count,last_error,created_at,completed_at")
      .eq("version_id", versionId)
      .order("created_at", { ascending: false }),
    context.supabase.from("agency_members")
      .select("id,full_name")
      .eq("id", versionResult.data.finalized_by)
      .maybeSingle(),
  ]);
  const relatedError = reportResult.error ?? versionsResult.error ?? exportsResult.error ?? memberResult.error;
  if (relatedError) {
    logFinanceDatabaseError("financial_report_version_details", relatedError);
    return <FinanceWorkspace context={context} title="Laporan keuangan" section="Studio Finance / Financial Reports" description="Snapshot laporan final.">
      <FinanceError message="Detail versi dan status ekspor gagal dimuat." href="/finance/reports" />
    </FinanceWorkspace>;
  }

  const snapshot = versionResult.data.snapshot_data as Snapshot;
  const report = reportResult.data;
  const existingExports = exportsResult.data ?? [];
  const latestExport = new Map<string, (typeof existingExports)[number]>();
  for (const item of existingExports) {
    if (!latestExport.has(item.file_format)) latestExport.set(item.file_format, item);
  }
  const title = reportNames[report.report_type] ?? "Laporan keuangan";

  return <FinanceWorkspace context={context} title={title} section="Studio Finance / Financial Reports" description={`${report.report_number} · snapshot versi ${versionResult.data.version_number}`}>
    <div className="finance-stack">
      <div className="finance-actions">
        <Link className="finance-link-button" href="/finance/reports">Kembali ke laporan</Link>
        <form action={finalizeFinanceReport}>
          <input type="hidden" name="report_id" value={report.id} />
          <input type="hidden" name="report_type" value={report.report_type} />
          <input type="hidden" name="period_start" value={report.period_start} />
          <input type="hidden" name="period_end" value={report.period_end} />
          <input type="hidden" name="account_id" value={report.account_id ?? ""} />
          <input type="hidden" name="category_id" value={report.category_id ?? ""} />
          <input type="hidden" name="client_id" value={report.client_id ?? ""} />
          <button className="finance-button" type="submit">Buat versi baru dari data saat ini</button>
        </form>
      </div>

      <section className="finance-panel">
        <p className="finance-muted">BABE AGENCY · BABE CONTENT STUDIO · {snapshot.currency}</p>
        <h2>{title}</h2>
        <p>{report.report_number} · Versi {versionResult.data.version_number}</p>
        <p>Periode {formatFinanceDate(snapshot.period_start)} – {formatFinanceDate(snapshot.period_end)}</p>
        <p>Difinalisasi {new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(new Date(versionResult.data.finalized_at))}
          {" · "}oleh {memberResult.data?.full_name ?? "Anggota BABE"}</p>
        <p className="finance-muted">SHA-256 snapshot: <code>{versionResult.data.snapshot_hash}</code></p>
        <p className="finance-muted">Snapshot ini immutable. PDF, Excel, dan CSV dibangun dari versi data yang sama.</p>
      </section>

      <section className="finance-panel">
        <h2>Unduh versi ini</h2>
        <div className="finance-grid-two">
          {formats.map((format) => {
            const exportJob = latestExport.get(format.value);
            return <article className="finance-kpi" key={format.value}>
              <span>{format.mime}</span>
              <strong>{exportJob ? statusNames[exportJob.status] ?? exportJob.status : "Belum dibuat"}</strong>
              {context.permissions.includes("finance.report.export") && exportJob?.status === "completed" && <a className="finance-link-button" href={`/api/finance/reports/exports/${exportJob.id}`}>
                Unduh {format.label}
              </a>}
              {context.permissions.includes("finance.report.export") && (!exportJob || exportJob.status === "failed")
                && <form action={queueFinanceReportExport}>
                  <input type="hidden" name="version_id" value={versionId} />
                  <input type="hidden" name="file_format" value={format.value} />
                  <button className="finance-button finance-button-primary" type="submit">
                    {exportJob?.status === "failed" ? `Coba lagi ${format.label}` : `Buat ${format.label}`}
                  </button>
                </form>}
              {exportJob?.status === "queued" || exportJob?.status === "processing"
                ? <Link className="finance-link-button" href={`/finance/reports/${reportId}/${versionId}`}>Perbarui status</Link>
                : null}
              {exportJob?.status === "failed" && <p className="finance-muted">Ekspor gagal. Tim teknis dapat meninjau log worker yang aman.</p>}
              {exportJob?.status === "completed" && exportJob.file_size !== null && <small className="finance-muted">{Number(exportJob.file_size).toLocaleString("id-ID")} byte</small>}
            </article>;
          })}
        </div>
      </section>

      <section className="finance-panel">
        <h2>Ringkasan snapshot</h2>
        {snapshot.cash_flow ? <div className="finance-kpis">
          {[
            ["Saldo awal", snapshot.cash_flow.opening_balance],
            ["Kas masuk", snapshot.cash_flow.inflow],
            ["Kas keluar", snapshot.cash_flow.outflow],
            ["Arus kas bersih", snapshot.cash_flow.net],
            ["Saldo akhir", snapshot.cash_flow.closing_balance],
          ].map(([label, amount]) => <article className="finance-kpi" key={label}><span>{label}</span><strong>{formatIdr(amount)}</strong></article>)}
        </div> : <div className="finance-kpis">
          {[
            ["Total pemasukan", snapshot.summary.income],
            ["Total pengeluaran", snapshot.summary.expenses],
            ["Hasil bersih", snapshot.summary.net_result],
          ].map(([label, amount]) => <article className="finance-kpi" key={label}><span>{label}</span><strong>{formatIdr(amount)}</strong></article>)}
        </div>}
      </section>

      {snapshot.transactions.length > 0 && <section className="finance-panel">
        <h2>Transaksi dalam snapshot ({snapshot.transactions.length})</h2>
        <div className="finance-table-wrap"><table className="finance-table">
          <thead><tr><th>Tanggal</th><th>Nomor</th><th>Deskripsi</th><th>Jenis</th><th>Akun</th><th>Kategori</th><th>Jumlah</th></tr></thead>
          <tbody>{snapshot.transactions.map((transaction) => <tr key={transaction.id}>
            <td>{formatFinanceDate(transaction.transaction_date)}</td>
            <td>{transaction.transaction_number}</td>
            <td>{transaction.description}</td>
            <td>{transaction.transaction_type}</td>
            <td>{transaction.transaction_type === "transfer"
              ? `${transaction.account_name ?? "-"} → ${transaction.destination_account_name ?? "-"}`
              : transaction.account_name ?? "-"}</td>
            <td>{transaction.category_name ?? "-"}</td>
            <td className="finance-amount">{formatIdr(transaction.amount)}</td>
          </tr>)}</tbody>
        </table></div>
      </section>}

      {versionsResult.data && versionsResult.data.length > 1 && <section className="finance-panel">
        <h2>Riwayat versi</h2>
        <ul>{versionsResult.data.map((version) => <li key={version.id}>
          <Link href={`/finance/reports/${reportId}/${version.id}`}>Versi {version.version_number}</Link>
          {" · "}{formatFinanceDate(version.finalized_at.slice(0, 10))}
        </li>)}</ul>
      </section>}
    </div>
  </FinanceWorkspace>;
}
