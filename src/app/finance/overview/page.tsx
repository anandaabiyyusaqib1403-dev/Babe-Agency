import Link from "next/link";
import { FinanceError, FinanceWorkspace } from "@/components/finance/finance-workspace";
import { formatFinanceDate, formatIdr, getFinancePageContext, jakartaToday } from "@/lib/finance";

type Params = Record<string, string | string[] | undefined>;
type Breakdown = { label: string; amount: string };
type Trend = { date: string; income: string; expenses: string; net: string };
type Balance = { id: string; name: string; account_type: string; currency: string; current_balance: string };
type Recent = {
  id: string;
  transaction_number: string;
  transaction_date: string;
  description: string;
  transaction_type: "income" | "expense" | "transfer";
  amount: string;
  account_name: string | null;
  destination_account_name: string | null;
  category_name: string | null;
  client_name: string | null;
};
type Overview = {
  total_balance: string;
  active_account_count: number;
  income: string;
  expenses: string;
  net: string;
  income_by_category: Breakdown[];
  expenses_by_category: Breakdown[];
  income_by_client: Breakdown[];
  trend: Trend[];
  balances: Balance[];
  recent: Recent[];
  negative_balances: { name: string; balance: string }[];
};

function validDate(value: string | string[] | undefined, fallback: string) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : fallback;
}

function BreakdownList({ rows, total }: { rows: Breakdown[]; total: string }) {
  const maxAmount = Math.max(1, ...rows.map((row) => Number(row.amount)));
  const totalAmount = Math.max(1, Number(total));
  if (!rows.length) return <div className="finance-empty">Belum ada transaksi pada periode ini.</div>;
  return <div className="finance-breakdown">{rows.map((row) => <div className="finance-breakdown-row" key={row.label}>
    <span>{row.label}</span>
    <span className="finance-breakdown-track"><span style={{ width: `${Math.max(1, Number(row.amount) / maxAmount * 100)}%` }} /></span>
    <strong>{formatIdr(row.amount)} <small>{(Number(row.amount) / totalAmount * 100).toFixed(1)}%</small></strong>
  </div>)}</div>;
}

const accountLabels: Record<string, string> = { cash: "Kas", bank: "Bank", e_wallet: "E-wallet", other: "Lainnya" };

