"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useFormStatus } from "react-dom";
import {
  createFinanceTransaction,
  type FinanceTransactionActionState,
} from "@/app/actions/finance-actions";
import {
  getFinanceDestinationAccounts,
  getFinanceTypeChangeDefaults,
  type FinanceTransactionType,
} from "@/lib/finance-transaction-form";

type Option = { id: string; name: string };
type Category = Option & { category_type: string };
type ClientOption = { id: string; brand_name: string };

const initialState: FinanceTransactionActionState = { status: "idle", message: "" };

function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? <span className="finance-field-error" id={id} role="alert">{message}</span> : null;
}

function SaveButtons({ canPost, onCancel }: { canPost: boolean; onCancel: () => void }) {
  const { pending } = useFormStatus();
  return <div className="finance-drawer-actions">
    <button className="finance-button" type="button" onClick={onCancel} disabled={pending}>Batal</button>
    <button className="finance-button" type="submit" name="submit_mode" value="draft" disabled={pending} aria-busy={pending || undefined}>
      {pending ? "Menyimpan…" : "Simpan sebagai draft"}
    </button>
    {canPost && <button className="finance-button finance-button-primary" type="submit" name="submit_mode" value="post" disabled={pending} aria-busy={pending || undefined}>
      {pending ? "Mencatat…" : "Catat transaksi"}
    </button>}
  </div>;
}

