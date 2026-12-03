import Link from "next/link";
import { redirect } from "next/navigation";
import { postFinanceTransaction, voidFinanceTransaction } from "@/app/actions/finance-actions";
import { FinanceError, FinanceWorkspace } from "@/components/finance/finance-workspace";
import { FinanceTransactionDrawer } from "@/components/finance/finance-transaction-drawer";
import { formatFinanceDate, formatIdr, getFinancePageContext, jakartaToday, logFinanceDatabaseError, pageRange } from "@/lib/finance";
import { combineTransactionFilterGroups, transactionSearchFilter } from "@/lib/finance-transactions";

type Params = Record<string, string | string[] | undefined>;
type Transaction = {
  id: string;
  transaction_number: string;
  transaction_type: "income" | "expense" | "transfer";
  transaction_date: string;
  description: string;
  amount: string;
  account_id: string;
  destination_account_id: string | null;
  category_id: string | null;
  client_id: string | null;
  reference_number: string | null;
  status: string;
};
type Option = { id: string; name: string; status?: string };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function param(value: string | string[] | undefined) {
  return typeof value === "string" ? value : "";
}

function pageUrl(params: Params, page: number) {
  const search = new URLSearchParams();
  for (const key of ["q", "type", "account", "category", "client", "status", "from", "to", "sort", "direction"]) {
    const value = param(params[key]);
    if (value) search.set(key, value);
  }
  search.set("page", String(page));
  return `/finance/transactions?${search}`;
}

function queryUrl(params: Params) {
  const search = new URLSearchParams();
  for (const key of ["q", "type", "account", "category", "client", "status", "from", "to", "sort", "direction"]) {
    const value = param(params[key]);
    if (value) search.set(key, value);
  }
  return search.toString();
}

function clearFilterUrl(params: Params, key: string) {
  const search = new URLSearchParams(queryUrl(params));
  search.delete(key);
  return `/finance/transactions${search.size ? `?${search}` : ""}`;
}

