import Link from "next/link";
import { notFound } from "next/navigation";
import { editFinanceDraft, postFinanceTransaction, voidFinanceTransaction } from "@/app/actions/finance-actions";
import { FinanceError, FinanceWorkspace } from "@/components/finance/finance-workspace";
import { formatFinanceDate, formatIdr, getFinancePageContext, logFinanceDatabaseError } from "@/lib/finance";

type Props = { params: Promise<{ transactionId: string }> };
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
  project_reference: string | null;
  payment_method: string | null;
  reference_number: string | null;
  notes: string;
  receipt_document_id: string | null;
  status: string;
  posted_by: string | null;
  posted_at: string | null;
  void_reason: string | null;
  voided_by: string | null;
  voided_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
};

function displayDateTime(value: string) {
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Jakarta",
  }).format(new Date(value));
}

export default async function FinanceTransactionDetailPage({ params }: Props) {
  const [{ transactionId }, context] = await Promise.all([
    params,
    getFinancePageContext([
      "finance.read",
      "finance.transaction.write",
      "finance.transaction.edit_draft",
      "finance.transaction.post",
      "finance.transaction.void",
    ]),
  ]);
  if (context?.status !== "authorized") {
    return <FinanceWorkspace context={context} title="Transaksi" section="Studio Finance / Transactions" description="Detail dan audit transaksi." />;
  }
  const { data: transaction, error } = await context.supabase.from("finance_transactions")
    .select("id,transaction_number,transaction_type,transaction_date,description,amount,account_id,destination_account_id,category_id,client_id,project_reference,payment_method,reference_number,notes,receipt_document_id,status,posted_by,posted_at,void_reason,voided_by,voided_at,created_by,created_at,updated_at")
    .eq("id", transactionId)
    .maybeSingle();
  if (error) {
    logFinanceDatabaseError("transaction_detail", error);
    return <FinanceWorkspace context={context} title="Transaksi" section="Studio Finance / Transactions" description="Detail dan audit transaksi.">
      <FinanceError message="Detail transaksi gagal dimuat." href="/finance/transactions" />
    </FinanceWorkspace>;
  }
  if (!transaction) notFound();

  const record = transaction as Transaction;
  const memberIds = [...new Set([record.created_by, record.posted_by, record.voided_by].filter((value): value is string => Boolean(value)))];
  const [accountsResult, categoryResult, clientResult, membersResult, auditsResult, receiptResult] = await Promise.all([
    context.supabase.from("finance_accounts").select("id,name,account_type,status").order("name"),
    context.supabase.from("finance_categories").select("id,name,category_type,status").order("name"),
    context.supabase.from("clients").select("id,brand_name,status").order("brand_name"),
    memberIds.length
      ? context.supabase.from("agency_members").select("id,full_name").in("id", memberIds)
      : Promise.resolve({ data: [], error: null }),
    context.supabase.from("finance_audit_logs").select("id,actor_id,action,old_values,new_values,created_at").eq("transaction_id", record.id).order("created_at"),
    record.receipt_document_id
      ? context.supabase.from("agency_documents").select("id,name,category_id,mime_type").eq("id", record.receipt_document_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  const relatedError = accountsResult.error ?? categoryResult.error ?? clientResult.error ?? membersResult.error ?? auditsResult.error ?? receiptResult.error;
  if (relatedError) {
    logFinanceDatabaseError("transaction_related_data", relatedError);
    return <FinanceWorkspace context={context} title="Transaksi" section="Studio Finance / Transactions" description="Detail dan audit transaksi.">
      <FinanceError message="Riwayat atau data terkait transaksi gagal dimuat." href={`/finance/transactions/${transactionId}`} />
    </FinanceWorkspace>;
  }
  const accountMap = new Map((accountsResult.data ?? []).map((account) => [account.id, account]));
  const categoryMap = new Map((categoryResult.data ?? []).map((category) => [category.id, category]));
  const clientMap = new Map((clientResult.data ?? []).map((client) => [client.id, client]));
  const memberMap = new Map((membersResult.data ?? []).map((member) => [member.id, member.full_name]));
  const account = accountMap.get(record.account_id);
  const destination = record.destination_account_id ? accountMap.get(record.destination_account_id) : null;
  const canVoid = context.permissions.includes("finance.transaction.void");
  const canEditDraft = context.permissions.includes("finance.transaction.edit_draft");
  const canPost = context.permissions.includes("finance.transaction.post");
  const activeAccounts = (accountsResult.data ?? []).filter((row) => row.status === "active");

  return <FinanceWorkspace context={context} title="Transaksi" section="Studio Finance / Transactions" description="Detail transaksi aktual dan riwayat perubahan.">
    <div className="finance-stack">
      <div className="finance-actions"><Link className="finance-link-button" href="/finance/transactions">Kembali ke transaksi</Link></div>
      <section className="finance-panel">
        <h2>{record.transaction_number} · {record.status === "posted" ? "Tercatat" : record.status === "draft" ? "Draft" : "Dibatalkan"}</h2>
        <div className="finance-grid-two">
          <dl>
            <dt>Tanggal</dt><dd>{formatFinanceDate(record.transaction_date)}</dd>
            <dt>Deskripsi</dt><dd>{record.description}</dd>
            <dt>Jenis</dt><dd>{record.transaction_type === "income" ? "Pemasukan" : record.transaction_type === "expense" ? "Pengeluaran" : "Transfer"}</dd>
            <dt>Jumlah</dt><dd>{formatIdr(record.amount)}</dd>
            <dt>Kategori</dt><dd>{categoryMap.get(record.category_id ?? "")?.name ?? (record.transaction_type === "transfer" ? "Transfer internal" : "-")}</dd>
            <dt>Client</dt><dd>{clientMap.get(record.client_id ?? "")?.brand_name ?? "-"}</dd>
            <dt>Project / campaign</dt><dd>{record.project_reference ?? "-"}</dd>
          </dl>
          <dl>
            <dt>Akun sumber</dt><dd>{account?.name ?? "-"}{account?.account_type ? ` · ${account.account_type}` : ""}</dd>
            <dt>Akun tujuan</dt><dd>{destination?.name ?? (record.transaction_type === "transfer" ? "-" : "Tidak berlaku")}</dd>
            <dt>Metode pembayaran</dt><dd>{record.payment_method ?? "-"}</dd>
            <dt>Nomor referensi</dt><dd>{record.reference_number ?? "-"}</dd>
            <dt>Catatan</dt><dd>{record.notes || "-"}</dd>
            <dt>Bukti transaksi</dt><dd>{receiptResult.data?.name ?? "Tidak ada lampiran"}</dd>
            <dt>Dibuat oleh</dt><dd>{memberMap.get(record.created_by) ?? "-"} · {displayDateTime(record.created_at)}</dd>
            {record.posted_at && <><dt>Diposting oleh</dt><dd>{memberMap.get(record.posted_by ?? "") ?? "-"} · {displayDateTime(record.posted_at)}</dd></>}
            <dt>Diperbarui</dt><dd>{displayDateTime(record.updated_at)}</dd>
            {record.status === "voided" && <><dt>Alasan pembatalan</dt><dd>{record.void_reason}</dd><dt>Dibatalkan oleh</dt><dd>{memberMap.get(record.voided_by ?? "") ?? "-"} · {record.voided_at ? displayDateTime(record.voided_at) : "-"}</dd></>}
          </dl>
        </div>
        {record.status === "draft" && canEditDraft && <details open>
          <summary>Edit draft</summary>
          <form action={editFinanceDraft} className="finance-form">
            <input type="hidden" name="id" value={record.id} />
            <label>Jenis transaksi<input value={record.transaction_type === "income" ? "Pemasukan" : record.transaction_type === "expense" ? "Pengeluaran" : "Transfer"} readOnly /><input type="hidden" name="transaction_type" value={record.transaction_type} /></label>
            <label>Tanggal<input type="date" name="transaction_date" defaultValue={record.transaction_date} required /></label>
            <label className="finance-wide">Deskripsi<input name="description" defaultValue={record.description} maxLength={500} required /></label>
            <label>Jumlah (Rp)<input name="amount" inputMode="decimal" defaultValue={record.amount} required /></label>
            <label>Akun sumber / transaksi<select name="account_id" defaultValue={record.account_id} required>{activeAccounts.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
            {record.transaction_type === "transfer"
              ? <><input type="hidden" name="category_id" value="" /><input type="hidden" name="client_id" value="" /><label>Akun tujuan<select name="destination_account_id" defaultValue={record.destination_account_id ?? ""} required><option value="">Pilih akun tujuan</option>{activeAccounts.filter((row) => row.id !== record.account_id).map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label></>
              : <><input type="hidden" name="destination_account_id" value="" /><label>Kategori<select name="category_id" defaultValue={record.category_id ?? ""} required><option value="">Pilih kategori</option>{categoryResult.data?.filter((row) => row.status === "active" && row.category_type === record.transaction_type).map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
                <label>Client (opsional)<select name="client_id" defaultValue={record.client_id ?? ""}><option value="">Tidak terkait</option>{clientResult.data?.filter((row) => row.status === "active").map((row) => <option key={row.id} value={row.id}>{row.brand_name}</option>)}</select></label></>}
            <label>Project / campaign<input name="project_reference" defaultValue={record.project_reference ?? ""} maxLength={160} /></label>
            <label>Metode pembayaran<input name="payment_method" defaultValue={record.payment_method ?? ""} maxLength={80} /></label>
            <label>Nomor referensi<input name="reference_number" defaultValue={record.reference_number ?? ""} maxLength={120} /></label>
            <label className="finance-wide">Catatan<textarea name="notes" defaultValue={record.notes} maxLength={4000} /></label>
            <button type="submit" className="finance-button finance-wide">Simpan perubahan draft</button>
          </form>
        </details>}
        {record.status === "draft" && canPost && <form action={postFinanceTransaction}>
          <input type="hidden" name="id" value={record.id} />
          <button type="submit" className="finance-button finance-button-primary">Posting transaksi</button>
        </form>}
        {record.status === "posted" && canVoid && <details>
          <summary>Batalkan transaksi (riwayat tetap tersimpan)</summary>
          <form action={voidFinanceTransaction} className="finance-form">
            <input type="hidden" name="id" value={record.id} />
            <label className="finance-wide">Alasan pembatalan<textarea name="reason" minLength={3} maxLength={1000} required /></label>
            <button type="submit" className="finance-button">Batalkan transaksi</button>
          </form>
        </details>}
      </section>

      <section className="finance-panel">
        <h2>Audit transaksi</h2>
        {!auditsResult.data?.length ? <div className="finance-empty">Belum ada riwayat audit.</div>
          : <div className="finance-table-wrap"><table className="finance-table">
              <caption className="visually-hidden">Riwayat perubahan transaksi</caption>
              <thead><tr><th scope="col">Waktu</th><th scope="col">Tindakan</th><th scope="col">Pelaku</th><th scope="col">Catatan</th></tr></thead>
              <tbody>{auditsResult.data.map((event) => <tr key={event.id}>
                <td>{displayDateTime(event.created_at)}</td>
                <td>{event.action === "created" ? "Transaksi dibuat" : event.action === "updated" ? "Draft diperbarui" : event.action === "posted" ? "Transaksi diposting" : "Transaksi dibatalkan"}</td>
                <td>{memberMap.get(event.actor_id ?? "") ?? "-"}</td>
                <td>{event.action === "voided" && typeof event.new_values === "object" && event.new_values !== null
                  ? String((event.new_values as { void_reason?: unknown }).void_reason ?? "-")
                  : "Nilai historis tersimpan"}</td>
              </tr>)}</tbody>
            </table></div>}
      </section>
    </div>
  </FinanceWorkspace>;
}
