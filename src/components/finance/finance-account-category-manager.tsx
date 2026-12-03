"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useFormStatus } from "react-dom";
import {
  createFinanceAccount,
  createFinanceCategory,
  updateFinanceAccount,
  updateFinanceCategory,
} from "@/app/actions/finance-actions";
import { formatIdr } from "@/lib/finance-format";

type Account = {
  id: string;
  name: string;
  account_type: string;
  masked_identifier: string | null;
  currency: string;
  opening_balance: string;
  opening_balance_date: string;
  current_balance: string;
  status: string;
  description: string;
};
type Category = { id: string; name: string; category_type: string; description: string; status: string };
type Tab = "accounts" | "categories";
type Editor = { type: "account"; record?: Account } | { type: "category"; record?: Category };

const ACCOUNT_TYPES: Record<string, string> = {
  cash: "Kas",
  bank: "Rekening bank",
  e_wallet: "E-wallet",
  other: "Lainnya",
};
const PAGE_SIZE = 10;
const financeDate = (value: string) => new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeZone: "Asia/Jakarta",
}).format(new Date(`${value.slice(0, 10)}T12:00:00+07:00`));

function SubmitButton({ children }: { children: string }) {
  const { pending } = useFormStatus();
  return <button className="finance-button finance-button-primary" type="submit" disabled={pending} aria-busy={pending || undefined}>
    {pending ? "Menyimpan…" : children}
  </button>;
}

function StatusLabel({ status }: { status: string }) {
  const label = status === "active" ? "Aktif" : status === "inactive" ? "Nonaktif" : "Diarsipkan";
  return <span className={`finance-manager-status finance-manager-status-${status}`}>{label}</span>;
}

function CategoryTypeLabel({ type }: { type: string }) {
  const income = type === "income";
  return <span className={`finance-manager-type ${income ? "is-income" : "is-expense"}`}>
    <span aria-hidden="true">{income ? "+" : "−"}</span>{income ? "Pemasukan" : "Pengeluaran"}
  </span>;
}

function Pagination({ page, pageCount, resultCount, onChange }: {
  page: number;
  pageCount: number;
  resultCount: number;
  onChange: (page: number) => void;
}) {
  if (resultCount <= PAGE_SIZE) return null;
  return <nav className="finance-manager-pagination" aria-label="Halaman daftar">
    <span>Halaman {page} dari {pageCount} · {resultCount} data</span>
    <div>
      <button type="button" className="finance-button" disabled={page <= 1} onClick={() => onChange(page - 1)}>Sebelumnya</button>
      <button type="button" className="finance-button" disabled={page >= pageCount} onClick={() => onChange(page + 1)}>Berikutnya</button>
    </div>
  </nav>;
}

