"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";
import { canManageOperationalArchives } from "@/lib/workspace-permissions";
import { getGoogleDriveAccessToken } from "@/lib/google-drive";
import { getUserFinancePermissions, hasFinanceCapability } from "@/lib/finance";
import type { FinanceRequirement } from "@/lib/finance";
import { encodeInvoiceSignatureFile, InvoiceSignatureFileError } from "@/lib/invoice-signature-upload";

const value = (form: FormData, key: string) => typeof form.get(key) === "string" ? String(form.get(key)).trim() : "";
function fail(path: string, message: string): never { redirect(`${path}${path.includes("?") ? "&" : "?"}error=${encodeURIComponent(message)}`); }
function saved(path: string, result: string): never { redirect(`${path}${path.includes("?") ? "&" : "?"}result=${encodeURIComponent(result)}`); }
function refreshDocuments() { revalidatePath("/documents"); revalidatePath("/documents/invoices"); }

async function requireInvoicePermission(permission: FinanceRequirement, path: string) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) redirect("/login");
  const result = await getUserFinancePermissions(ctx.supabase, ctx.user.id);
  if (result.status !== "success") fail(path, "Izin keuangan gagal diverifikasi. Coba lagi.");
  if (!hasFinanceCapability(result.permissions, permission)) {
    fail(path, "Anda tidak memiliki izin untuk melakukan tindakan ini.");
  }
  return { ...ctx, financePermissions: result.permissions };
}

export async function updateDocumentMetadataAction(documentId: string, form: FormData) {
  const ctx = await getActiveWorkspaceContext(); if (!ctx) redirect("/login");
  const parsed = z.object({
    name: z.string().trim().min(1).max(255),
    description: z.string().max(2000),
    category_id: z.string().trim().min(1).max(80),
    client_id: z.union([z.literal(""), z.string().uuid()]),
    invoice_id: z.union([z.literal(""), z.string().uuid()]),
    tags: z.string().max(1000),
    status: z.enum(["active", "archived"]),
  }).safeParse(Object.fromEntries(["name","description","category_id","client_id","invoice_id","tags","status"].map(key => [key, value(form,key)])));
  if (!parsed.success) fail(`/documents/${documentId}`, "Periksa nama, deskripsi, dan relasi dokumen.");
  const tags = Array.from(new Set(parsed.data.tags.split(",").map(tag => tag.trim()).filter(Boolean)));
  if (tags.length > 20 || tags.some(tag => tag.length > 40)) fail(`/documents/${documentId}`, "Gunakan maksimal 20 tag, masing-masing maksimal 40 karakter.");
  const { data: current } = await ctx.supabase.from("agency_documents").select("name,description,category_id,client_id,invoice_id,archived_at,drive_file_id").eq("id",documentId).maybeSingle();
  if (!current) fail(`/documents/${documentId}`,"Dokumen tidak ditemukan.");
  const { data: currentTags, error: tagsError } = await ctx.supabase.from("agency_documents").select("tags").eq("id",documentId).maybeSingle();
  const supportsExtendedMetadata = !tagsError;
  if (tagsError && tagsError.code !== "42703") fail(`/documents/${documentId}`, "Metadata dokumen gagal dimuat; tidak ada perubahan yang disimpan.");
  const currentStatus = current.archived_at ? "archived" : "active";
  if (parsed.data.status !== currentStatus && !await canManageOperationalArchives(ctx.supabase)) {
    fail(`/documents/${documentId}`, "Hanya owner atau admin dengan kapabilitas arsip yang dapat mengarsipkan atau memulihkan dokumen.");
  }
  if (!supportsExtendedMetadata && (parsed.data.category_id !== current.category_id || tags.length > 0 || parsed.data.status !== currentStatus)) {
    fail(`/documents/${documentId}`, "Migrasi metadata dokumen belum diterapkan di database. Perubahan dasar tetap tersedia; kategori, tag, dan status melalui editor memerlukan migrasi terbaru.");
  }
  let driveChanged = false;
  if (current.drive_file_id) {
    let accessToken: string;
    try { accessToken = await getGoogleDriveAccessToken(); }
    catch { fail(`/documents/${documentId}`,"Otorisasi Google Drive perlu diperbarui; metadata belum diubah."); }
    const driveResponse=await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(current.drive_file_id)}?fields=id,name,description`,{method:"PATCH",headers:{Authorization:`Bearer ${accessToken!}`,"content-type":"application/json"},body:JSON.stringify({name:parsed.data.name,description:parsed.data.description}),cache:"no-store"});
    if(!driveResponse.ok)fail(`/documents/${documentId}`,"File Drive tidak dapat diperbarui; metadata belum diubah.");
    driveChanged=true;
  }
  const { error } = supportsExtendedMetadata
    ? await ctx.supabase.rpc("update_agency_document_metadata", {
      p_document_id: documentId,
      p_name: parsed.data.name,
      p_description: parsed.data.description,
      p_client_id: parsed.data.client_id || null,
      p_invoice_id: parsed.data.invoice_id || null,
      p_category_id: parsed.data.category_id,
      p_tags: tags,
      p_archived: parsed.data.status === "archived",
    })
    : await ctx.supabase.rpc("update_agency_document_metadata", {
      p_document_id: documentId,
      p_name: parsed.data.name,
      p_description: parsed.data.description,
      p_client_id: parsed.data.client_id || null,
      p_invoice_id: parsed.data.invoice_id || null,
    });
  if (error) {
    if(driveChanged&&current.drive_file_id){
      try { const accessToken=await getGoogleDriveAccessToken(); await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(current.drive_file_id)}`,{method:"PATCH",headers:{Authorization:`Bearer ${accessToken}`,"content-type":"application/json"},body:JSON.stringify({name:current.name,description:current.description}),cache:"no-store"}); } catch { /* Leave the original Drive change in place if rollback authorization is unavailable. */ }
    }
    fail(`/documents/${documentId}`, "Metadata tidak dapat diperbarui. Pastikan client dan invoice cocok.");
  }
  refreshDocuments(); saved(`/documents/${documentId}`, "metadata-updated");
}

