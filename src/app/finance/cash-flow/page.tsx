import Link from "next/link";
import { FinanceError, FinanceWorkspace } from "@/components/finance/finance-workspace";
import { FinanceEmptyState } from "@/components/finance/finance-empty-state";
import { formatFinanceDate, getFinancePageContext, jakartaToday, logFinanceDatabaseError } from "@/lib/finance";
import { formatIdr, formatMinorUnits, toMinorUnits } from "@/lib/finance-format";
import {
  calculateCashFlowBreakdown,
  calculateRunningBalances,
  paginateCashFlowRows,
  type CashFlowBreakdownRow,
  type CashFlowLedgerRecord,
} from "@/lib/cash-flow";

type Params = Record<string, string | string[] | undefined>;
type FlowRecord = CashFlowLedgerRecord;
type FlowData = {
  opening_balance: string;
  opening_balance_added: string;
  inflow: string;
  outflow: string;
  net: string;
  closing_balance: string;
  trend: { date: string; inflow: string; outflow: string; net: string }[];
  ledger: FlowRecord[];
};

function dateParam(value: string | string[] | undefined, fallback: string) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return fallback;
  const parsed = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : fallback;
}

function CashFlowBreakdown({ title, rows }: { title: string; rows: CashFlowBreakdownRow[] }) {
  if (!rows.length) return <section className="finance-panel"><h2>{title}</h2><div className="finance-empty">Belum ada transaksi pada periode ini.</div></section>;
  const maximum = rows[0].amount;
  return <section className="finance-panel">
    <h2>{title}</h2>
    <div className="finance-breakdown">{rows.map((row) => {
      const width = maximum === BigInt(0) ? 0 : Number(row.amount * BigInt(100) / maximum);
      const percentage = `${row.percentageTenths / BigInt(10)}.${row.percentageTenths % BigInt(10)}%`;
      return <div className="finance-breakdown-row" key={row.label}>
        <span>{row.label}</span>
        <span className="finance-breakdown-track"><span style={{ width: `${width}%` }} /></span>
        <strong>{formatMinorUnits(row.amount)} <small>{percentage}</small></strong>
      </div>;
    })}</div>
  </section>;
}