export function FinanceAccountCategoryManager({
  accounts,
  categories,
  canManage,
  accountError,
  categoryError,
  initialTab,
  saved,
  errorMessage,
  today,
}: {
  accounts: Account[];
  categories: Category[];
  canManage: boolean;
  accountError: boolean;
  categoryError: boolean;
  initialTab: Tab;
  saved: boolean;
  errorMessage: string | null;
  today: string;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [accountSearch, setAccountSearch] = useState("");
  const [accountType, setAccountType] = useState("");
  const [accountStatus, setAccountStatus] = useState("");
  const [accountSort, setAccountSort] = useState("name-asc");
  const [accountPage, setAccountPage] = useState(1);
  const [categorySearch, setCategorySearch] = useState("");
  const [categoryType, setCategoryType] = useState("");
  const [categoryStatus, setCategoryStatus] = useState("");
  const [categorySort, setCategorySort] = useState("name-asc");
  const [categoryPage, setCategoryPage] = useState(1);
  const deferredAccountSearch = useDeferredValue(accountSearch.trim().toLocaleLowerCase("id-ID"));
  const deferredCategorySearch = useDeferredValue(categorySearch.trim().toLocaleLowerCase("id-ID"));
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!editor || !dialogRef.current) return;
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, [editor]);

  const activeAccountCount = accounts.filter((account) => account.status === "active").length;
  const activeCategoryCount = categories.filter((category) => category.status === "active").length;

  const filteredAccounts = useMemo(() => accounts
    .filter((account) => !deferredAccountSearch || `${account.name} ${account.description} ${account.masked_identifier ?? ""}`.toLocaleLowerCase("id-ID").includes(deferredAccountSearch))
    .filter((account) => !accountType || account.account_type === accountType)
    .filter((account) => !accountStatus || account.status === accountStatus)
    .sort((a, b) => {
      if (accountSort === "name-desc") return b.name.localeCompare(a.name, "id");
      if (accountSort === "balance-desc") return Number(b.current_balance) - Number(a.current_balance);
      if (accountSort === "balance-asc") return Number(a.current_balance) - Number(b.current_balance);
      return a.name.localeCompare(b.name, "id");
    }), [accounts, accountSort, accountStatus, accountType, deferredAccountSearch]);
  const accountPageCount = Math.max(1, Math.ceil(filteredAccounts.length / PAGE_SIZE));
  const pagedAccounts = filteredAccounts.slice((accountPage - 1) * PAGE_SIZE, accountPage * PAGE_SIZE);

  const filteredCategories = useMemo(() => categories
    .filter((category) => !deferredCategorySearch || `${category.name} ${category.description}`.toLocaleLowerCase("id-ID").includes(deferredCategorySearch))
    .filter((category) => !categoryType || category.category_type === categoryType)
    .filter((category) => !categoryStatus || category.status === categoryStatus)
    .sort((a, b) => categorySort === "name-desc"
      ? b.name.localeCompare(a.name, "id")
      : a.name.localeCompare(b.name, "id")), [categories, categorySort, categoryStatus, categoryType, deferredCategorySearch]);
  const categoryPageCount = Math.max(1, Math.ceil(filteredCategories.length / PAGE_SIZE));
  const pagedCategories = filteredCategories.slice((categoryPage - 1) * PAGE_SIZE, categoryPage * PAGE_SIZE);

  function openEditor(nextEditor: Editor) {
    setTab(nextEditor.type === "account" ? "accounts" : "categories");
    setEditor(nextEditor);
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const tabs: Tab[] = ["accounts", "categories"];
    const currentIndex = tabs.indexOf(tab);
    const nextIndex = event.key === "ArrowRight" ? (currentIndex + 1) % tabs.length
      : event.key === "ArrowLeft" ? (currentIndex + tabs.length - 1) % tabs.length
        : event.key === "Home" ? 0
          : event.key === "End" ? tabs.length - 1
            : currentIndex;
    if (nextIndex === currentIndex) return;
    event.preventDefault();
    const nextTab = tabs[nextIndex];
    setTab(nextTab);
    event.currentTarget.querySelector<HTMLButtonElement>(`#finance-${nextTab}-tab`)?.focus();
  }

  return <div className="finance-manager">
    <header className="finance-manager-heading">
      <div>
        <p className="finance-manager-eyebrow">STUDIO FINANCE</p>
        <h1>Akun &amp; Kategori</h1>
        <p>Kelola akun keuangan dan kategori transaksi BABE AGENCY dalam satu tempat.</p>
      </div>
      {canManage && <div className="finance-manager-heading-actions">
        <button type="button" className="finance-button" onClick={() => openEditor({ type: "category" })}>Tambah kategori</button>
        <button type="button" className="finance-button finance-button-primary" onClick={() => openEditor({ type: "account" })}>Tambah akun</button>
      </div>}
    </header>

    {errorMessage && <div className="finance-manager-feedback" role="alert">{errorMessage}</div>}
    {saved && <div className="finance-manager-feedback is-success" role="status">Perubahan berhasil disimpan.</div>}

    <section className="finance-manager-summary" aria-label="Ringkasan akun dan kategori">
      <article>
        <span className="finance-manager-summary-icon" aria-hidden="true">A</span>
        <div><p>Total akun aktif</p><strong>{accountError ? "-" : activeAccountCount}</strong></div>
      </article>
      <article>
        <span className="finance-manager-summary-icon is-sage" aria-hidden="true">K</span>
        <div><p>Total kategori aktif</p><strong>{categoryError ? "-" : activeCategoryCount}</strong></div>
      </article>
    </section>

    <div className="finance-manager-tabs" role="tablist" aria-label="Pengelolaan keuangan" onKeyDown={handleTabKeyDown}>
      <button id="finance-accounts-tab" type="button" role="tab" tabIndex={tab === "accounts" ? 0 : -1} aria-selected={tab === "accounts"} aria-controls="finance-accounts-panel" className={tab === "accounts" ? "is-active" : ""} onClick={() => setTab("accounts")}>
        Akun Keuangan <span>{accountError ? "-" : accounts.length}</span>
      </button>
      <button id="finance-categories-tab" type="button" role="tab" tabIndex={tab === "categories" ? 0 : -1} aria-selected={tab === "categories"} aria-controls="finance-categories-panel" className={tab === "categories" ? "is-active" : ""} onClick={() => setTab("categories")}>
        Kategori Transaksi <span>{categoryError ? "-" : categories.length}</span>
      </button>
    </div>

    {tab === "accounts" ? <section id="finance-accounts-panel" role="tabpanel" aria-labelledby="finance-accounts-tab" className="finance-manager-panel">
      <header className="finance-manager-section-heading">
        <div><h2>Akun Keuangan</h2><p>Saldo berjalan berasal dari transaksi dan saldo awal yang tercatat.</p></div>
        {canManage && <button type="button" className="finance-button finance-button-primary" onClick={() => openEditor({ type: "account" })}>Tambah akun</button>}
      </header>
      {accountError ? <div className="finance-manager-error" role="alert"><div><strong>Data akun gagal dimuat.</strong><p>Silakan coba lagi. Data yang tidak berhasil dimuat tidak ditampilkan sebagai daftar kosong.</p></div><a className="finance-button" href="/finance/accounts">Coba lagi</a></div>
        : accounts.length === 0 ? <div className="finance-manager-empty"><strong>Belum ada akun keuangan.</strong><p>Tambahkan akun untuk mulai mencatat transaksi.</p>{canManage && <button type="button" className="finance-button finance-button-primary" onClick={() => openEditor({ type: "account" })}>Tambah akun</button>}</div>
          : <>
            <div className="finance-manager-filters">
              <label className="finance-manager-search">Cari akun<input type="search" value={accountSearch} onChange={(event) => { setAccountSearch(event.target.value); setAccountPage(1); }} placeholder="Nama, deskripsi, atau nomor tersamar" /></label>
              <label>Jenis akun<select value={accountType} onChange={(event) => { setAccountType(event.target.value); setAccountPage(1); }}><option value="">Semua jenis</option>{Object.entries(ACCOUNT_TYPES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
              <label>Status<select value={accountStatus} onChange={(event) => { setAccountStatus(event.target.value); setAccountPage(1); }}><option value="">Semua status</option><option value="active">Aktif</option><option value="inactive">Nonaktif</option><option value="archived">Diarsipkan</option></select></label>
              <label>Urutkan<select value={accountSort} onChange={(event) => setAccountSort(event.target.value)}><option value="name-asc">Nama A–Z</option><option value="name-desc">Nama Z–A</option><option value="balance-desc">Saldo terbesar</option><option value="balance-asc">Saldo terkecil</option></select></label>
            </div>
            {filteredAccounts.length === 0 ? <p className="finance-manager-no-results">Tidak ada akun yang cocok dengan pencarian atau filter.</p> : <>
              <div className="finance-manager-table-wrap"><table className="finance-manager-table">
                <thead><tr><th>Nama akun</th><th>Jenis akun</th><th className="is-numeric">Saldo saat ini</th><th>Status</th><th>Tanggal saldo awal</th><th>Aksi</th></tr></thead>
                <tbody>{pagedAccounts.map((account) => <tr key={account.id}>
                  <td><strong>{account.name}</strong><small>{account.description || account.masked_identifier || "Tidak ada keterangan tambahan"}</small></td>
                  <td>{ACCOUNT_TYPES[account.account_type] ?? account.account_type}</td>
                  <td className="is-numeric"><strong>{formatIdr(account.current_balance)}</strong><small>Saldo awal {formatIdr(account.opening_balance)}</small></td>
                  <td><StatusLabel status={account.status} /></td>
                  <td>{financeDate(account.opening_balance_date)}</td>
                  <td className="finance-manager-row-actions"><a href={`/finance/transactions?account=${encodeURIComponent(account.id)}`}>Transaksi</a>{canManage && <button type="button" className="finance-manager-edit" onClick={() => openEditor({ type: "account", record: account })}>Edit</button>}</td>
                </tr>)}</tbody>
              </table></div>
              <div className="finance-manager-mobile-list">{pagedAccounts.map((account) => <article className="finance-manager-mobile-card" key={account.id}>
                <div className="finance-manager-mobile-title"><div><h3>{account.name}</h3><span>{ACCOUNT_TYPES[account.account_type] ?? account.account_type}</span></div><StatusLabel status={account.status} /></div>
                <p className="finance-manager-mobile-balance">{formatIdr(account.current_balance)} <span>Saldo saat ini</span></p>
                <p>{account.description || account.masked_identifier || "Tidak ada keterangan tambahan"}</p>
                <small>Saldo awal {formatIdr(account.opening_balance)} · {financeDate(account.opening_balance_date)}</small>
                <div className="finance-manager-row-actions"><a href={`/finance/transactions?account=${encodeURIComponent(account.id)}`}>Lihat transaksi</a>{canManage && <button type="button" className="finance-manager-edit" onClick={() => openEditor({ type: "account", record: account })}>Edit akun</button>}</div>
              </article>)}</div>
              <Pagination page={accountPage} pageCount={accountPageCount} resultCount={filteredAccounts.length} onChange={setAccountPage} />
            </>}
          </>}
    </section> : <section id="finance-categories-panel" role="tabpanel" aria-labelledby="finance-categories-tab" className="finance-manager-panel">
      <header className="finance-manager-section-heading">
        <div><h2>Kategori Transaksi</h2><p>Kategori membantu mengelompokkan pemasukan dan pengeluaran.</p></div>
        {canManage && <button type="button" className="finance-button finance-button-primary" onClick={() => openEditor({ type: "category" })}>Tambah kategori</button>}
      </header>
      {categoryError ? <div className="finance-manager-error" role="alert"><div><strong>Data kategori gagal dimuat.</strong><p>Silakan coba lagi. Data yang tidak berhasil dimuat tidak ditampilkan sebagai daftar kosong.</p></div><a className="finance-button" href="/finance/accounts?tab=categories">Coba lagi</a></div>
        : categories.length === 0 ? <div className="finance-manager-empty"><strong>Belum ada kategori transaksi.</strong><p>Buat kategori untuk mengelompokkan transaksi masuk dan keluar.</p>{canManage && <button type="button" className="finance-button finance-button-primary" onClick={() => openEditor({ type: "category" })}>Tambah kategori</button>}</div>
          : <>
            <div className="finance-manager-filters finance-manager-category-filters">
              <label className="finance-manager-search">Cari kategori<input type="search" value={categorySearch} onChange={(event) => { setCategorySearch(event.target.value); setCategoryPage(1); }} placeholder="Nama atau deskripsi" /></label>
              <div className="finance-manager-type-filter" role="group" aria-label="Jenis kategori">
                {[["", "Semua"], ["income", "Pemasukan"], ["expense", "Pengeluaran"]].map(([value, label]) => <button key={value} type="button" aria-pressed={categoryType === value} className={categoryType === value ? "is-active" : ""} onClick={() => { setCategoryType(value); setCategoryPage(1); }}>{label}</button>)}
              </div>
              <label>Status<select value={categoryStatus} onChange={(event) => { setCategoryStatus(event.target.value); setCategoryPage(1); }}><option value="">Semua status</option><option value="active">Aktif</option><option value="archived">Diarsipkan</option></select></label>
              <label>Urutkan<select value={categorySort} onChange={(event) => setCategorySort(event.target.value)}><option value="name-asc">Nama A–Z</option><option value="name-desc">Nama Z–A</option></select></label>
            </div>
            {filteredCategories.length === 0 ? <p className="finance-manager-no-results">Tidak ada kategori yang cocok dengan pencarian atau filter.</p> : <>
              <div className="finance-manager-table-wrap"><table className="finance-manager-table">
                <thead><tr><th>Nama kategori</th><th>Jenis</th><th>Deskripsi</th><th>Status</th><th>Aksi</th></tr></thead>
                <tbody>{pagedCategories.map((category) => <tr key={category.id}>
                  <td><strong>{category.name}</strong></td>
                  <td><CategoryTypeLabel type={category.category_type} /></td>
                  <td>{category.description || "-"}</td>
                  <td><StatusLabel status={category.status} /></td>
                  <td className="finance-manager-row-actions">{canManage && <button type="button" className="finance-manager-edit" onClick={() => openEditor({ type: "category", record: category })}>Edit</button>}</td>
                </tr>)}</tbody>
              </table></div>
              <div className="finance-manager-mobile-list">{pagedCategories.map((category) => <article className="finance-manager-mobile-card" key={category.id}>
                <div className="finance-manager-mobile-title"><div><h3>{category.name}</h3><CategoryTypeLabel type={category.category_type} /></div><StatusLabel status={category.status} /></div>
                <p>{category.description || "Tidak ada deskripsi."}</p>
                {canManage && <div className="finance-manager-row-actions"><button type="button" className="finance-manager-edit" onClick={() => openEditor({ type: "category", record: category })}>Edit kategori</button></div>}
              </article>)}</div>
              <Pagination page={categoryPage} pageCount={categoryPageCount} resultCount={filteredCategories.length} onChange={setCategoryPage} />
            </>}
          </>}
    </section>}

    {editor && <dialog ref={dialogRef} className="finance-manager-dialog" aria-labelledby="finance-manager-dialog-title" onClose={() => setEditor(null)} onClick={(event) => {
      if (event.target === event.currentTarget) dialogRef.current?.close();
    }}>
      <header className="finance-manager-dialog-header">
        <div><p>{editor.type === "account" ? "AKUN KEUANGAN" : "KATEGORI TRANSAKSI"}</p><h2 id="finance-manager-dialog-title">{editor.record ? "Edit" : "Tambah"} {editor.type === "account" ? "akun" : "kategori"}</h2></div>
        <button type="button" className="finance-manager-dialog-close" aria-label="Tutup formulir" onClick={() => dialogRef.current?.close()}>×</button>
      </header>
      {editor.type === "account" ? <form action={editor.record ? updateFinanceAccount : createFinanceAccount} className="finance-manager-form">
        {editor.record && <input type="hidden" name="id" value={editor.record.id} />}
        <input type="hidden" name="tab" value="accounts" />
        <label>Nama akun <span aria-hidden="true">*</span><input name="name" defaultValue={editor.record?.name ?? ""} maxLength={120} required autoFocus /></label>
        <label>Jenis akun <span aria-hidden="true">*</span><select name="account_type" defaultValue={editor.record?.account_type ?? "bank"} required>{Object.entries(ACCOUNT_TYPES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        {!editor.record && <><label>Saldo awal (Rp) <span aria-hidden="true">*</span><input name="opening_balance" inputMode="numeric" defaultValue="0" required /><small>Masukkan nominal dalam rupiah tanpa tanda desimal.</small></label>
          <label>Tanggal saldo awal <span aria-hidden="true">*</span><input type="date" name="opening_balance_date" defaultValue={today} required /></label></>}
        <label>Nomor tersamar<input name="masked_identifier" defaultValue={editor.record?.masked_identifier ?? ""} maxLength={80} placeholder="Contoh: 1234" /></label>
        <label>Status<select name="status" defaultValue={editor.record?.status ?? "active"}><option value="active">Aktif</option><option value="inactive">Nonaktif</option>{editor.record && <option value="archived">Diarsipkan</option>}</select></label>
        <label className="finance-manager-form-wide">Deskripsi<textarea name="description" defaultValue={editor.record?.description ?? ""} maxLength={1000} rows={3} /></label>
        <footer className="finance-manager-form-actions"><button type="button" className="finance-button" onClick={() => dialogRef.current?.close()}>Batal</button><SubmitButton>{editor.record ? "Simpan perubahan" : "Simpan akun"}</SubmitButton></footer>
      </form> : <form action={editor.record ? updateFinanceCategory : createFinanceCategory} className="finance-manager-form">
        {editor.record && <input type="hidden" name="id" value={editor.record.id} />}
        <input type="hidden" name="tab" value="categories" />
        <label>Nama kategori <span aria-hidden="true">*</span><input name="name" defaultValue={editor.record?.name ?? ""} maxLength={100} required autoFocus /></label>
        {editor.record ? <><label>Jenis kategori<input value={editor.record.category_type === "income" ? "Pemasukan" : "Pengeluaran"} readOnly /><input type="hidden" name="category_type" value={editor.record.category_type} /><small>Jenis kategori tidak dapat diubah agar riwayat transaksi tetap konsisten.</small></label></>
          : <label>Jenis kategori <span aria-hidden="true">*</span><select name="category_type" defaultValue="expense" required><option value="income">Pemasukan</option><option value="expense">Pengeluaran</option></select></label>}
        <label>Status<select name="status" defaultValue={editor.record?.status ?? "active"}><option value="active">Aktif</option>{editor.record && <option value="archived">Diarsipkan</option>}</select></label>
        <label className="finance-manager-form-wide">Deskripsi<textarea name="description" defaultValue={editor.record?.description ?? ""} maxLength={500} rows={3} /></label>
        <footer className="finance-manager-form-actions"><button type="button" className="finance-button" onClick={() => dialogRef.current?.close()}>Batal</button><SubmitButton>{editor.record ? "Simpan perubahan" : "Simpan kategori"}</SubmitButton></footer>
      </form>}
    </dialog>}
  </div>;
}
