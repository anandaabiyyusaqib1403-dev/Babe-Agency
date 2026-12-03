import Link from "next/link";
import { finalizeFinanceReport } from "@/app/actions/finance-actions";
import { FinanceWorkspace } from "@/components/finance/finance-workspace";
import { formatFinanceDate, formatIdr, getFinancePageContext, jakartaToday, logFinanceDatabaseError } from "@/lib/finance";

type Params = Record<string, string | string[] | undefined>;
type Breakdown = { label: string; amount: string };
type AccountReport = {
  id: string;
  name: string;
  account_type: string;
  opening_balance: string;
  opening_balance_added: string;
  income: string;
  expenses: string;
  transfer_in: string;
  transfer_out: string;
  closing_balance: string;
};
type ReportData = {
  income: string;
  expenses: string;
  net_result: string;
  income_by_category: Breakdown[];
  expense_by_category: Breakdown[];
  income_by_client: Breakdown[];
  account_report: AccountReport[];
};
type CashData = {
  opening_balance: string;
  opening_balance_added: string;
  inflow: string;
  outflow: string;
  net: string;
  closing_balance: string;
  trend: { date: string; inflow: string; outflow: string; net: string }[];
  ledger: {
    id: string;
    transaction_date: string;
    description: string | null;
    transaction_type: string;
    amount: string;
    account_name: string | null;
    destination_account_name: string | null;
    category_name: string | null;
    status: string | null;
  }[];
};
type ArchivedReport = {
  id: string;
  report_number: string;
  report_type: string;
  period_start: string;
  period_end: string;
  latest_version: number;
  finalized_at: string;
};
type ArchivedVersion = { id: string; report_id: string; version_number: number; finalized_at: string };

