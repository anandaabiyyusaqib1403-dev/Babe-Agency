"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getUserFinancePermissions, hasFinanceCapability } from "@/lib/finance";
import { isFinanceCapability } from "@/lib/finance-capabilities";
import type { FinanceRequirement } from "@/lib/finance";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";

const uuid = z.string().uuid();
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const amountPattern = /^-?\d{1,18}$/;
const text = (form: FormData, key: string) => typeof form.get(key) === "string" ? String(form.get(key)).trim() : "";

function fail(path: string, message: string): never {
  redirect(`${path}${path.includes("?") ? "&" : "?"}error=${encodeURIComponent(message)}`);
}

function saved(path: string): never {
  redirect(`${path}${path.includes("?") ? "&" : "?"}saved=1`);
}

function financeAccountsPath(form: FormData) {
  return text(form, "tab") === "categories" ? "/finance/accounts?tab=categories" : "/finance/accounts";
}

function isRealDate(value: string) {
  if (!datePattern.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

async function requireFinance(capability: FinanceRequirement, path: string) {
  const context = await getActiveWorkspaceContext();
  if (!context) fail(path, "Sesi tidak tersedia. Silakan masuk kembali.");

  const permissionResult = await getUserFinancePermissions(context.supabase, context.user.id);
  if (permissionResult.status === "error") fail(path, "Izin keuangan gagal diverifikasi. Coba lagi.");
  if (!hasFinanceCapability(permissionResult.permissions, capability)) {
    fail(path, capability === "finance.access.manage"
      ? "Hanya pemilik workspace yang dapat mengatur akses keuangan."
      : "Anda tidak memiliki izin untuk melakukan tindakan ini.");
  }
  return context;
}

function refreshFinance() {
  for (const path of ["/finance", "/finance/overview", "/finance/cash-flow", "/finance/transactions", "/finance/accounts", "/finance/reports", "/finance/access"]) {
    revalidatePath(path);
  }
}

export async function createFinanceAccount(form: FormData) {
  const path = financeAccountsPath(form);
  const context = await requireFinance("finance.account.manage", path);
  const accountType = text(form, "account_type");
  const name = text(form, "name");
  const openingBalance = text(form, "opening_balance");
  const openingDate = text(form, "opening_balance_date");
  const maskedIdentifier = text(form, "masked_identifier");
  const description = text(form, "description");
  const status = text(form, "status") || "active";
  if (!["cash", "bank", "e_wallet", "other"].includes(accountType)
    || name.length < 1 || name.length > 120
    || !amountPattern.test(openingBalance)
    || !isRealDate(openingDate)
    || maskedIdentifier.length > 80
    || description.length > 1000
    || !["active", "inactive"].includes(status)) {
    fail(path, "Periksa kembali nama, jenis akun, saldo awal, tanggal, dan nomor tersamar.");
  }

  const { error } = await context.supabase.from("finance_accounts").insert({
    name,
    account_type: accountType,
    status,
    opening_balance: openingBalance,
    opening_balance_date: openingDate,
    masked_identifier: maskedIdentifier || null,
    description,
    created_by: context.user.id,
  });
  if (error) {
    console.error("[finance] account insert failed", { code: error.code });
    fail(path, "Akun gagal disimpan. Periksa data dan izin akses.");
  }
  refreshFinance();
  saved(path);
}

export async function updateFinanceAccount(form: FormData) {
  const path = financeAccountsPath(form);
  const context = await requireFinance("finance.account.manage", path);
  const id = text(form, "id");
  const name = text(form, "name");
  const accountType = text(form, "account_type");
  const maskedIdentifier = text(form, "masked_identifier");
  const description = text(form, "description");
  const status = text(form, "status");
  if (!uuid.safeParse(id).success || name.length < 1 || name.length > 120
    || !["cash", "bank", "e_wallet", "other"].includes(accountType)
    || maskedIdentifier.length > 80 || description.length > 1000
    || !["active", "inactive", "archived"].includes(status)) {
    fail(path, "Data akun tidak valid.");
  }
  const { error } = await context.supabase.from("finance_accounts")
    .update({ name, account_type: accountType, masked_identifier: maskedIdentifier || null, description, status })
    .eq("id", id);
  if (error) {
    console.error("[finance] account update failed", { code: error.code });
    fail(path, "Perubahan akun gagal disimpan.");
  }
  refreshFinance();
  saved(path);
}

export async function createFinanceCategory(form: FormData) {
  const path = financeAccountsPath(form);
  const context = await requireFinance("finance.account.manage", path);
  const name = text(form, "name");
  const categoryType = text(form, "category_type");
  const description = text(form, "description");
  const status = text(form, "status") || "active";
  if (name.length < 1 || name.length > 100 || !["income", "expense"].includes(categoryType)
    || description.length > 500 || status !== "active") {
    fail(path, "Nama, jenis, atau deskripsi kategori tidak valid.");
  }
  const { error } = await context.supabase.from("finance_categories").insert({
    name,
    category_type: categoryType,
    status,
    description,
    created_by: context.user.id,
  });
  if (error) {
    console.error("[finance] category insert failed", { code: error.code });
    fail(path, "Kategori gagal disimpan. Nama dalam jenis kategori ini mungkin sudah digunakan.");
  }
  refreshFinance();
  saved(path);
}

export async function updateFinanceCategory(form: FormData) {
  const path = financeAccountsPath(form);
  const context = await requireFinance("finance.account.manage", path);
  const id = text(form, "id");
  const name = text(form, "name");
  const categoryType = text(form, "category_type");
  const description = text(form, "description");
  const status = text(form, "status");
  if (!uuid.safeParse(id).success || name.length < 1 || name.length > 100
    || !["income", "expense"].includes(categoryType)
    || description.length > 500 || !["active", "archived"].includes(status)) {
    fail(path, "Data kategori tidak valid.");
  }
  const { data: currentCategory, error: lookupError } = await context.supabase.from("finance_categories")
    .select("category_type")
    .eq("id", id)
    .maybeSingle();
  if (lookupError) {
    console.error("[finance] category lookup failed", { code: lookupError.code });
    fail(path, "Kategori gagal dimuat untuk diperbarui. Coba lagi.");
  }
  if (!currentCategory || currentCategory.category_type !== categoryType) {
    fail(path, "Jenis kategori tidak dapat diubah agar riwayat transaksi tetap konsisten.");
  }
  const { error } = await context.supabase.from("finance_categories")
    .update({ name, category_type: categoryType, description, status })
    .eq("id", id);
  if (error) {
    console.error("[finance] category update failed", { code: error.code });
    fail(path, "Perubahan kategori gagal disimpan. Jenis yang sudah digunakan tidak dapat diganti.");
  }
  refreshFinance();
  saved(path);
}

export type FinanceTransactionActionState = {
  status: "idle" | "error" | "success";
  message: string;
  fieldErrors?: Record<string, string>;
  idempotencyKey?: string;
};

export async function createFinanceTransaction(
  _previousState: FinanceTransactionActionState,
  form: FormData,
): Promise<FinanceTransactionActionState> {
  const context = await requireFinance("finance.transaction.write", "/finance/transactions");
  const type = text(form, "transaction_type");
  const date = text(form, "transaction_date");
  const description = text(form, "description");
  const amount = text(form, "amount");
  const accountId = text(form, "account_id");
  const destinationAccountId = text(form, "destination_account_id");
  const categoryId = text(form, "category_id");
  const clientId = text(form, "client_id");
  const idempotencyKey = text(form, "idempotency_key");
  const paymentMethod = text(form, "payment_method");
  const referenceNumber = text(form, "reference_number");
  const projectReference = text(form, "project_reference");
  const notes = text(form, "notes");
  const postImmediately = text(form, "submit_mode") === "post";
  const isTransfer = type === "transfer";

  if (!["income", "expense", "transfer"].includes(type)
    || !isRealDate(date)
    || description.length < 1 || description.length > 500
    || !amountPattern.test(amount) || !/^[1-9]\d{0,17}$/.test(amount)
    || !uuid.safeParse(accountId).success
    || !uuid.safeParse(idempotencyKey).success
    || (isTransfer && (!uuid.safeParse(destinationAccountId).success || accountId === destinationAccountId))
    || (isTransfer && categoryId !== "")
    || (!isTransfer && !uuid.safeParse(categoryId).success)
    || (clientId && !uuid.safeParse(clientId).success)
    || paymentMethod.length > 80 || referenceNumber.length > 120
    || projectReference.length > 160 || notes.length > 4000) {
    return {
      status: "error",
      message: "Lengkapi informasi transaksi yang wajib.",
      idempotencyKey,
      fieldErrors: {
        transaction_type: !["income", "expense", "transfer"].includes(type) ? "Pilih jenis transaksi." : "",
        transaction_date: !isRealDate(date) ? "Pilih tanggal yang valid dan tidak di masa depan." : "",
        description: description.length < 1 || description.length > 500 ? "Uraian wajib diisi (maksimal 500 karakter)." : "",
        amount: !/^[1-9]\d{0,17}$/.test(amount) ? "Masukkan jumlah rupiah bulat yang lebih besar dari nol." : "",
        account_id: !uuid.safeParse(accountId).success ? "Pilih akun yang valid." : "",
        destination_account_id: isTransfer && (!uuid.safeParse(destinationAccountId).success || accountId === destinationAccountId) ? "Pilih akun tujuan yang berbeda." : "",
        category_id: (!isTransfer && !uuid.safeParse(categoryId).success) || (isTransfer && categoryId !== "") ? "Pilih kategori yang sesuai jenis transaksi." : "",
      },
    };
  }

  if (postImmediately) await requireFinance("finance.transaction.post", "/finance/transactions");
  const { error } = await context.supabase.rpc("create_finance_transaction", {
    p_id: randomUUID(),
    p_transaction_type: type,
    p_transaction_date: date,
    p_description: description,
    p_amount: amount,
    p_account_id: accountId,
    p_destination_account_id: isTransfer ? destinationAccountId : null,
    p_category_id: isTransfer ? null : categoryId,
    p_client_id: clientId || null,
    p_project_reference: projectReference || null,
    p_payment_method: paymentMethod || null,
    p_reference_number: referenceNumber || null,
    p_notes: notes,
    p_receipt_document_id: null,
    p_idempotency_key: idempotencyKey,
    p_post_immediately: postImmediately,
  });
  if (error) {
    console.error("[finance] transaction insert failed", { code: error.code });
    return {
      status: "error",
      idempotencyKey,
      message: error.code === "23505"
        ? "Pengiriman transaksi duplikat terdeteksi. Tidak ada transaksi kedua yang dibuat."
        : error.code === "P0001" && error.message.includes("future_finance_transaction_not_allowed")
          ? "Tanggal transaksi tidak boleh berada di masa depan."
          : "Transaksi belum tersimpan. Pastikan akun aktif, kategori sesuai jenis, dan tanggal valid.",
    };
  }
  refreshFinance();
  return { status: "success", idempotencyKey, message: postImmediately ? "Transaksi berhasil dicatat." : "Draft transaksi berhasil disimpan." };
}

export async function editFinanceDraft(form: FormData) {
  const context = await requireFinance("finance.transaction.edit_draft", "/finance/transactions");
  const id = text(form, "id");
  if (!uuid.safeParse(id).success) fail("/finance/transactions", "Transaksi tidak valid.");
  const detailPath = `/finance/transactions/${id}`;
  const type = text(form, "transaction_type");
  const date = text(form, "transaction_date");
  const description = text(form, "description");
  const amount = text(form, "amount");
  const accountId = text(form, "account_id");
  const destinationAccountId = text(form, "destination_account_id");
  const categoryId = text(form, "category_id");
  const clientId = text(form, "client_id");
  const projectReference = text(form, "project_reference");
  const paymentMethod = text(form, "payment_method");
  const referenceNumber = text(form, "reference_number");
  const notes = text(form, "notes");
  const isTransfer = type === "transfer";
  const { data: existingDraft, error: draftLookupError } = await context.supabase.from("finance_transactions")
    .select("transaction_type")
    .eq("id", id)
    .eq("status", "draft")
    .maybeSingle();
  if (draftLookupError || !existingDraft) {
    fail(detailPath, "Draft tidak ditemukan atau tidak lagi dapat diedit.");
  }
  if (!["income", "expense", "transfer"].includes(type)
    || existingDraft.transaction_type !== type
    || !isRealDate(date)
    || description.length < 1 || description.length > 500
    || !/^[1-9]\d{0,17}$/.test(amount)
    || !uuid.safeParse(accountId).success
    || (isTransfer && (!uuid.safeParse(destinationAccountId).success || accountId === destinationAccountId))
    || (isTransfer && (categoryId !== "" || clientId !== ""))
    || (!isTransfer && !uuid.safeParse(categoryId).success)
    || (clientId && !uuid.safeParse(clientId).success)
    || projectReference.length > 160 || paymentMethod.length > 80
    || referenceNumber.length > 120 || notes.length > 4000) {
    fail(detailPath, "Periksa kembali data transaksi draft.");
  }
  const { data, error } = await context.supabase.from("finance_transactions").update({
    transaction_type: type,
    transaction_date: date,
    description,
    amount,
    account_id: accountId,
    destination_account_id: isTransfer ? destinationAccountId : null,
    category_id: isTransfer ? null : categoryId,
    client_id: clientId || null,
    project_reference: projectReference || null,
    payment_method: paymentMethod || null,
    reference_number: referenceNumber || null,
    notes,
  }).eq("id", id).eq("status", "draft").select("id").maybeSingle();
  if (error || !data) {
    console.error("[finance] draft update failed", { code: error?.code ?? "no_draft_updated" });
    fail(detailPath, "Draft gagal diperbarui. Periksa izin, akun aktif, dan kategori.");
  }
  refreshFinance();
  saved(detailPath);
}

export async function postFinanceTransaction(form: FormData) {
  const context = await requireFinance("finance.transaction.post", "/finance/transactions");
  const id = text(form, "id");
  if (!uuid.safeParse(id).success) fail("/finance/transactions", "Transaksi tidak valid.");
  const { error } = await context.supabase.rpc("post_finance_transaction", { p_transaction_id: id });
  if (error) {
    console.error("[finance] transaction post failed", { code: error.code });
    fail(`/finance/transactions/${id}`, "Transaksi gagal diposting. Draft mungkin sudah diposting atau perlu diperiksa.");
  }
  refreshFinance();
  saved(`/finance/transactions/${id}`);
}

export async function voidFinanceTransaction(form: FormData) {
  const context = await requireFinance("finance.transaction.void", "/finance/transactions");
  const id = text(form, "id");
  const reason = text(form, "reason");
  if (!uuid.safeParse(id).success || reason.length < 3 || reason.length > 1000) {
    fail("/finance/transactions", "Alasan pembatalan wajib diisi (3–1.000 karakter).");
  }
  const { data, error } = await context.supabase.from("finance_transactions")
    .update({ status: "voided", void_reason: reason })
    .eq("id", id)
    .eq("status", "posted")
    .select("id")
    .maybeSingle();
  if (error || !data) {
    console.error("[finance] transaction void failed", { code: error?.code ?? "no_posted_transaction_updated" });
    fail("/finance/transactions", "Transaksi tidak dapat dibatalkan. Periksa izin atau status transaksi.");
  }
  refreshFinance();
  saved("/finance/transactions");
}

export async function grantFinanceCapability(form: FormData) {
  const context = await requireFinance("finance.access.manage", "/settings/workspace/financial-access");
  const memberId = text(form, "member_id");
  const capability = text(form, "capability");
  if (!uuid.safeParse(memberId).success || !isFinanceCapability(capability)) {
    fail("/settings/workspace/financial-access", "Anggota atau kapabilitas tidak valid.");
  }
  if (memberId === context.user.id) {
    fail("/settings/workspace/financial-access", "Akses keuangan tidak dapat diberikan kepada akun sendiri.");
  }

  const { data: member, error: memberError } = await context.supabase
    .from("agency_members")
    .select("id")
    .eq("id", memberId)
    .eq("is_active", true)
    .maybeSingle();
  if (memberError) {
    console.error("[finance] grant member validation failed", { code: memberError.code });
    fail("/settings/workspace/financial-access", "Status anggota tidak dapat diverifikasi. Coba lagi.");
  }
  if (!member) fail("/settings/workspace/financial-access", "Hanya anggota aktif yang dapat menerima akses keuangan.");

  const { data: existingGrant, error: existingGrantError } = await context.supabase
    .from("finance_permission_grants")
    .select("id")
    .eq("member_id", memberId)
    .eq("capability", capability)
    .is("revoked_at", null)
    .maybeSingle();
  if (existingGrantError) {
    console.error("[finance] duplicate grant check failed", { code: existingGrantError.code });
    fail("/settings/workspace/financial-access", "Akses yang sudah ada tidak dapat diverifikasi. Coba lagi.");
  }
  if (existingGrant) fail("/settings/workspace/financial-access", "Anggota ini sudah memiliki kapabilitas aktif tersebut.");

  const { error } = await context.supabase.from("finance_permission_grants").insert({
    member_id: memberId,
    capability,
    granted_by: context.user.id,
  });
  if (error) {
    console.error("[finance] capability grant failed", { code: error.code });
    fail("/settings/workspace/financial-access", error.code === "23505"
      ? "Anggota ini sudah memiliki kapabilitas aktif tersebut."
      : "Akses tidak dapat diberikan. Periksa izin atau status anggota.");
  }
  refreshFinance();
  saved(`/settings/workspace/financial-access?member_id=${encodeURIComponent(memberId)}&capability=${encodeURIComponent(capability)}`);
}

export async function revokeFinanceCapability(form: FormData) {
  const context = await requireFinance("finance.access.manage", "/settings/workspace/financial-access");
  const id = text(form, "id");
  if (!uuid.safeParse(id).success) fail("/settings/workspace/financial-access", "Grant akses tidak valid.");
  const { data: revokedGrant, error } = await context.supabase.from("finance_permission_grants")
    .update({ revoked_by: context.user.id, revoked_at: new Date().toISOString() })
    .eq("id", id)
    .is("revoked_at", null)
    .select("member_id,capability")
    .maybeSingle();
  if (error) {
    console.error("[finance] capability revocation failed", { code: error.code });
    fail("/settings/workspace/financial-access", "Akses tidak dapat dicabut.");
  }
  if (!revokedGrant) fail("/settings/workspace/financial-access", "Akses tidak berubah. Grant mungkin sudah dicabut atau tidak ditemukan.");
  refreshFinance();
  saved(`/settings/workspace/financial-access?member_id=${encodeURIComponent(revokedGrant.member_id)}&capability=${encodeURIComponent(revokedGrant.capability)}`);
}

export async function finalizeFinanceReport(form: FormData) {
  const context = await requireFinance("finance.report.export", "/finance/reports");
  const reportId = text(form, "report_id");
  const reportType = text(form, "report_type");
  const start = text(form, "period_start");
  const end = text(form, "period_end");
  const accountId = text(form, "account_id");
  const categoryId = text(form, "category_id");
  const clientId = text(form, "client_id");
  const allowedTypes = ["profit_loss", "cash_flow", "income", "expense", "account"];
  if ((reportId && !uuid.safeParse(reportId).success)
    || (!reportId && !allowedTypes.includes(reportType))
    || !isRealDate(start)
    || !isRealDate(end)
    || end < start
    || (accountId && !uuid.safeParse(accountId).success)
    || (categoryId && !uuid.safeParse(categoryId).success)
    || (clientId && !uuid.safeParse(clientId).success)) {
    fail("/finance/reports", "Periksa kembali jenis laporan, periode, dan filter sebelum finalisasi.");
  }
  const { data: versionId, error } = await context.supabase.rpc("finalize_finance_report", {
    p_report_type: reportType || "profit_loss",
    p_start: start,
    p_end: end,
    p_account_id: accountId || null,
    p_category_id: categoryId || null,
    p_client_id: clientId || null,
    p_report_id: reportId || null,
  });
  if (error || typeof versionId !== "string" || !uuid.safeParse(versionId).success) {
    console.error("[finance] report snapshot finalization failed", { code: error?.code ?? "no_version_id" });
    fail("/finance/reports", "Snapshot laporan gagal dibuat. Periksa akses dan data, lalu coba lagi.");
  }
  const { data: version, error: versionError } = await context.supabase
    .from("finance_report_versions")
    .select("report_id")
    .eq("id", versionId)
    .single();
  if (versionError || !version) {
    console.error("[finance] finalized report version lookup failed", { code: versionError?.code ?? "no_version" });
    fail("/finance/reports", "Snapshot tersimpan, tetapi halaman versinya belum dapat dibuka.");
  }
  revalidatePath("/finance/reports");
  redirect(`/finance/reports/${version.report_id}/${versionId}`);
}

export async function queueFinanceReportExport(form: FormData) {
  const context = await requireFinance("finance.report.export", "/finance/reports");
  const versionId = text(form, "version_id");
  const fileFormat = text(form, "file_format");
  if (!uuid.safeParse(versionId).success || !["pdf", "xlsx", "csv"].includes(fileFormat)) {
    fail("/finance/reports", "Versi atau format ekspor tidak valid.");
  }
  const { data, error } = await context.supabase.rpc("queue_finance_report_export", {
    p_version_id: versionId,
    p_format: fileFormat,
  });
  if (error || !data || typeof data !== "object" || !("id" in data)) {
    console.error("[finance] report export queue failed", { code: error?.code ?? "no_export_job" });
    fail("/finance/reports", "Ekspor tidak dapat dimasukkan ke antrean.");
  }
  const { data: version, error: versionError } = await context.supabase
    .from("finance_report_versions")
    .select("report_id")
    .eq("id", versionId)
    .single();
  if (versionError || !version) {
    console.error("[finance] queued export version lookup failed", { code: versionError?.code ?? "no_version" });
    fail("/finance/reports", "Ekspor diminta, tetapi halaman laporan belum dapat dibuka.");
  }
  revalidatePath(`/finance/reports/${version.report_id}/${versionId}`);
  redirect(`/finance/reports/${version.report_id}/${versionId}`);
}