export async function archiveDocumentAction(documentId: string) {
  const ctx = await getActiveWorkspaceContext(); if (!ctx) redirect("/login");
  if (!await canManageOperationalArchives(ctx.supabase)) fail(`/documents/${documentId}`, "Hanya owner atau admin dengan kapabilitas arsip yang dapat mengarsipkan dokumen.");
  const { error } = await ctx.supabase.rpc("set_agency_document_archive", { p_document_id: documentId, p_archived: true });
  if (error) fail(`/documents/${documentId}`, "Dokumen tidak dapat diarsipkan.");
  refreshDocuments(); saved("/documents", "document-archived");
}

export async function restoreDocumentAction(documentId: string) {
  const ctx = await getActiveWorkspaceContext(); if (!ctx) redirect("/login");
  if (!await canManageOperationalArchives(ctx.supabase)) fail("/documents?archived=1", "Hanya owner atau admin dengan kapabilitas arsip yang dapat memulihkan dokumen.");
  const { error } = await ctx.supabase.rpc("set_agency_document_archive", { p_document_id: documentId, p_archived: false });
  if (error) fail("/documents?archived=1", "Dokumen tidak dapat dipulihkan.");
  refreshDocuments(); saved("/documents", "document-restored");
}

const invoiceSchema = z.object({
  invoice_id: z.union([z.literal(""), z.string().uuid()]),
  client_id: z.string().uuid(),
  client_package_id: z.union([z.literal(""), z.string().uuid()]),
  invoice_date: z.string().date(), due_date: z.string().date(), service_period: z.string().max(120),
  service_period_start: z.union([z.literal(""), z.string().date()]), service_period_end: z.union([z.literal(""), z.string().date()]),
  discount: z.coerce.number().finite().min(0).max(1e12), tax_rate: z.coerce.number().finite().min(0).max(1),
  notes: z.string().max(2000), items_json: z.string().min(2).max(30000), remove_signature: z.enum(["true", "false"]),
});