function transactionType(type: Transaction["transaction_type"]) {
  return type === "income" ? "Pemasukan" : type === "expense" ? "Pengeluaran" : "Transfer";
}

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const [context, params] = await Promise.all([getFinancePageContext(["finance.read", "finance.transaction.write"]), searchParams]);
  if (context?.status !== "authorized") {
    return <FinanceWorkspace context={context} title="Transaksi" section="Studio Finance / Transactions" description="Catat dan telusuri transaksi keuangan aktual." />;
  }
  const canWrite = context.permissions.includes("finance.transaction.write");
  const canRead = context.permissions.includes("finance.read");
  const canEditDraft = context.permissions.includes("finance.transaction.edit_draft");
  const canPost = context.permissions.includes("finance.transaction.post");
  const canVoid = context.permissions.includes("finance.transaction.void");
  const pageSize = 25;
  const pageParam = Number(param(params.page));
  const requestedPage = Number.isSafeInteger(pageParam) && pageParam > 0 ? Math.min(pageParam, 100_000) : 1;
  const { from: start, to: end } = pageRange(requestedPage, pageSize);
  const rawSearch = param(params.q).trim().slice(0, 100);
  const filterType = ["income", "expense", "transfer"].includes(param(params.type)) ? param(params.type) : "";
  const filterAccount = uuid.test(param(params.account)) ? param(params.account) : "";
  const filterCategory = uuid.test(param(params.category)) ? param(params.category) : "";
  const filterClient = uuid.test(param(params.client)) ? param(params.client) : "";
  const filterStatus = ["draft", "posted", "voided"].includes(param(params.status)) ? param(params.status) : "";
  const parseDate = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
    const date = new Date(`${value}T12:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : "";
  };
  const rawDateFrom = param(params.from);
  const rawDateTo = param(params.to);
  const dateFrom = rawDateFrom ? parseDate(rawDateFrom) : "";
  const dateTo = rawDateTo ? parseDate(rawDateTo) : "";
  const today = jakartaToday();
  const summaryFrom = dateFrom || "0001-01-01";
  const summaryTo = dateTo || (dateFrom && dateFrom > today ? dateFrom : today);
  const sortColumn = ["transaction_date", "amount", "transaction_type", "transaction_number", "description"].includes(param(params.sort)) ? param(params.sort) : "transaction_date";
  const ascending = param(params.direction) ? param(params.direction) === "asc" : sortColumn === "description";

  if ((rawDateFrom && !dateFrom) || (rawDateTo && !dateTo) || (dateFrom && dateTo && dateFrom > dateTo)) {
    return <FinanceWorkspace context={context} title="Transaksi" section="Studio Finance / Transactions" description="Catat dan telusuri transaksi keuangan aktual.">
      <FinanceError message="Rentang tanggal transaksi tidak valid. Periksa tanggal yang dipilih." href="/finance/transactions" />
    </FinanceWorkspace>;
  }

  let listQuery = context.supabase.from("finance_transactions")
    .select("id,transaction_number,transaction_type,transaction_date,description,amount,account_id,destination_account_id,category_id,client_id,reference_number,status", { count: "exact" })
    .order(sortColumn, { ascending, nullsFirst: false })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(start, end);
  if (filterType) listQuery = listQuery.eq("transaction_type", filterType);
  if (filterCategory) listQuery = listQuery.eq("category_id", filterCategory);
  if (filterClient) listQuery = listQuery.eq("client_id", filterClient);
  if (filterStatus) listQuery = listQuery.eq("status", filterStatus);
  if (dateFrom) listQuery = listQuery.gte("transaction_date", dateFrom);
  if (dateTo) listQuery = listQuery.lte("transaction_date", dateTo);
  const orGroups = [
    ...(filterAccount ? [`account_id.eq.${filterAccount},destination_account_id.eq.${filterAccount}`] : []),
    ...(rawSearch ? [[transactionSearchFilter(rawSearch), ...(uuid.test(rawSearch) ? [`id.eq.${rawSearch}`] : [])].join(",")] : []),
  ];
  if (orGroups.length) listQuery = listQuery.or(combineTransactionFilterGroups(orGroups));

  const [listResult, accountResult, categoryResult, clientResult, summaryResult] = await Promise.all([
    canRead ? listQuery : Promise.resolve({ data: [], count: 0, error: null }),
    context.supabase.from("finance_accounts").select("id,name,status").order("name"),
    context.supabase.from("finance_categories").select("id,name,category_type,status").order("name"),
    context.supabase.from("clients").select("id,brand_name,status").order("brand_name"),
    canRead ? context.supabase.rpc("get_finance_transaction_summary", { p_start: summaryFrom, p_end: summaryTo }) : Promise.resolve({ data: null, error: null }),
  ]);
  const firstError = listResult.error ?? accountResult.error ?? categoryResult.error ?? clientResult.error;
  if (firstError) {
    const operation = listResult.error ? "transaction_list"
      : accountResult.error ? "transaction_accounts"
        : categoryResult.error ? "transaction_categories"
          : summaryResult.error ? "transaction_summary" : "transaction_clients";
    logFinanceDatabaseError(operation, firstError);
    return <FinanceWorkspace context={context} title="Transaksi" section="Studio Finance / Transactions" description="Catat dan telusuri transaksi keuangan aktual.">
      <FinanceError message="Transaksi atau data pendukung gagal dimuat. Data tidak ditampilkan sebagai kosong." href="/finance/transactions" />
    </FinanceWorkspace>;
  }

  if (summaryResult.error) logFinanceDatabaseError("transaction_summary", summaryResult.error);

  const transactions = (listResult.data ?? []) as Transaction[];
  const accounts = (accountResult.data ?? []) as Option[];
  const categories = (categoryResult.data ?? []) as (Option & { category_type: string })[];
  const clients = (clientResult.data ?? []) as (Option & { brand_name: string })[];
  const activeAccounts = accounts.filter((account) => account.status === "active");
  const activeCategories = categories.filter((category) => category.status === "active");
  const activeClients = clients.filter((client) => client.status === "active");
  const summary = summaryResult.error
    ? null
    : summaryResult.data as { income: string; expenses: string; net: string; transaction_count: number } | null;
  const accountNames = new Map(accounts.map((account) => [account.id, account.name]));
  const categoryNames = new Map(categories.map((category) => [category.id, category.name]));
  const clientNames = new Map(clients.map((client) => [client.id, client.brand_name]));
  const rowCount = listResult.count ?? 0;
  const pageCount = Math.max(1, Math.ceil(rowCount / pageSize));
  const currentPage = Math.min(requestedPage, pageCount);
  if (requestedPage > pageCount) redirect(pageUrl(params, pageCount));
  const hasFilters = Boolean(rawSearch || filterType || filterAccount || filterCategory || filterClient || filterStatus || dateFrom || dateTo);
  const exportParams = new URLSearchParams(queryUrl(params));
  exportParams.set("sort", sortColumn);
  exportParams.set("direction", ascending ? "asc" : "desc");
  const exportQuery = exportParams.toString();

  return <FinanceWorkspace context={context} title="Transaksi" section="Studio Finance / Transactions" description="Satu ledger untuk pemasukan, pengeluaran, dan transfer antarakun. Catat transaksi yang benar-benar sudah terjadi." hidePageHeading>
    <div className="finance-stack">
      {typeof params.error === "string" && <div className="finance-notice" role="alert">{params.error}</div>}
      {params.saved === "1" && <div className="finance-notice" role="status">Transaksi berhasil disimpan.</div>}
      {canRead && !summary && <div className="finance-notice" role="status">Ringkasan periode belum tersedia. Daftar transaksi tetap dapat digunakan.</div>}

      <header className="finance-transactions-heading">
        <div>
          <p className="finance-breadcrumb">BABE STUDIO / Keuangan / Transaksi</p>
          <h2>Transaksi</h2>
          <p>Kelola seluruh pemasukan, pengeluaran, dan transfer keuangan BABE AGENCY dalam satu tempat.</p>
        </div>
        {canWrite && (activeAccounts.length
          ? <FinanceTransactionDrawer accounts={activeAccounts} categories={activeCategories} clients={activeClients} canPost={canPost} today={today} />
          : <Link className="finance-button finance-button-primary" href="/finance/accounts">Tambah akun keuangan</Link>)}
      </header>

      {canRead && summary && <section className="finance-transaction-summary" aria-label="Ringkasan transaksi">
        <div><span>Total pemasukan</span><strong className="finance-kpi-positive-text">{formatIdr(summary.income)}</strong></div>
        <div><span>Total pengeluaran</span><strong className="finance-kpi-negative-text">{formatIdr(summary.expenses)}</strong></div>
        <div><span>Arus kas bersih</span><strong>{formatIdr(summary.net)}</strong></div>
        <div><span>Transaksi tercatat</span><strong>{summary.transaction_count}</strong></div>
        <small>{dateFrom || dateTo ? `${formatFinanceDate(summaryFrom)} sampai ${formatFinanceDate(summaryTo)}` : `Seluruh periode hingga ${formatFinanceDate(summaryTo)}`}. Transaksi posted. Transfer internal tidak masuk total pemasukan atau pengeluaran.</small>
      </section>}

      {canRead && <form className="finance-transaction-toolbar" method="get" aria-label="Filter transaksi">
        <label className="finance-transaction-search">Cari transaksi<input className="finance-input" type="search" name="q" defaultValue={rawSearch} maxLength={100} placeholder="Deskripsi, nomor, referensi" /></label>
        <label>Jenis<select className="finance-input" name="type" defaultValue={filterType}><option value="">Semua jenis</option><option value="income">Pemasukan</option><option value="expense">Pengeluaran</option><option value="transfer">Transfer</option></select></label>
        <label>Dari<input className="finance-input" type="date" name="from" defaultValue={dateFrom} /></label>
        <label>Sampai<input className="finance-input" type="date" name="to" defaultValue={dateTo} /></label>
        <details className="finance-advanced-filters" open={Boolean(filterAccount || filterCategory || filterClient || filterStatus)}>
          <summary>Filter lanjutan{[filterAccount, filterCategory, filterClient, filterStatus].filter(Boolean).length ? ` (${[filterAccount, filterCategory, filterClient, filterStatus].filter(Boolean).length})` : ""}</summary>
          <div className="finance-advanced-filter-panel">
            <label>Akun<select className="finance-input" name="account" defaultValue={filterAccount}><option value="">Semua akun</option>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
            <label>Kategori<select className="finance-input" name="category" defaultValue={filterCategory}><option value="">Semua kategori</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
            <label>Client<select className="finance-input" name="client" defaultValue={filterClient}><option value="">Semua client</option>{clients.map((client) => <option key={client.id} value={client.id}>{client.brand_name}</option>)}</select></label>
            <label>Status<select className="finance-input" name="status" defaultValue={filterStatus}><option value="">Semua status</option><option value="posted">Tercatat</option><option value="draft">Draft</option><option value="voided">Dibatalkan</option></select></label>
          </div>
        </details>
        <label>Urutkan<select className="finance-input" name="sort" defaultValue={sortColumn}><option value="transaction_date">Tanggal</option><option value="amount">Jumlah</option><option value="description">Deskripsi</option><option value="transaction_number">Nomor</option></select></label>
        <label>Arah<select className="finance-input" name="direction" defaultValue={ascending ? "asc" : "desc"}><option value="desc">{sortColumn === "description" || sortColumn === "transaction_number" ? "Z–A / terbaru" : "Terbaru / terbesar"}</option><option value="asc">{sortColumn === "description" || sortColumn === "transaction_number" ? "A–Z / terlama" : "Terlama / terkecil"}</option></select></label>
        <button className="finance-button finance-button-primary" type="submit">Terapkan</button>
        {hasFilters && <Link className="finance-filter-reset" href="/finance/transactions">Reset filter</Link>}
      </form>}

      {canRead && hasFilters && <nav className="finance-active-filters" aria-label="Filter aktif">
        <span>Filter aktif:</span>
        {rawSearch && <Link href={clearFilterUrl(params, "q")}>Pencarian “{rawSearch}” ×</Link>}
        {filterType && <Link href={clearFilterUrl(params, "type")}>Jenis: {transactionType(filterType as Transaction["transaction_type"])} ×</Link>}
        {filterAccount && <Link href={clearFilterUrl(params, "account")}>Akun: {accountNames.get(filterAccount) ?? "Terpilih"} ×</Link>}
        {filterCategory && <Link href={clearFilterUrl(params, "category")}>Kategori: {categoryNames.get(filterCategory) ?? "Terpilih"} ×</Link>}
        {filterClient && <Link href={clearFilterUrl(params, "client")}>Client: {clientNames.get(filterClient) ?? "Terpilih"} ×</Link>}
        {filterStatus && <Link href={clearFilterUrl(params, "status")}>Status: {filterStatus} ×</Link>}
        {dateFrom && <Link href={clearFilterUrl(params, "from")}>Dari: {formatFinanceDate(dateFrom)} ×</Link>}
        {dateTo && <Link href={clearFilterUrl(params, "to")}>Sampai: {formatFinanceDate(dateTo)} ×</Link>}
      </nav>}

      {canRead && <section className="finance-panel finance-transaction-list">
        <div className="finance-transaction-list-heading">
          <h2>Semua transaksi <span className="finance-muted">({rowCount})</span></h2>
          {context.permissions.includes("finance.report.export") && <a className="finance-link-button" href={`/api/finance/transactions/export${exportQuery ? `?${exportQuery}` : ""}`}>Unduh CSV</a>}
        </div>
        {transactions.length === 0
          ? <div className="finance-empty">
              <strong>{hasFilters ? "Tidak ada transaksi yang cocok dengan filter ini." : "Belum ada transaksi"}</strong>
              <p>{hasFilters ? "Ubah atau hapus filter untuk melihat data lain." : "Semua pemasukan, pengeluaran, dan transfer agensi akan tercatat dan dikelola di sini."}</p>
              {hasFilters ? <Link href="/finance/transactions">Reset filter</Link> : canWrite && activeAccounts.length > 0 ? <span>Gunakan tombol Tambah transaksi untuk memulai.</span> : null}
            </div>
          : <>
            <div className="finance-table-wrap finance-desktop-transactions"><table className="finance-table finance-transaction-table">
              <caption className="visually-hidden">Daftar transaksi keuangan</caption>
              <thead><tr><th scope="col">Tanggal</th><th scope="col">Deskripsi</th><th scope="col">Jenis</th><th scope="col">Client</th><th scope="col">Akun</th><th scope="col">Kategori</th><th scope="col" className="finance-amount">Jumlah</th><th scope="col">Status</th><th scope="col">Aksi</th></tr></thead>
              <tbody>{transactions.map((transaction) => <tr key={transaction.id}>
                <td>{formatFinanceDate(transaction.transaction_date)}</td>
                <td><Link href={`/finance/transactions/${transaction.id}`}>{transaction.description}</Link><small>{transaction.transaction_number}{transaction.reference_number ? ` · Ref ${transaction.reference_number}` : ""}</small></td>
                <td><span className={`finance-type finance-type-${transaction.transaction_type}`}>{transactionType(transaction.transaction_type)}</span></td>
                <td>{clientNames.get(transaction.client_id ?? "") ?? "-"}</td>
                <td>{transaction.transaction_type === "transfer" ? `${accountNames.get(transaction.account_id) ?? "-"} → ${accountNames.get(transaction.destination_account_id ?? "") ?? "-"}` : accountNames.get(transaction.account_id) ?? "-"}</td>
                <td>{categoryNames.get(transaction.category_id ?? "") ?? (transaction.transaction_type === "transfer" ? "Transfer internal" : "-")}</td>
                <td className={`finance-transaction-amount finance-transaction-amount-${transaction.transaction_type}`}>{transaction.transaction_type === "expense" ? "−" : transaction.transaction_type === "income" ? "+" : ""}{formatIdr(transaction.amount)}</td>
                <td>{transaction.status === "posted" ? "Tercatat" : transaction.status === "draft" ? "Draft" : "Dibatalkan"}</td>
                <td>{transaction.status === "draft" && canPost
                  ? <form action={postFinanceTransaction}><input type="hidden" name="id" value={transaction.id} /><button className="finance-row-action" type="submit">Posting</button></form>
                  : transaction.status === "posted" && canVoid
                    ? <details><summary className="finance-row-action">Batalkan</summary><form action={voidFinanceTransaction}><input type="hidden" name="id" value={transaction.id} /><label>Alasan<input name="reason" minLength={3} maxLength={1000} required /></label><button className="finance-button" type="submit">Batalkan transaksi</button></form></details>
                    : transaction.status === "draft" && canEditDraft ? <Link className="finance-row-action" href={`/finance/transactions/${transaction.id}`}>Edit draft</Link> : <Link className="finance-row-action" href={`/finance/transactions/${transaction.id}`}>Detail</Link>}</td>
              </tr>)}</tbody>
            </table></div>
            <div className="finance-mobile-transactions">
              {transactions.map((transaction) => <article className="finance-transaction-card" key={transaction.id}>
                <header><span className={`finance-type finance-type-${transaction.transaction_type}`}>{transactionType(transaction.transaction_type)}</span><strong className={`finance-transaction-amount-${transaction.transaction_type}`}>{transaction.transaction_type === "expense" ? "−" : transaction.transaction_type === "income" ? "+" : ""}{formatIdr(transaction.amount)}</strong></header>
                <Link href={`/finance/transactions/${transaction.id}`}>{transaction.description}</Link>
                <p className="finance-muted">{transaction.transaction_number} · {formatFinanceDate(transaction.transaction_date)}</p>
                <p>{transaction.transaction_type === "transfer" ? `${accountNames.get(transaction.account_id) ?? "-"} → ${accountNames.get(transaction.destination_account_id ?? "") ?? "-"}` : accountNames.get(transaction.account_id) ?? "-"}</p>
                <p className="finance-muted">{categoryNames.get(transaction.category_id ?? "") ?? "Tanpa kategori"}{transaction.client_id ? ` · ${clientNames.get(transaction.client_id) ?? ""}` : ""} · {transaction.status === "posted" ? "Tercatat" : transaction.status === "draft" ? "Draft" : "Dibatalkan"}</p>
              </article>)}
            </div>
          </>}
        {rowCount > pageSize && <nav className="finance-pagination" aria-label="Halaman transaksi">
          <span>Halaman {currentPage} dari {pageCount}</span>
          <span className="finance-actions">{currentPage > 1 && <Link href={pageUrl(params, currentPage - 1)}>Sebelumnya</Link>}{currentPage < pageCount && <Link href={pageUrl(params, currentPage + 1)}>Berikutnya</Link>}</span>
        </nav>}
      </section>}
      {!canRead && canWrite && <section className="finance-panel"><p>Anda dapat mencatat transaksi, tetapi tidak memiliki kapabilitas untuk melihat riwayat.</p></section>}
    </div>
  </FinanceWorkspace>;
}