export default async function FinanceOverviewPage({ searchParams }: { searchParams: Promise<Params> }) {
  const [context, params] = await Promise.all([getFinancePageContext("finance.read"), searchParams]);
  if (context?.status !== "authorized") {
    return <FinanceWorkspace context={context} title="Finance Overview" section="Studio Finance / Finance Overview" description="Ringkasan saldo dan aktivitas keuangan aktual." />;
  }
  const today = jakartaToday();
  const from = validDate(params.from, `${today.slice(0, 8)}01`);
  const to = validDate(params.to, today);
  const bucket = typeof params.bucket === "string" && ["day", "week", "month"].includes(params.bucket) ? params.bucket : "day";
  const { data, error } = await context.supabase.rpc("get_finance_overview", { p_start: from, p_end: to, p_bucket: bucket });
  if (error || !data) {
    console.error("[finance] overview query failed", { code: error?.code });
    return <FinanceWorkspace context={context} title="Finance Overview" section="Studio Finance / Finance Overview" description="Ringkasan saldo dan aktivitas keuangan aktual.">
      <FinanceError message="Ringkasan keuangan gagal dimuat. Data tidak ditampilkan sebagai kosong." href="/finance/overview" />
    </FinanceWorkspace>;
  }
  const overview = data as Overview;
  const maxFlow = Math.max(1, ...overview.trend.map((row) => Math.max(Number(row.income), Number(row.expenses))));

  return <FinanceWorkspace context={context} title="Finance Overview" section="Studio Finance / Finance Overview" description="Monitor financial health, cash balances, and studio financial activity.">
    <div className="finance-stack">
      <form className="finance-panel finance-period" method="get" aria-label="Periode ringkasan">
        <label>Dari tanggal<input className="finance-input" type="date" name="from" defaultValue={from} required /></label>
        <label>Sampai tanggal<input className="finance-input" type="date" name="to" defaultValue={to} required /></label>
        <label>Agregasi<select className="finance-input" name="bucket" defaultValue={bucket}><option value="day">Harian</option><option value="week">Mingguan</option><option value="month">Bulanan</option></select></label>
        <button className="finance-button finance-button-primary" type="submit">Perbarui</button>
        <a className="finance-link-button" href={`/finance/overview?from=${today.slice(0, 8)}01&to=${today}`}>Bulan ini</a>
        <a className="finance-link-button" href="/finance/reports">Laporan keuangan</a>
      </form>

      <section className="finance-kpis" aria-label="Indikator keuangan">
        {[
          ["Total saldo aktif", formatIdr(overview.total_balance), ""],
          ["Total pemasukan", formatIdr(overview.income), "finance-kpi-positive"],
          ["Total pengeluaran", formatIdr(overview.expenses), "finance-kpi-negative"],
          ["Arus kas bersih", formatIdr(overview.net), ""],
          ["Total akun aktif", String(overview.active_account_count), ""],
        ].map(([label, amount, tone]) => <article className={`finance-kpi ${tone}`} key={label}>
          <span>{label}</span><strong>{amount}</strong>
        </article>)}
      </section>

      <div className="finance-grid-two">
        <section className="finance-panel">
          <h2>Ikhtisar arus kas</h2>
          {overview.trend.length === 0 ? <div className="finance-empty">Belum ada transaksi pada periode ini.</div>
            : <div className="finance-chart">{overview.trend.map((row) => <div className="finance-chart-row" key={row.date}>
                <span>{formatFinanceDate(row.date)}</span>
                <span className="finance-chart-bars" aria-label={`Pemasukan ${formatIdr(row.income)}, pengeluaran ${formatIdr(row.expenses)}`}>
                  <span className="finance-chart-bar" style={{ width: `${Math.max(1, Number(row.income) / maxFlow * 100)}%` }} />
                  <span className="finance-chart-bar finance-chart-bar-expense" style={{ width: `${Math.max(1, Number(row.expenses) / maxFlow * 100)}%` }} />
                </span>
                <strong>{formatIdr(row.net)}</strong>
              </div>)}</div>}
        </section>
        <section className="finance-panel">
          <h2>Saldo akun</h2>
          {overview.balances.length === 0 ? <div className="finance-empty">Belum ada akun keuangan. <Link href="/finance/accounts">Tambahkan akun</Link> untuk mulai mencatat transaksi.</div>
            : <div className="finance-table-wrap"><table className="finance-table">
                <thead><tr><th scope="col">Akun</th><th scope="col">Jenis</th><th scope="col" className="finance-amount">Saldo saat ini</th></tr></thead>
                <tbody>{overview.balances.map((account) => <tr key={account.id}>
                  <td><Link href={`/finance/transactions?account=${account.id}`}>{account.name}</Link></td>
                  <td>{accountLabels[account.account_type] ?? account.account_type}</td>
                  <td>{formatIdr(account.current_balance)}</td>
                </tr>)}</tbody>
              </table></div>}
        </section>
      </div>

      <div className="finance-grid-two">
        <section className="finance-panel"><h2>Pengeluaran berdasarkan kategori</h2><BreakdownList rows={overview.expenses_by_category} total={overview.expenses} /></section>
        <section className="finance-panel"><h2>Pemasukan berdasarkan kategori</h2><BreakdownList rows={overview.income_by_category} total={overview.income} /></section>
      </div>

      <div className="finance-grid-two">
        <section className="finance-panel"><h2>Pemasukan berdasarkan client</h2><BreakdownList rows={overview.income_by_client} total={overview.income} /></section>
        <section className="finance-panel">
          <h2>Perhatian keuangan</h2>
          {overview.negative_balances.length
            ? <ul>{overview.negative_balances.map((account) => <li key={account.name}>{account.name}: saldo negatif {formatIdr(account.balance)}</li>)}</ul>
            : <p className="finance-muted">Tidak ada saldo negatif pada akun aktif.</p>}
        </section>
      </div>

      <section className="finance-panel">
        <h2>Transaksi terbaru</h2>
        {overview.recent.length === 0 ? <div className="finance-empty">Belum ada transaksi pada periode ini.</div>
          : <div className="finance-table-wrap"><table className="finance-table">
              <thead><tr><th scope="col">Tanggal</th><th scope="col">Deskripsi</th><th scope="col">Jenis / kategori</th><th scope="col">Client</th><th scope="col">Akun</th><th scope="col" className="finance-amount">Jumlah</th></tr></thead>
              <tbody>{overview.recent.map((transaction) => <tr key={transaction.id}>
                <td>{formatFinanceDate(transaction.transaction_date)}</td>
                <td><Link href={`/finance/transactions/${transaction.id}`}>{transaction.description}</Link><br /><span className="finance-muted">{transaction.transaction_number}</span></td>
                <td>{transaction.transaction_type === "income" ? "Pemasukan" : transaction.transaction_type === "expense" ? "Pengeluaran" : "Transfer"}<br /><span className="finance-muted">{transaction.category_name ?? "-"}</span></td>
                <td>{transaction.client_name ?? "-"}</td>
                <td>{transaction.transaction_type === "transfer"
                  ? `${transaction.account_name ?? "-"} → ${transaction.destination_account_name ?? "-"}`
                  : transaction.account_name ?? "-"}</td>
                <td>{formatIdr(transaction.amount)}</td>
              </tr>)}</tbody>
            </table></div>}
      </section>
    </div>
  </FinanceWorkspace>;
}