export async function saveInvoiceDraftAction(form: FormData) {
  const parsed = invoiceSchema.safeParse(Object.fromEntries(["invoice_id","client_id","client_package_id","invoice_date","due_date","service_period","service_period_start","service_period_end","discount","tax_rate","notes","items_json","remove_signature"].map(key => [key, value(form,key)])));
  if (!parsed.success) fail("/documents/invoices/new", "Periksa data invoice dan item layanan.");
  const isEditing = Boolean(parsed.data.invoice_id);
  const invoicePath = isEditing ? `/documents/invoices/${encodeURIComponent(parsed.data.invoice_id)}/edit` : "/documents/invoices/new";
  const ctx = await requireInvoicePermission(
    isEditing ? "finance.transaction.edit_draft" : "finance.transaction.write",
    invoicePath,
  );
  let items: unknown;
  try { items = JSON.parse(parsed.data.items_json); } catch { fail("/documents/invoices/new", "Daftar item invoice tidak valid."); }
  const itemSchema = z.array(z.object({ description: z.string().trim().min(1).max(500), quantity: z.number().finite().positive().max(100000), unit_price: z.number().finite().min(0).max(1e12) })).min(1).max(50);
  const checkedItems = itemSchema.safeParse(items);
  if (!checkedItems.success) fail("/documents/invoices/new", "Invoice membutuhkan 1–50 item dengan jumlah dan harga yang valid.");
  const signatureFile = form.get("signature_file");
  if (typeof signatureFile === "string" && signatureFile !== "") fail(invoicePath, "File tanda tangan tidak valid.");
  let signatureImage: unknown = null;
  if (signatureFile && typeof signatureFile !== "string" && (signatureFile.size > 0 || signatureFile.name)) {
    if (parsed.data.remove_signature === "true") fail(invoicePath, "Pilih file tanda tangan baru atau hapus file, bukan keduanya.");
    try {
      signatureImage = await encodeInvoiceSignatureFile(signatureFile);
    } catch (error) {
      if (!(error instanceof InvoiceSignatureFileError)) throw error;
      const message = error.code === "invoice_signature_file_too_large"
        ? "Ukuran file tanda tangan maksimal 256 KB."
        : error.code === "invoice_signature_file_type_not_supported"
          ? "Gunakan file PNG atau JPG untuk tanda tangan."
          : "File tanda tangan tidak valid atau rusak.";
      fail(invoicePath, message);
    }
  } else if (parsed.data.remove_signature === "true") {
    signatureImage = {};
  }
  if (parsed.data.due_date < parsed.data.invoice_date || (parsed.data.service_period_start && parsed.data.service_period_end && parsed.data.service_period_start > parsed.data.service_period_end)) fail("/documents/invoices/new", "Periksa tanggal jatuh tempo dan periode layanan.");
  const { data, error } = await ctx.supabase.rpc("save_invoice_draft_with_signature", {
    p_invoice_id: parsed.data.invoice_id || null, p_client_id: parsed.data.client_id, p_client_package_id: parsed.data.client_package_id || null,
    p_invoice_date: parsed.data.invoice_date, p_due_date: parsed.data.due_date, p_service_period: parsed.data.service_period,
    p_service_period_start: parsed.data.service_period_start || null, p_service_period_end: parsed.data.service_period_end || null,
    p_discount: parsed.data.discount, p_tax_rate: parsed.data.tax_rate, p_notes: parsed.data.notes, p_items: checkedItems.data, p_signature_image: signatureImage,
  });
  const invoice = Array.isArray(data) ? data[0] : data;
  if (error || !invoice?.out_invoice_id) fail(parsed.data.invoice_id ? `/documents/invoices/${parsed.data.invoice_id}/edit` : "/documents/invoices/new", "Draft invoice tidak dapat disimpan. Periksa client dan periode paket.");
  refreshDocuments(); redirect(`/documents/invoices/${invoice.out_invoice_id}?result=draft-saved`);
}

export async function cancelInvoiceDraftAction(form: FormData) {
  const id = value(form, "invoice_id"), reason = value(form, "reason");
  const invoicePath = z.string().uuid().safeParse(id).success ? `/documents/invoices/${encodeURIComponent(id)}` : "/documents/invoices";
  const ctx = await requireInvoicePermission("finance.transaction.write", invoicePath);
  if (!z.string().uuid().safeParse(id).success || reason.length < 3 || reason.length > 500) {
    fail(`/documents/invoices/${id}`, "Isi alasan pembatalan draft (3–500 karakter).");
  }
  const { error } = await ctx.supabase.rpc("cancel_invoice_draft", { p_invoice_id: id, p_reason: reason });
  if (error) fail(`/documents/invoices/${id}`, "Draft invoice tidak dapat dibatalkan. Pastikan Anda pemilik draft atau memiliki kapabilitas pembatalan.");
  refreshDocuments(); saved(`/documents/invoices/${id}`, "draft-cancelled");
}

async function enqueueInvoicePdf(ctx: NonNullable<Awaited<ReturnType<typeof getActiveWorkspaceContext>>>, invoiceId: string) {
  const { data: existing } = await ctx.supabase.from("report_pdf_jobs").select("id,status").eq("invoice_id", invoiceId).maybeSingle();
  if (existing?.status === "failed") {
    const { error } = await ctx.supabase.rpc("requeue_report_pdf_job", { p_job_id: existing.id });
    return !error;
  }
  if (existing) return true;
  const { error } = await ctx.supabase.from("report_pdf_jobs").insert({ report_type: "invoice", invoice_id: invoiceId, created_by: ctx.user.id });
  return !error;
}