export function FinanceTransactionDrawer({
  accounts,
  categories,
  clients,
  canPost,
  today,
}: {
  accounts: Option[];
  categories: Category[];
  clients: ClientOption[];
  canPost: boolean;
  today: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();
  const [state, formAction] = useActionState(createFinanceTransaction, initialState);
  const [type, setType] = useState<FinanceTransactionType>("income");
  const [accountId, setAccountId] = useState("");
  const [destinationAccountId, setDestinationAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const fieldErrors = state.fieldErrors ?? {};
  const matchingCategories = categories.filter((category) => category.category_type === type);

  useEffect(() => {
    if (state.status !== "success" || !state.idempotencyKey || state.idempotencyKey !== idempotencyKey) return;
    dialogRef.current?.close();
    formRef.current?.reset();
    setType("income");
    setAccountId("");
    setDestinationAccountId("");
    setCategoryId("");
    setIdempotencyKey("");
    const currentUrl = new URL(window.location.href);
    currentUrl.searchParams.set("saved", "1");
    router.replace(`${currentUrl.pathname}${currentUrl.search}`, { scroll: false });
    router.refresh();
  }, [idempotencyKey, router, state.idempotencyKey, state.status]);

  function openDrawer() {
    setIdempotencyKey(crypto.randomUUID());
    dialogRef.current?.showModal();
  }

  function closeDrawer() {
    dialogRef.current?.close();
  }

  function changeType(nextType: FinanceTransactionType) {
    const defaults = getFinanceTypeChangeDefaults(type, nextType);
    if (!defaults) return;

    setType(defaults.type);
    setAccountId(defaults.accountId);
    setDestinationAccountId(defaults.destinationAccountId);
    setCategoryId(defaults.categoryId);
  }

  return <>
    <button className="finance-button finance-button-primary" type="button" onClick={openDrawer}>
      + Tambah transaksi
    </button>
    <dialog
      className="finance-drawer"
      ref={dialogRef}
      aria-labelledby="finance-transaction-title"
      onClick={(event) => { if (event.target === dialogRef.current) closeDrawer(); }}
    >
      <section className="finance-drawer-sheet">
        <header className="finance-drawer-header">
          <div>
            <p className="finance-muted">Keuangan / Transaksi</p>
            <h2 id="finance-transaction-title">Catat transaksi</h2>
            <p>Masukkan transaksi yang sudah terjadi.</p>
          </div>
          <button className="finance-drawer-close" type="button" onClick={closeDrawer} aria-label="Tutup formulir">×</button>
        </header>
        <form action={formAction} className="finance-form finance-drawer-form" ref={formRef}>
          <input type="hidden" name="idempotency_key" value={idempotencyKey} />
          {state.status === "error" && <div className="finance-drawer-error" role="alert">{state.message}</div>}

          <fieldset className="finance-type-picker finance-wide">
            <legend>Jenis transaksi</legend>
            <div role="group" aria-label="Pilih jenis transaksi">
              {([
                ["income", "Pemasukan"],
                ["expense", "Pengeluaran"],
                ["transfer", "Transfer"],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={type === value ? "is-selected" : ""}
                  aria-pressed={type === value}
                  onClick={() => changeType(value)}
                >{label}</button>
              ))}
            </div>
            <input type="hidden" name="transaction_type" value={type} />
            <FieldError id="type-error" message={fieldErrors.transaction_type} />
          </fieldset>

          <label>Jumlah (Rp) <span aria-hidden="true">*</span>
            <input name="amount" inputMode="numeric" autoComplete="off" placeholder="1500000" required aria-describedby={fieldErrors.amount ? "amount-error" : undefined} />
            <small>Masukkan rupiah tanpa titik atau koma.</small>
            <FieldError id="amount-error" message={fieldErrors.amount} />
          </label>
          <label>Tanggal transaksi <span aria-hidden="true">*</span>
            <input type="date" name="transaction_date" defaultValue={today} required aria-describedby={fieldErrors.transaction_date ? "date-error" : undefined} />
            <FieldError id="date-error" message={fieldErrors.transaction_date} />
          </label>
          <label className="finance-wide">Deskripsi <span aria-hidden="true">*</span>
            <input name="description" maxLength={500} required placeholder="Contoh: Pembayaran produksi konten" aria-describedby={fieldErrors.description ? "description-error" : undefined} />
            <FieldError id="description-error" message={fieldErrors.description} />
          </label>
          <label>{type === "income" ? "Akun tujuan" : "Akun sumber"} <span aria-hidden="true">*</span>
            <select
              name="account_id"
              required
              value={accountId}
              onChange={(event) => {
                const nextAccountId = event.currentTarget.value;
                setAccountId(nextAccountId);
                if (nextAccountId === destinationAccountId) setDestinationAccountId("");
              }}
              aria-describedby={fieldErrors.account_id ? "account-error" : undefined}
            >
              <option value="" disabled>Pilih akun</option>
              {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
            </select>
            <FieldError id="account-error" message={fieldErrors.account_id} />
          </label>
          {type === "transfer" && <label>Akun tujuan <span aria-hidden="true">*</span>
            <select
              name="destination_account_id"
              required
              value={destinationAccountId}
              onChange={(event) => setDestinationAccountId(event.currentTarget.value)}
              aria-describedby={fieldErrors.destination_account_id ? "destination-error" : undefined}
            >
              <option value="" disabled>Pilih akun tujuan</option>
              {getFinanceDestinationAccounts(accounts, accountId).map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
            </select>
            <FieldError id="destination-error" message={fieldErrors.destination_account_id} />
          </label>}
          {type !== "transfer" && <label>Kategori <span aria-hidden="true">*</span>
            <select
              name="category_id"
              required
              value={categoryId}
              onChange={(event) => setCategoryId(event.currentTarget.value)}
              aria-describedby={fieldErrors.category_id ? "category-error" : undefined}
            >
              <option value="" disabled>Pilih kategori</option>
              {matchingCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
            <FieldError id="category-error" message={fieldErrors.category_id} />
          </label>}
          {type !== "transfer" && <label>Client <span className="finance-muted">(opsional)</span>
            <select name="client_id" defaultValue="">
              <option value="">Tidak terkait</option>
              {clients.map((client) => <option key={client.id} value={client.id}>{client.brand_name}</option>)}
            </select>
          </label>}
          <label>Nomor referensi <span className="finance-muted">(opsional)</span>
            <input name="reference_number" maxLength={120} />
          </label>
          {type !== "transfer" && <label>Project / campaign <span className="finance-muted">(opsional)</span>
            <input name="project_reference" maxLength={160} />
          </label>}
          <label>Metode pembayaran <span className="finance-muted">(opsional)</span>
            <input name="payment_method" maxLength={80} placeholder="Transfer bank, tunai" />
          </label>
          <label className="finance-wide">Catatan <span className="finance-muted">(opsional)</span>
            <textarea name="notes" maxLength={4000} />
          </label>
          <p className="finance-drawer-note finance-wide">Transfer memindahkan saldo antar akun dan tidak dihitung sebagai pemasukan atau pengeluaran. Draft tidak mengubah saldo.</p>
          <div className="finance-wide"><SaveButtons canPost={canPost} onCancel={closeDrawer} /></div>
        </form>
      </section>
    </dialog>
  </>;
}
