const categoryFolderNames = Object.freeze({
  invoices: "01 Invoices & Payment Proofs",
  reports: "07 Reports & Deliverables",
});

export function reportPdfDriveCategory(reportType) {
  switch (reportType) {
    case "invoice":
      return "invoices";
    case "monthly":
    case "social":
      return "reports";
    default:
      throw new Error("report_type_not_supported");
  }
}

export async function resolveReportPdfDriveFolder({
  supabase,
  category,
  token,
  rootFolderId,
  findOrCreateDriveFolder,
}) {
  const folderName = categoryFolderNames[category];
  if (!folderName) throw new Error("drive_category_not_configured");

  const { data: categoryRow, error: categoryError } = await supabase
    .from("document_categories")
    .select("id,drive_folder_id")
    .eq("id", category)
    .maybeSingle();
  if (categoryError || !categoryRow) throw new Error("drive_category_lookup_failed");
  if (categoryRow.drive_folder_id) return categoryRow.drive_folder_id;

  const folderId = await findOrCreateDriveFolder(token, folderName, rootFolderId);
  const { error: saveError } = await supabase
    .from("document_categories")
    .update({ drive_folder_id: folderId })
    .eq("id", category);
  if (saveError) throw new Error("drive_category_folder_save_failed");
  return folderId;
}

export async function uploadReportPdfToDrive({
  token,
  jobId,
  folderId,
  fileMetadata,
  pdf,
  fetchImpl = fetch,
}) {
  const search = new URLSearchParams({
    q: `appProperties has { key='babePdfJobId' and value='${jobId}' } and trashed = false`,
    fields: "files(id,name,webViewLink)",
    pageSize: "10",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });
  const foundResponse = await fetchImpl(`https://www.googleapis.com/drive/v3/files?${search}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!foundResponse.ok) throw new Error("invoice_drive_pdf_lookup_failed");
  const found = await foundResponse.json();
  const existing = found.files?.[0];
  const metadata = existing ? fileMetadata : { ...fileMetadata, parents: [folderId] };
  const boundary = `babe_${jobId.replaceAll("-", "")}`;
  const multipart = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`),
    pdf,
    Buffer.from(`\r\n--${boundary}--`),
  ]);
  const uploadUrl = existing
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existing.id)}?uploadType=multipart&fields=id,name,mimeType,size,webViewLink,parents&supportsAllDrives=true`
    : "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,webViewLink,parents&supportsAllDrives=true";
  const response = await fetchImpl(uploadUrl, {
    method: existing ? "PATCH" : "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": `multipart/related; boundary=${boundary}`,
    },
    body: multipart,
    cache: "no-store",
  });
  if (!response.ok) throw new Error("invoice_drive_pdf_upload_failed");
  return response.json();
}

export async function uploadReportPdfThenComplete({
  uploadToStorage,
  driveEnabled,
  syncDrive,
  completeJob,
}) {
  await uploadToStorage();

  let driveError = null;
  if (driveEnabled) {
    try {
      await syncDrive();
    } catch (error) {
      driveError = error;
    }
  }

  await completeJob(driveError);
  return driveError;
}

export async function completeReportPdfJob({ supabase, jobId, filePath, driveWarning }) {
  const { data, error } = await supabase
    .from("report_pdf_jobs")
    .update({
      status: "completed",
      file_path: filePath,
      last_error: driveWarning,
      locked_until: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", jobId)
    .eq("status", "processing")
    .select("id")
    .maybeSingle();
  if (error || !data) throw new Error("report_pdf_status_update_failed");
  return data;
}

export async function saveInvoicePdfDriveFileId(supabase, invoiceId, fileId) {
  const { error } = await supabase
    .from("invoices")
    .update({ pdf_drive_file_id: fileId })
    .eq("id", invoiceId);
  if (error) throw new Error("invoice_drive_file_id_update_failed");
}