const reportNames: Record<string, string> = {
  profit_loss: "Ringkasan laba & rugi",
  cash_flow: "Laporan arus kas",
  income: "Laporan pemasukan",
  expense: "Laporan pengeluaran",
  account: "Laporan akun",
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function getParam(value: string | string[] | undefined) { return typeof value === "string" ? value : ""; }
function getCashFlowBucket(from: string, to: string): "day" | "week" | "month" {
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;
  return days <= 45 ? "day" : days <= 180 ? "week" : "month";
}
function GroupList({ title, rows, total, emptyLabel = "Tidak ada data keuangan untuk filter yang dipilih." }: { title: string; rows: Breakdown[]; total?: string; emptyLabel?: string }) {
  return <section className="finance-panel">
    <h2>{title}</h2>
    {!rows.length ? <div className="finance-empty">{emptyLabel}</div> : <div className="finance-table-wrap">
      <table className="finance-table"><thead><tr><th>Kategori</th><th>Jumlah</th>{total !== undefined && <th>Bagian</th>}</tr></thead>
        <tbody>{rows.map((row) => {
          const denominator = Number(total);
          const numerator = Number(row.amount);
          const share = total !== undefined && Number.isFinite(denominator) && denominator > 0 && Number.isFinite(numerator)
            ? `${((numerator / denominator) * 100).toLocaleString("id-ID", { maximumFractionDigits: 1 })}%`
            : "-";
          return <tr key={row.label}><td>{row.label}</td><td>{formatIdr(row.amount)}</td>{total !== undefined && <td>{share}</td>}</tr>;
        })}</tbody>
      </table>
    </div>}
  </section>;
}

export default async function FinancialReportsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const [context, params] = await Promise.all([getFinancePageContext("finance.report.read"), searchParams]);
  if (context?.status !== "authorized") {
    return <FinanceWorkspace context={context} title="Laporan Keuangan" section="Keuangan / Laporan Keuangan" description="Laporan cash-basis berdasarkan transaksi yang tercatat." />;
  }
  const today = jakartaToday();
  const isDate = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  };
  const fromParam = getParam(params.from);
  const toParam = getParam(params.to);
  const invalidPeriod = (fromParam !== "" && !isDate(fromParam))
    || (toParam !== "" && !isDate(toParam))
    || (isDate(fromParam) && isDate(toParam) && fromParam > toParam);
  const from = isDate(fromParam) ? fromParam : `${today.slice(0, 8)}01`;
  const to = isDate(toParam) ? toParam : today;
  const report = reportNames[getParam(params.report)] ? getParam(params.report) : "profit_loss";
  const accountId = uuid.test(getParam(params.account)) ? getParam(params.account) : "";
  const categoryId = uuid.test(getParam(params.category)) ? getParam(params.category) : "";
  const clientId = uuid.test(getParam(params.client)) ? getParam(params.client) : "";
  const [reportResult, cashResult, accountsResult, categoriesResult, clientsResult] = await Promise.all([
    invalidPeriod ? Promise.resolve({ data: null, error: null }) : context.supabase.rpc("get_finance_report", {
      p_start: from, p_end: to,
      p_account_id: accountId || null,
      p_category_id: categoryId || null,
      p_client_id: clientId || null,
    }),
    !invalidPeriod && report === "cash_flow" ? context.supabase.rpc("get_finance_cash_flow", {
      p_start: from, p_end: to,
      p_account_id: accountId || null,
      p_category_id: categoryId || null,
      p_client_id: clientId || null,
      p_type: null,
      p_bucket: getCashFlowBucket(from, to),
    })
      : Promise.resolve({ data: null, error: null }),
    context.supabase.from("finance_accounts").select("id,name").order("name"),
    context.supabase.from("finance_categories").select("id,name").order("name"),
    context.supabase.from("clients").select("id,brand_name").order("brand_name"),
  ]);
  if (reportResult.error) logFinanceDatabaseError("financial_report_preview", reportResult.error);
  if (cashResult.error) logFinanceDatabaseError("financial_report_cash_flow", cashResult.error);
  if (accountsResult.error) logFinanceDatabaseError("financial_report_accounts", accountsResult.error);
  if (categoriesResult.error) logFinanceDatabaseError("financial_report_categories", categoriesResult.error);
  if (clientsResult.error) logFinanceDatabaseError("financial_report_clients", clientsResult.error);
  const data = reportResult.data as ReportData | null;
  const cash = cashResult.data as CashData | null;
  const canExport = context.permissions.includes("finance.report.export");
  const { data: archivedReportsData, error: archiveError } = await context.supabase
    .from("finance_reports")
    .select("id,report_number,report_type,period_start,period_end,latest_version,finalized_at")
    .order("finalized_at", { ascending: false })
    .limit(20);
  let archivedReports = archivedReportsData as ArchivedReport[] | null;
  let archivedVersions: ArchivedVersion[] = [];
  if (archiveError) {
    logFinanceDatabaseError("financial_report_archive", archiveError);
  } else if (archivedReports?.length) {
    const versionsResult = await context.supabase
      .from("finance_report_versions")
      .select("id,report_id,version_number,finalized_at")
      .in("report_id", archivedReports.map((item) => item.id))
      .order("version_number", { ascending: false });
    if (versionsResult.error) {
      logFinanceDatabaseError("financial_report_archive_versions", versionsResult.error);
      archivedReports = null;
    } else {
      archivedVersions = versionsResult.data as ArchivedVersion[];
    }
  }

  return <FinanceWorkspace context={context} title="Laporan Keuangan" section="Keuangan / Laporan Keuangan" description="Pantau pemasukan, pengeluaran, dan arus kas BABE AGENCY berdasarkan transaksi yang tercatat.">
    <div className="finance-stack">
      {typeof params.error === "string" && <div className="finance-notice" role="alert">{params.error}</div>}
      <form className="finance-panel finance-filters" method="get" aria-label="Filter laporan keuangan">
        <label>Jenis laporan<select className="finance-input" name="report" defaultValue={report}>{Object.entries(reportNames).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></label>
        <label>Dari tanggal<input className="finance-input" type="date" name="from" defaultValue={from} required /></label>
        <label>Sampai tanggal<input className="finance-input" type="date" name="to" defaultValue={to} required /></label>
        <label>Akun<select className="finance-input" name="account" defaultValue={accountId}><option value="">Semua akun</option>{accountsResult.data?.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
        <label>Kategori<select className="finance-input" name="category" defaultValue={categoryId}><option value="">Semua kategori</option>{categoriesResult.data?.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
        <label>Client<select className="finance-input" name="client" defaultValue={clientId}><option value="">Semua client</option>{clientsResult.data?.map((row) => <option key={row.id} value={row.id}>{row.brand_name}</option>)}</select></label>
        <button className="finance-button finance-button-primary" type="submit">Terapkan filter</button>
      </form>

      {accountsResult.error || categoriesResult.error || clientsResult.error
        ? <p className="finance-notice" role="alert">Sebagian pilihan filter gagal dimuat. Periksa kembali filter dan jangan finalisasi laporan sampai pilihannya berhasil dimuat.</p>
        : null}

      {canExport && !invalidPeriod && !!reportResult.data
        && (report !== "cash_flow" || !!cashResult.data)
        && !reportResult.error && !cashResult.error
        && !accountsResult.error && !categoriesResult.error && !clientsResult.error
        && <form action={finalizeFinanceReport} className="finance-panel finance-inline-form">
        <input type="hidden" name="report_type" value={report} />
        <input type="hidden" name="period_start" value={from} />
        <input type="hidden" name="period_end" value={to} />
        <input type="hidden" name="account_id" value={accountId} />
        <input type="hidden" name="category_id" value={categoryId} />
        <input type="hidden" name="client_id" value={clientId} />
        <div><h2>Finalisasi snapshot</h2><p className="finance-muted">Menyimpan angka, filter, dan transaksi tercatat sebagai versi yang tidak berubah.</p></div>
        <button className="finance-button finance-button-primary" type="submit">Finalisasi dan buat versi</button>
      </form>}

      <section className="finance-panel">
        <p className="finance-muted">BABE AGENCY · {reportNames[report]} · {formatFinanceDate(from)} – {formatFinanceDate(to)}</p>
        <h2>{reportNames[report]}</h2>
        <p className="finance-muted">Disiapkan oleh {context.member.full_name}. Periode menggunakan transaksi berstatus posted; invoice yang belum dibayar dan saldo awal bukan pemasukan.</p>
      </section>

      {invalidPeriod
        ? <section className="finance-notice" role="alert"><h2>Periode laporan tidak valid</h2><p>Periksa tanggal awal dan akhir. Tanggal akhir harus sama dengan atau setelah tanggal awal.</p><Link href="/finance/reports">Atur ulang periode</Link></section>
        : reportResult.error
          ? <section className="finance-notice" role="alert"><h2>Ringkasan laporan gagal dimuat</h2><p>Data keuangan belum dapat ditampilkan. Coba muat ulang atau hubungi pengelola.</p><Link href="/finance/reports">Coba lagi</Link></section>
        : null}

      {data && report === "profit_loss" && <>
        <section className="finance-kpis">
          {[["Total pemasukan", data.income, "finance-kpi-positive"], ["Total pengeluaran", data.expenses, "finance-kpi-negative"], ["Hasil operasional bersih", data.net_result, ""]].map(([label, amount, tone]) =>
            <article key={label} className={`finance-kpi ${tone}`}><span>{label}</span><strong>{formatIdr(amount)}</strong></article>)}
        </section>
        <div className="finance-grid-two">
          <GroupList title="Pemasukan berdasarkan kategori" rows={data.income_by_category} total={data.income} />
          <GroupList title="Pengeluaran berdasarkan kategori" rows={data.expense_by_category} total={data.expenses} />
        </div>
      </>}

      {report === "cash_flow" && cash && <section className="finance-kpis">
        {[["Saldo awal", cash.opening_balance, ""], ["Kas masuk", cash.inflow, "finance-kpi-positive"], ["Kas keluar", cash.outflow, "finance-kpi-negative"], ["Arus kas bersih", cash.net, ""], ["Saldo akhir", cash.closing_balance, ""]].map(([label, amount, tone]) =>
          <article key={label} className={`finance-kpi ${tone}`}><span>{label}</span><strong>{formatIdr(amount)}</strong></article>)}
      </section>}
      {report === "cash_flow" && cash && cash.opening_balance_added !== "0" && <p className="finance-muted">Saldo awal akun yang dibuka pada periode: {formatIdr(cash.opening_balance_added)} (bukan pemasukan transaksi).</p>}

      {report === "income" && data && <div className="finance-grid-two">
        <GroupList title="Pemasukan berdasarkan kategori" rows={data.income_by_category} />
        <GroupList title="Pemasukan berdasarkan client" rows={data.income_by_client} />
      </div>}

      {report === "expense" && data && <div className="finance-grid-two">
        <GroupList title="Pengeluaran berdasarkan kategori" rows={data.expense_by_category} />
        <GroupList title="Pengeluaran berdasarkan akun" rows={data.account_report.map((row) => ({ label: row.name, amount: row.expenses })).filter((row) => row.amount !== "0")} />
      </div>}

      {report === "account" && data && <section className="finance-panel">
        <h2>Saldo dan mutasi akun</h2>
        {!data.account_report.length ? <div className="finance-empty">Tidak ada data keuangan untuk filter yang dipilih.</div>
          : <div className="finance-table-wrap"><table className="finance-table">
              <thead><tr><th>Akun</th><th>Saldo awal</th><th>Saldo awal akun baru</th><th>Pemasukan</th><th>Pengeluaran</th><th>Transfer masuk</th><th>Transfer keluar</th><th>Saldo akhir</th></tr></thead>
              <tbody>{data.account_report.map((row) => <tr key={row.id}>
                <td>{row.name}</td><td>{formatIdr(row.opening_balance)}</td><td>{formatIdr(row.opening_balance_added)}</td><td>{formatIdr(row.income)}</td><td>{formatIdr(row.expenses)}</td><td>{formatIdr(row.transfer_in)}</td><td>{formatIdr(row.transfer_out)}</td><td>{formatIdr(row.closing_balance)}</td>
              </tr>)}</tbody>
            </table></div>}
      </section>}

      <section className="finance-panel">
        <h2>Arus kas per periode</h2>
        {report !== "cash_flow"
          ? <div className="finance-empty">Pilih “Laporan arus kas” untuk melihat pergerakan kas pada periode ini. <Link href={`/finance/reports?report=cash_flow&from=${from}&to=${to}`}>Buka laporan arus kas</Link></div>
          : invalidPeriod
          ? <div className="finance-empty">Atur periode tanggal yang valid untuk melihat grafik.</div>
          : cashResult.error
          ? <div className="finance-notice" role="alert"><p>Grafik arus kas gagal dimuat. Ringkasan laporan dan arsip tetap tersedia.</p><Link href="/finance/reports">Coba lagi</Link></div>
          : !cash?.trend.length
            ? <div className="finance-empty">Belum ada transaksi posted pada periode ini.</div>
            : <div className="finance-chart" role="group" aria-label="Grafik kas masuk dan kas keluar">
              <p className="finance-muted">Kas masuk (hijau) · Kas keluar (merah) · Nilai di kanan adalah arus kas bersih.</p>
              {(() => {
                const max = Math.max(...cash.trend.map((entry) => Math.max(Number(entry.inflow), Number(entry.outflow))), 1);
                return cash.trend.map((row) => {
                  const inflowWidth = Math.min(100, Number(row.inflow) / max * 100);
                  const outflowWidth = Math.min(100, Number(row.outflow) / max * 100);
                  return <div className="finance-chart-row" key={row.date} role="group" aria-label={`${formatFinanceDate(row.date)}: kas masuk ${formatIdr(row.inflow)}, kas keluar ${formatIdr(row.outflow)}, bersih ${formatIdr(row.net)}`}>
                    <span>{formatFinanceDate(row.date)}</span>
                    <div className="finance-chart-bars">
                      <span className="finance-chart-bar" aria-hidden="true" style={{ width: `${inflowWidth}%` }} />
                      <span className="finance-chart-bar finance-chart-bar-expense" aria-hidden="true" style={{ width: `${outflowWidth}%` }} />
                    </div>
                    <span><span className="sr-only">Bersih </span>{formatIdr(row.net)}<small className="finance-chart-detail">Masuk {formatIdr(row.inflow)} · Keluar {formatIdr(row.outflow)}</small></span>
                  </div>;
                });
              })()}
            </div>}
      </section>

      <section className="finance-panel">
        <h2>Transaksi terbaru</h2>
        {report !== "cash_flow"
          ? <div className="finance-empty">Pilih “Laporan arus kas” untuk meninjau transaksi pada periode ini. <Link href={`/finance/reports?report=cash_flow&from=${from}&to=${to}`}>Buka laporan arus kas</Link></div>
          : invalidPeriod
          ? <p className="finance-muted">Atur periode tanggal yang valid untuk melihat transaksi.</p>
          : cashResult.error
          ? <p className="finance-muted">Transaksi terbaru belum dapat dimuat.</p>
          : !cash?.ledger.some((row) => row.status === "posted")
            ? <div className="finance-empty">Belum ada transaksi pada periode ini.</div>
            : <div className="finance-table-wrap"><table className="finance-table">
              <thead><tr><th>Tanggal</th><th>Deskripsi</th><th>Kategori</th><th>Akun</th><th>Jenis</th><th>Jumlah</th></tr></thead>
              <tbody>{cash.ledger.filter((row) => row.status === "posted").slice(-8).reverse().map((row) => <tr key={row.id}>
                <td>{formatFinanceDate(row.transaction_date)}</td>
                <td>{row.description || "Tanpa deskripsi"}</td>
                <td>{row.category_name || "-"}</td>
                <td>{row.transaction_type === "transfer"
                  ? `${row.account_name || "-"} → ${row.destination_account_name || "-"}`
                  : row.account_name || "-"}</td>
                <td><span className={`finance-type finance-type-${row.transaction_type}`}>{row.transaction_type === "income" ? "Pemasukan" : row.transaction_type === "expense" ? "Pengeluaran" : "Transfer"}</span></td>
                <td className="finance-amount">{formatIdr(row.amount)}</td>
              </tr>)}</tbody>
            </table></div>}
        {report === "cash_flow" && !cashResult.error && <p className="finance-muted">Menampilkan hingga 8 transaksi tercatat terakhir pada periode yang dipilih.</p>}
        {report === "cash_flow" && <Link href="/finance/transactions">Lihat semua transaksi</Link>}
      </section>

      <section className="finance-panel">
        <h2>Arsip laporan final</h2>
        {archiveError || !archivedReports
          ? <div className="finance-notice" role="alert">
            <p>{archiveError?.code === "42P01" || archiveError?.code === "PGRST205"
              ? "Struktur arsip snapshot belum tersedia pada database. Pengelola perlu memeriksa rekonsiliasi dan penerapan migrasi snapshot; data arsip tidak ditampilkan."
              : "Arsip snapshot laporan gagal dimuat. Data arsip belum tersedia; ringkasan dan grafik di atas tetap ditampilkan."}</p>
            <Link href="/finance/reports">Coba lagi</Link>
          </div>
          : !archivedReports.length ? <div className="finance-empty">Belum ada snapshot laporan yang difinalisasi.</div>
          : <div className="finance-table-wrap"><table className="finance-table">
            <thead><tr><th>Nomor laporan</th><th>Jenis</th><th>Periode</th><th>Versi terbaru</th><th>Difinalisasi</th><th>Aksi</th></tr></thead>
            <tbody>{archivedReports.map((item) => {
              const latest = archivedVersions.find((version) => version.report_id === item.id && version.version_number === item.latest_version);
              return <tr key={item.id}>
                <td>{item.report_number}</td>
                <td>{reportNames[item.report_type] ?? item.report_type}</td>
                <td>{formatFinanceDate(item.period_start)} – {formatFinanceDate(item.period_end)}</td>
                <td>v{item.latest_version}</td>
                <td>{formatFinanceDate(item.finalized_at.slice(0, 10))}</td>
                <td>{latest ? <Link href={`/finance/reports/${item.id}/${latest.id}`}>Lihat versi</Link> : "Versi tidak tersedia"}</td>
              </tr>;
            })}</tbody>
          </table></div>}
      </section>

      <footer className="finance-muted">Sumber data: transaksi posted BABE AGENCY · Mata uang: IDR · Invoice dan pembayaran invoice belum dihubungkan otomatis dengan ledger.</footer>
    </div>
  </FinanceWorkspace>;
}