export async function finalizeInvoiceAction(form: FormData) {
  const id = value(form,"invoice_id");
  const invoicePath = z.string().uuid().safeParse(id).success ? `/documents/invoices/${encodeURIComponent(id)}` : "/documents/invoices";
  const ctx = await requireInvoicePermission("finance.transaction.post", invoicePath);
  const { error } = await ctx.supabase.rpc("finalize_invoice", { p_invoice_id: id });
  if (error) fail(`/documents/invoices/${id}`, error.message.includes("agency_billing_profile_incomplete") ? "Lengkapi identitas dan rekening agency pada Billing Settings sebelum menerbitkan invoice." : "Invoice belum dapat diterbitkan. Periksa item dan konfigurasi billing.");
  const pdfQueued = hasFinanceCapability(ctx.financePermissions, "finance.report.export")
    && await enqueueInvoicePdf(ctx,id);
  refreshDocuments();
  saved(`/documents/invoices/${id}`, pdfQueued ? "invoice-issued" : "invoice-issued-pdf-queue-error");
}

export async function queueInvoicePdfAction(form: FormData) {
  const id = value(form,"invoice_id");
  const invoicePath = z.string().uuid().safeParse(id).success ? `/documents/invoices/${encodeURIComponent(id)}` : "/documents/invoices";
  const ctx = await requireInvoicePermission("finance.report.export", invoicePath);
  const { data: invoice } = await ctx.supabase.from("invoices").select("id,status").eq("id",id).maybeSingle();
  if (!invoice || invoice.status === "draft" || invoice.status === "cancelled") fail(`/documents/invoices/${id}`, "PDF hanya dapat dibuat untuk invoice yang sudah diterbitkan.");
  if (!await enqueueInvoicePdf(ctx,id)) fail(`/documents/invoices/${id}`, "PDF queue belum tersedia. Periksa migration dan worker.");
  refreshDocuments(); saved(`/documents/invoices/${id}`, "pdf-queued");
}

export async function recordInvoicePaymentAction(form: FormData) {
  const id = value(form,"invoice_id"), amount = Number(value(form,"amount")), method = value(form,"method"), paidAt = value(form,"paid_at"), notes = value(form,"notes"), proof = value(form,"proof_document_id");
  const invoicePath = z.string().uuid().safeParse(id).success ? `/documents/invoices/${encodeURIComponent(id)}` : "/documents/invoices";
  const ctx = await requireInvoicePermission("finance.transaction.write", invoicePath);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e12 || !/^\d{4}-\d{2}-\d{2}$/.test(paidAt) || method.length < 1 || method.length > 80 || notes.length > 2000 || (proof && !z.string().uuid().safeParse(proof).success)) fail(`/documents/invoices/${id}`, "Periksa tanggal, nominal, metode, dan bukti pembayaran.");
  const { error } = await ctx.supabase.rpc("record_invoice_payment", { p_invoice_id: id, p_paid_at: paidAt, p_amount: amount, p_method: method, p_notes: notes, p_proof_document_id: proof || null });
  if (error) fail(`/documents/invoices/${id}`, error.message.includes("payment_exceeds_invoice_balance") ? "Nominal melebihi sisa tagihan." : "Pembayaran tidak dapat dicatat. Periksa saldo dan bukti yang dipilih.");
  refreshDocuments(); saved(`/documents/invoices/${id}`, "payment-recorded");
}

export async function cancelInvoiceAction(form: FormData) {
  const id = value(form,"invoice_id"), reason = value(form,"reason");
  const invoicePath = z.string().uuid().safeParse(id).success ? `/documents/invoices/${encodeURIComponent(id)}` : "/documents/invoices";
  const ctx = await requireInvoicePermission("finance.transaction.void", invoicePath);
  if (reason.length > 500) fail(`/documents/invoices/${id}`, "Alasan pembatalan maksimal 500 karakter.");
  const { error } = await ctx.supabase.rpc("cancel_invoice", { p_invoice_id: id, p_reason: reason });
  if (error) fail(`/documents/invoices/${id}`, "Invoice tidak dapat dibatalkan. Pastikan belum ada pembayaran tercatat.");
  refreshDocuments(); saved(`/documents/invoices/${id}`, "invoice-cancelled");
}

export async function createInvoiceRevisionAction(form: FormData) {
  const id=value(form,"invoice_id"),reason=value(form,"reason");
  const invoicePath=z.string().uuid().safeParse(id).success?`/documents/invoices/${encodeURIComponent(id)}`:"/documents/invoices";
  const ctx=await requireInvoicePermission("finance.transaction.void",invoicePath);
  if(reason.length<1||reason.length>500)fail(`/documents/invoices/${id}`,"Isi alasan revisi (maksimal 500 karakter).");
  const {data,error}=await ctx.supabase.rpc("create_invoice_revision",{p_invoice_id:id,p_reason:reason});
  if(error||typeof data!=="string")fail(`/documents/invoices/${id}`,"Revisi tidak dapat dibuat. Pastikan invoice belum memiliki pembayaran dan masih dapat direvisi.");
  refreshDocuments();redirect(`/documents/invoices/${data}?result=revision-created`);
}