export default async function CashFlowPage({ searchParams }: { searchParams: Promise<Params> }) {
  const [context, params] = await Promise.all([getFinancePageContext("finance.read"), searchParams]);
  if (context?.status !== "authorized") {
    return <FinanceWorkspace context={context} title="Cash Flow" section="Studio Finance / Cash Flow" description="Analisis arus kas berdasarkan transaksi aktual." />;
  }

  const today = jakartaToday();
  const firstDay = `${today.slice(0, 8)}01`;
  const from = dateParam(params.from, firstDay);
  const to = dateParam(params.to, today);
  const accountId = typeof params.account === "string" ? params.account : "";
  const categoryId = typeof params.category === "string" ? params.category : "";
  const clientId = typeof params.client === "string" ? params.client : "";
  const pageNumber = typeof params.page === "string" && /^\d+$/.test(params.page) ? Number(params.page) : 1;
  const type = typeof params.type === "string" && ["income", "expense", "transfer"].includes(params.type) ? params.type : "";
  const bucket = typeof params.bucket === "string" && ["day", "week", "month"].includes(params.bucket) ? params.bucket : "day";
  const suppliedDates = [params.from, params.to].filter((value): value is string => typeof value === "string");
  const suppliedIds = [accountId, categoryId, clientId].filter(Boolean);
  const validUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (suppliedDates.some((value, index) => dateParam(value, "") !== value)
    || from > to
    || suppliedIds.some((value) => !validUuid.test(value))
    || (typeof params.type === "string" && params.type !== "" && !["income", "expense", "transfer"].includes(params.type))
    || (typeof params.bucket === "string" && !["day", "week", "month"].includes(params.bucket))) {
    return <FinanceWorkspace context={context} title="Arus Kas" section="Studio Finance / Cash Flow" description="Analisis pergerakan uang masuk dan keluar dari seluruh akun BABE AGENCY.">
      <FinanceError message="Filter arus kas tidak valid. Periksa tanggal, akun, kategori, client, dan agregasi." href="/finance/cash-flow" />
    </FinanceWorkspace>;
  }

  const [flowResult, accountsResult, categoriesResult, clientsResult] = await Promise.all([
    context.supabase.rpc("get_finance_cash_flow", {
      p_start: from,
      p_end: to,
      p_account_id: accountId || null,
      p_category_id: categoryId || null,
      p_client_id: clientId || null,
      p_type: type || null,
      p_bucket: bucket,
    }),
    context.supabase.from("finance_accounts").select("id,name").eq("status", "active").order("name"),
    context.supabase.from("finance_categories").select("id,name,category_type").order("name"),
    context.supabase.from("clients").select("id,brand_name").order("brand_name"),
  ]);
  const queryError = flowResult.error ?? accountsResult.error ?? categoriesResult.error ?? clientsResult.error;
  if (queryError || !flowResult.data) {
    const failedQuery = flowResult.error
      ? "cash_flow_rpc"
      : accountsResult.error
        ? "accounts"
        : categoriesResult.error
          ? "categories"
          : "clients";
    if (queryError) {
      logFinanceDatabaseError(`cash_flow.${failedQuery}`, queryError);
    } else {
      console.error("[finance] cash-flow RPC returned no data", { operation: "cash_flow.rpc", category: "calculation_error" });
    }
    return <FinanceWorkspace context={context} title="Arus Kas" section="Studio Finance / Cash Flow" description="Analisis pergerakan uang masuk dan keluar dari seluruh akun BABE AGENCY.">
      <FinanceError message="Analisis arus kas gagal dimuat. Data tidak ditampilkan sebagai kosong." href="/finance/cash-flow" />
    </FinanceWorkspace>;
  }

  if (!accountsResult.data?.length) {
    return <FinanceWorkspace context={context} title="Arus Kas" section="Studio Finance / Cash Flow" description="Analisis pergerakan uang masuk dan keluar dari seluruh akun BABE AGENCY.">
      <FinanceEmptyState />
    </FinanceWorkspace>;
  }

  const flow = flowResult.data as FlowData;
  const maxFlow = Math.max(1, ...flow.trend.map((row) => Math.max(Number(row.inflow), Number(row.outflow))));
  const incomeByCategory = calculateCashFlowBreakdown(flow.ledger, "inflow", "category", toMinorUnits);
  const expenseByCategory = calculateCashFlowBreakdown(flow.ledger, "outflow", "category", toMinorUnits);
  const incomeByClient = calculateCashFlowBreakdown(flow.ledger, "inflow", "client", toMinorUnits);
  const ledger = paginateCashFlowRows(calculateRunningBalances(flow.opening_balance, flow.ledger, toMinorUnits), pageNumber);
  const hasFilters = Boolean(accountId || categoryId || clientId || type);
  const paramsForPage = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string" && key !== "page") paramsForPage.set(key, value);
  }
  const previousPage = new URLSearchParams(paramsForPage);
  previousPage.set("page", String(Math.max(1, ledger.page - 1)));
  const nextPage = new URLSearchParams(paramsForPage);
  nextPage.set("page", String(Math.min(ledger.totalPages, ledger.page + 1)));

  return <FinanceWorkspace context={context} title="Arus Kas" section="Studio Finance / Cash Flow" description="Pantau saldo awal, uang masuk, uang keluar, dan saldo akhir. Transfer internal tetap terpisah dari pemasukan dan pengeluaran.">
    <div className="finance-stack">
      <form className="finance-panel finance-filters" method="get" aria-label="Filter arus kas">
        <label>Dari tanggal<input className="finance-input" type="date" name="from" defaultValue={from} required /></label>
        <label>Sampai tanggal<input className="finance-input" type="date" name="to" defaultValue={to} required /></label>
        <label>Akun<select className="finance-input" name="account" defaultValue={accountId}><option value="">Semua akun aktif</option>{accountsResult.data?.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
        <label>Kategori<select className="finance-input" name="category" defaultValue={categoryId}><option value="">Semua kategori</option>{categoriesResult.data?.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
        <label>Client<select className="finance-input" name="client" defaultValue={clientId}><option value="">Semua client</option>{clientsResult.data?.map((row) => <option key={row.id} value={row.id}>{row.brand_name}</option>)}</select></label>
        <label>Jenis transaksi<select className="finance-input" name="type" defaultValue={type}><option value="">Semua jenis</option><option value="income">Pemasukan</option><option value="expense">Pengeluaran</option><option value="transfer">Transfer</option></select></label>
        <label>Agregasi<select className="finance-input" name="bucket" defaultValue={bucket}><option value="day">Harian</option><option value="week">Mingguan</option><option value="month">Bulanan</option></select></label>
        <button className="finance-button finance-button-primary" type="submit">Terapkan filter</button>
      </form>

      <section className="finance-kpis" aria-label="Ringkasan arus kas">
        {[
          ["Saldo awal", flow.opening_balance, ""],
          ["Kas masuk", flow.inflow, "finance-kpi-positive"],
          ["Kas keluar", flow.outflow, "finance-kpi-negative"],
          ["Arus kas bersih", flow.net, ""],
        ].map(([label, amount, tone]) => <article className={`finance-kpi ${tone}`} key={label}>
          <span>{label}</span><strong>{formatIdr(amount)}</strong>
        </article>)}
      </section>
      <section className="finance-closing-balance" aria-label="Saldo akhir periode">
        <span>Saldo akhir periode</span><strong>{formatIdr(flow.closing_balance)}</strong>
        <small>{formatFinanceDate(from)} – {formatFinanceDate(to)} · Asia/Jakarta</small>
      </section>
      {toMinorUnits(flow.opening_balance_added) !== BigInt(0) && <p className="finance-muted">Saldo awal akun yang dibuka pada periode ini: {formatIdr(flow.opening_balance_added)}. Ini adalah posisi awal akun, bukan pemasukan transaksi.</p>}

      <div className="finance-grid-two">
        <section className="finance-panel">
          <h2>Tren arus kas</h2>
          {flow.trend.length === 0 ? <div className="finance-empty">{hasFilters ? "Tidak ada aktivitas yang cocok." : "Belum ada transaksi pada periode ini."}</div>
            : <div className="finance-chart">{flow.trend.map((row) => <div className="finance-chart-row" key={row.date}>
                <span>{formatFinanceDate(row.date)}</span>
                <span className="finance-chart-bars" aria-label={`Masuk ${formatIdr(row.inflow)}, keluar ${formatIdr(row.outflow)}`}>
                  <span className="finance-chart-bar" style={{ width: `${Math.max(1, Number(row.inflow) / maxFlow * 100)}%` }} />
                  <span className="finance-chart-bar finance-chart-bar-expense" style={{ width: `${Math.max(1, Number(row.outflow) / maxFlow * 100)}%` }} />
                </span>
                <strong>{formatIdr(row.net)}</strong>
              </div>)}</div>}
          <p className="finance-muted">Hijau: kas masuk · terracotta: kas keluar. Transfer internal tidak dihitung sebagai pendapatan atau beban.</p>
        </section>
        <section className="finance-panel">
          <h2>Ringkasan periode</h2>
          <p>Periode {formatFinanceDate(from)} – {formatFinanceDate(to)}</p>
          <p>Arus kas bersih = kas masuk − kas keluar.</p>
          <p>Saldo akhir = saldo awal + saldo awal akun baru + arus kas bersih pada filter yang dipilih.</p>
          {(accountId || categoryId || clientId || type) && <p className="finance-muted">Saldo berjalan mencerminkan transaksi yang lolos filter, bukan saldo tak tersaring pada seluruh akun.</p>}
        </section>
      </div>

      <div className="finance-grid-two">
        <CashFlowBreakdown title="Pemasukan berdasarkan kategori" rows={incomeByCategory} />
        <CashFlowBreakdown title="Pengeluaran berdasarkan kategori" rows={expenseByCategory} />
      </div>
      <CashFlowBreakdown title="Pemasukan berdasarkan client" rows={incomeByClient} />

      <section className="finance-panel">
        <h2>Ledger arus kas</h2>
        {ledger.totalRows === 0 ? <div className="finance-empty">{hasFilters ? "Tidak ada aktivitas yang cocok. Ubah periode atau filter untuk melihat data lainnya." : "Belum ada transaksi pada periode ini. Arus kas akan muncul setelah pemasukan atau pengeluaran dicatat."}</div>
          : <div className="finance-table-wrap"><table className="finance-table finance-cash-flow-table">
            <thead><tr><th scope="col">Tanggal</th><th scope="col">No. transaksi</th><th scope="col">Deskripsi</th><th scope="col">Akun</th><th scope="col">Kategori</th><th scope="col">Client</th><th scope="col" className="finance-amount">Kas masuk</th><th scope="col" className="finance-amount">Kas keluar</th><th scope="col" className="finance-amount">Saldo berjalan</th></tr></thead>
            <tbody>{ledger.rows.map(({ record, balance }) => <tr key={record.id}>
              <td>{formatFinanceDate(record.transaction_date)}</td>
              <td>{record.transaction_number ?? "-"}</td>
              <td>{record.description}<br /><span className="finance-muted">{record.transaction_type === "transfer" ? "Transfer internal" : record.status === "posted" ? "Posted" : "Saldo awal"}</span></td>
              <td>{record.transaction_type === "transfer"
                ? `${record.account_name ?? "-"} → ${record.destination_account_name ?? "-"}`
                : record.account_name ?? "-"}</td>
              <td>{record.category_name ?? (record.transaction_type === "transfer" ? "Transfer internal" : record.transaction_type === "opening_balance" ? "Saldo awal (bukan pemasukan)" : "-")}</td>
              <td>{record.client_name ?? "-"}</td>
              <td className="finance-amount">{toMinorUnits(record.cash_in) !== BigInt(0) ? formatIdr(record.cash_in) : "-"}</td>
              <td className="finance-amount">{toMinorUnits(record.cash_out) !== BigInt(0) ? formatIdr(record.cash_out) : "-"}</td>
              <td className="finance-amount">{formatMinorUnits(balance)}</td>
            </tr>)}</tbody>
          </table></div>}
        {ledger.totalRows > 0 && <nav className="finance-pagination" aria-label="Halaman ledger">
          <span className="finance-muted">Halaman {ledger.page} dari {ledger.totalPages} · {ledger.totalRows} transaksi</span>
          <div className="finance-actions">
            {ledger.page > 1 && <a href={`/finance/cash-flow?${previousPage.toString()}`}>Sebelumnya</a>}
            {ledger.page < ledger.totalPages && <a href={`/finance/cash-flow?${nextPage.toString()}`}>Berikutnya</a>}
          </div>
        </nav>}
      </section>
    </div>
  </FinanceWorkspace>;
}
