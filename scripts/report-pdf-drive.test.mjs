import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import {
  completeReportPdfJob,
  reportPdfDriveCategory,
  resolveReportPdfDriveFolder,
  saveInvoicePdfDriveFileId,
  uploadReportPdfThenComplete,
  uploadReportPdfToDrive,
} from "./report-pdf-drive.mjs";

const backgroundWorkerSource = await readFile(new URL("./background-worker.mjs", import.meta.url), "utf8");

function loadProcessPdfJob(dependencies) {
  const startMarker = "async function processPdfJob(job) {";
  const endMarker = "\nasync function processFinanceReportExport(job) {";
  const start = backgroundWorkerSource.indexOf(startMarker);
  const end = backgroundWorkerSource.indexOf(endMarker, start);
  assert.notEqual(start, -1, "processPdfJob must exist in background-worker.mjs");
  assert.notEqual(end, -1, "processPdfJob must end before processFinanceReportExport");
  assert.equal(backgroundWorkerSource.indexOf(startMarker, start + startMarker.length), -1);

  return runInNewContext(
    `${backgroundWorkerSource.slice(start, end)}\nprocessPdfJob`,
    { ...dependencies, Buffer, Error },
  );
}

function createPdfWorkerHarness({ storageError = null, driveError = null, completionError = null } = {}) {
  const operations = [];
  const jobState = { status: "processing", filePath: null, lastError: null };
  const invoice = {
    id: "invoice-123",
    invoice_number: "INV-123",
    client_id: "client-12345678",
    client_snapshot: { brand_name: "Test Client" },
  };
  const invoiceDriveFile = {
    id: "drive-file-123",
    name: "INV-123.pdf",
    mimeType: "application/pdf",
    size: "512",
    webViewLink: "https://drive.example.test/file",
  };
  const pdf = Buffer.alloc(512, 0x20);
  Buffer.from("%PDF-").copy(pdf);
  let invoiceDriveFileId = null;
  let storedPdf = null;

  const supabase = {
    storage: {
      from(bucket) {
        assert.equal(bucket, "agency-reports");
        return {
          async upload(filePath, contents) {
            operations.push("storage-upload");
            if (storageError) return { error: storageError };
            jobState.filePath = filePath;
            storedPdf = Buffer.from(contents);
            return { error: null };
          },
        };
      },
    },
    from(table) {
      let updateValues = null;
      const query = {
        select() { return this; },
        update(values) {
          updateValues = values;
          if (table === "report_pdf_jobs") {
            operations.push(values.status === "completed" ? "completion-update" : "retry-update");
          }
          return this;
        },
        eq() { return this; },
        order() { return this; },
        limit() { return this; },
        async maybeSingle() {
          if (table === "invoice_revisions") {
            return {
              data: {
                snapshot: {
                  invoice: {
                    agency_snapshot: {},
                    client_snapshot: {},
                    totals_snapshot: {},
                  },
                  items: [],
                },
              },
              error: null,
            };
          }
          if (table === "document_categories") {
            operations.push("drive-category-lookup");
            return { data: { id: "invoices", drive_folder_id: "category-folder" }, error: null };
          }
          if (table === "report_pdf_jobs" && updateValues?.status === "completed") {
            if (completionError) return { data: null, error: completionError };
            jobState.status = "completed";
            jobState.filePath = updateValues.file_path;
            jobState.lastError = updateValues.last_error;
            operations.push("completion-persisted");
            return { data: { id: "job-123" }, error: null };
          }
          throw new Error(`unexpected_maybe_single:${table}`);
        },
        async single() {
          if (table === "invoices" && !updateValues) return { data: invoice, error: null };
          throw new Error(`unexpected_single:${table}`);
        },
        upsert(values) {
          assert.equal(table, "agency_documents");
          assert.equal(values.drive_file_id, invoiceDriveFile.id);
          operations.push("agency-documents-upsert");
          return Promise.resolve({ error: null });
        },
        then(resolve, reject) {
          if (table === "invoices" && updateValues?.pdf_drive_file_id) {
            invoiceDriveFileId = updateValues.pdf_drive_file_id;
            operations.push("invoice-drive-id-persisted");
          } else if (table === "report_pdf_jobs" && updateValues?.status !== "completed") {
            jobState.status = updateValues.status;
            jobState.lastError = updateValues.last_error;
            operations.push("retry-persisted");
          } else {
            throw new Error(`unexpected_update:${table}`);
          }
          return Promise.resolve({ error: null }).then(resolve, reject);
        },
      };
      return query;
    },
  };

  const run = loadProcessPdfJob({
    process: { env: { GOOGLE_DRIVE_ROOT_FOLDER_ID: "root-folder" } },
    workerEnv: { CHROMIUM_EXECUTABLE_PATH: "mock-chromium" },
    driveEnabled: true,
    supabase,
    chromium: {
      async launch() {
        return {
          async newPage() {
            return {
              async setContent() {},
              async pdf() {
                operations.push("pdf-rendered");
                return pdf;
              },
            };
          },
          async close() {},
        };
      },
    },
    invoiceHtml: () => "<html>mock invoice</html>",
    googleAccessToken: async () => "mock-token",
    findOrCreateDriveFolder: async () => "client-folder",
    reportPdfDriveCategory,
    resolveReportPdfDriveFolder,
    uploadReportPdfToDrive: async () => {
      operations.push("drive-upload");
      if (driveError) throw driveError;
      return invoiceDriveFile;
    },
    saveInvoicePdfDriveFileId,
    uploadReportPdfThenComplete,
    completeReportPdfJob,
    safeWorkerErrorCode: (error, fallback) => error?.message || fallback,
    log: () => {},
  });

  return {
    run: () => run({
      id: "job-123",
      report_type: "invoice",
      invoice_id: invoice.id,
      created_by: "user-123",
      attempt_count: 0,
    }),
    operations,
    jobState,
    get storedPdf() { return storedPdf; },
    get invoiceDriveFileId() { return invoiceDriveFileId; },
  };
}

function categorySupabase(categoryRow, options = {}) {
  const calls = [];
  const client = {
    from(table) {
      calls.push({ operation: "from", table });
      return {
        select() {
          calls.push({ operation: "select" });
          return this;
        },
        eq(column, value) {
          calls.push({ operation: "eq", column, value });
          return this;
        },
        maybeSingle: async () => ({ data: categoryRow, error: options.lookupError ?? null }),
        update(values) {
          calls.push({ operation: "update", values });
          return this;
        },
        then(resolve) {
          return Promise.resolve({ error: options.saveError ?? null }).then(resolve);
        },
      };
    },
  };
  return { client, calls };
}

function reportPdfJobSupabase({ data = { id: "job-id" }, error = null } = {}) {
  const calls = [];
  const client = {
    from(table) {
      calls.push({ operation: "from", table });
      return {
        update(values) {
          calls.push({ operation: "update", values });
          return this;
        },
        eq(column, value) {
          calls.push({ operation: "eq", column, value });
          return this;
        },
        select(columns) {
          calls.push({ operation: "select", columns });
          return this;
        },
        maybeSingle: async () => {
          calls.push({ operation: "maybeSingle" });
          return { data, error };
        },
      };
    },
  };
  return { client, calls };
}

test("maps each supported report type to its category", () => {
  assert.equal(reportPdfDriveCategory("invoice"), "invoices");
  assert.equal(reportPdfDriveCategory("monthly"), "reports");
  assert.equal(reportPdfDriveCategory("social"), "reports");
});

test("rejects unsupported report types", async t => {
  for (const reportType of ["unknown", null, ""]) {
    await t.test(String(reportType), () => {
      assert.throws(
        () => reportPdfDriveCategory(reportType),
        { message: "report_type_not_supported" },
      );
    });
  }
});

test("routes invoice PDFs to the invoice category folder", async () => {
  const category = reportPdfDriveCategory("invoice");
  const { client } = categorySupabase({ id: category, drive_folder_id: null });
  let folderArgs;
  const folderId = await resolveReportPdfDriveFolder({
    supabase: client,
    category,
    token: "test-token",
    rootFolderId: "root-id",
    findOrCreateDriveFolder: async (...args) => {
      folderArgs = args;
      return "invoice-folder-id";
    },
  });
  assert.equal(folderId, "invoice-folder-id");
  assert.deepEqual(folderArgs, ["test-token", "01 Invoices & Payment Proofs", "root-id"]);
});

test("routes monthly and social reports to the reports category folder", async t => {
  for (const reportType of ["monthly", "social"]) {
    await t.test(reportType, async () => {
      const category = reportPdfDriveCategory(reportType);
      const { client } = categorySupabase({ id: category, drive_folder_id: null });
      let folderArgs;
      await resolveReportPdfDriveFolder({
        supabase: client,
        category,
        token: "test-token",
        rootFolderId: "root-id",
        findOrCreateDriveFolder: async (...args) => {
          folderArgs = args;
          return "reports-folder-id";
        },
      });
      assert.deepEqual(folderArgs, ["test-token", "07 Reports & Deliverables", "root-id"]);
    });
  }
});

test("reuses a saved category folder without creating it again", async () => {
  const { client } = categorySupabase({ id: "reports", drive_folder_id: "existing-folder-id" });
  let creations = 0;
  const folderId = await resolveReportPdfDriveFolder({
    supabase: client,
    category: "reports",
    token: "test-token",
    rootFolderId: "root-id",
    findOrCreateDriveFolder: async () => {
      creations++;
      return "new-folder-id";
    },
  });
  assert.equal(folderId, "existing-folder-id");
  assert.equal(creations, 0);
});

test("fails explicitly if saving a newly created category folder fails", async () => {
  const { client } = categorySupabase({ id: "reports", drive_folder_id: null }, { saveError: { code: "XX000" } });
  await assert.rejects(
    resolveReportPdfDriveFolder({
      supabase: client,
      category: "reports",
      token: "test-token",
      rootFolderId: "root-id",
      findOrCreateDriveFolder: async (_token, _name, parentId) => {
        assert.equal(parentId, "root-id");
        return "new-folder-id";
      },
    }),
    { message: "drive_category_folder_save_failed" },
  );
});

test("fails explicitly when updating an invoice Drive file ID fails", async () => {
  const supabase = {
    from(table) {
      assert.equal(table, "invoices");
      return {
        update(values) {
          assert.deepEqual(values, { pdf_drive_file_id: "drive-file-id" });
          return this;
        },
        eq(column, value) {
          assert.equal(column, "id");
          assert.equal(value, "invoice-id");
          return Promise.resolve({ error: { code: "XX000" } });
        },
      };
    },
  };
  await assert.rejects(
    saveInvoicePdfDriveFileId(supabase, "invoice-id", "drive-file-id"),
    { message: "invoice_drive_file_id_update_failed" },
  );
});

test("retries update the existing PDF found by babePdfJobId instead of creating a duplicate", async () => {
  const files = new Map();
  const methods = [];
  let nextId = 0;
  const fetchImpl = async (url, options = {}) => {
    methods.push(options.method ?? "GET");
    if (url.startsWith("https://www.googleapis.com/drive/v3/files?")) {
      const query = new URL(url).searchParams.get("q");
      const jobId = query.match(/value='([^']+)'/)[1];
      return {
        ok: true,
        json: async () => ({
          files: [...files.values()].filter(file => file.appProperties.babePdfJobId === jobId),
        }),
      };
    }

    const body = options.body.toString();
    const metadataText = body.split("\r\n\r\n")[1].split("\r\n--")[0];
    const metadata = JSON.parse(metadataText);
    const existingId = url.match(/\/files\/([^?]+)/)?.[1];
    const id = existingId ? decodeURIComponent(existingId) : `drive-file-${++nextId}`;
    const file = { id, ...metadata, size: "512" };
    files.set(id, file);
    return { ok: true, json: async () => file };
  };
  const input = {
    token: "mock-token",
    jobId: "job-123",
    folderId: "reports-folder",
    fileMetadata: {
      name: "Monthly Report.pdf",
      mimeType: "application/pdf",
      appProperties: { babePdfJobId: "job-123" },
    },
    pdf: Buffer.from("%PDF-mock"),
    fetchImpl,
  };

  const first = await uploadReportPdfToDrive(input);
  const retry = await uploadReportPdfToDrive(input);

  assert.equal(first.id, retry.id);
  assert.equal(nextId, 1);
  assert.equal(files.size, 1);
  assert.deepEqual(methods, ["GET", "POST", "GET", "PATCH"]);
});

test("Storage and Drive success completes exactly once after both operations", async () => {
  const operations = [];
  let completionCalls = 0;
  let completedWith;

  await uploadReportPdfThenComplete({
    uploadToStorage: async () => { operations.push("storage"); },
    driveEnabled: true,
    syncDrive: async () => { operations.push("drive"); },
    completeJob: async error => {
      operations.push("complete");
      completionCalls++;
      completedWith = error;
    },
  });

  assert.deepEqual(operations, ["storage", "drive", "complete"]);
  assert.equal(completionCalls, 1);
  assert.equal(completedWith, null);
});

test("Drive failure preserves the Storage PDF and completes exactly once with the warning error", async () => {
  let storedPdf = null;
  const operations = [];
  let completionCalls = 0;
  let completedWith;

  await uploadReportPdfThenComplete({
    uploadToStorage: async () => {
      operations.push("storage");
      storedPdf = Buffer.from("%PDF-persisted");
    },
    driveEnabled: true,
    syncDrive: async () => {
      operations.push("drive");
      await saveInvoicePdfDriveFileId({
        from() {
          return {
            update() { return this; },
            eq() { return Promise.resolve({ error: { code: "XX000" } }); },
          };
        },
      }, "invoice-id", "drive-file-id");
    },
    completeJob: async error => {
      operations.push("complete");
      completionCalls++;
      completedWith = error;
    },
  });

  assert.deepEqual(operations, ["storage", "drive", "complete"]);
  assert.equal(completionCalls, 1);
  assert.equal(storedPdf.toString(), "%PDF-persisted");
  assert.equal(completedWith.message, "invoice_drive_file_id_update_failed");
});

test("a Storage upload failure prevents Drive sync and job completion", async () => {
  const operations = [];
  let driveCalls = 0;
  let completionCalls = 0;
  await assert.rejects(
    uploadReportPdfThenComplete({
      uploadToStorage: async () => {
        operations.push("storage");
        throw new Error("report_pdf_upload_failed");
      },
      driveEnabled: true,
      syncDrive: async () => {
        operations.push("drive");
        driveCalls++;
      },
      completeJob: async () => { completionCalls++; },
    }),
    { message: "report_pdf_upload_failed" },
  );
  assert.deepEqual(operations, ["storage"]);
  assert.equal(driveCalls, 0);
  assert.equal(completionCalls, 0);
});

test("a completion callback failure propagates after exactly one callback attempt", async () => {
  const callbackError = new Error("report_pdf_completion_failed");
  const operations = [];
  let completionCalls = 0;

  await assert.rejects(
    uploadReportPdfThenComplete({
      uploadToStorage: async () => { operations.push("storage"); },
      driveEnabled: true,
      syncDrive: async () => { operations.push("drive"); },
      completeJob: async error => {
        operations.push("complete");
        completionCalls++;
        assert.equal(error, null);
        throw callbackError;
      },
    }),
    error => error === callbackError,
  );

  assert.deepEqual(operations, ["storage", "drive", "complete"]);
  assert.equal(completionCalls, 1);
});

test("job completion updates one processing row after Storage succeeds", async () => {
  const operations = [];
  const { client, calls } = reportPdfJobSupabase();

  await uploadReportPdfThenComplete({
    uploadToStorage: async () => { operations.push("storage"); },
    driveEnabled: false,
    syncDrive: async () => { operations.push("drive"); },
    completeJob: async driveError => {
      operations.push("complete");
      assert.equal(driveError, null);
      await completeReportPdfJob({
        supabase: client,
        jobId: "job-id",
        filePath: "monthly/version-id.pdf",
        driveWarning: null,
      });
    },
  });

  assert.deepEqual(operations, ["storage", "complete"]);
  assert.deepEqual(calls.map(call => call.operation), [
    "from",
    "update",
    "eq",
    "eq",
    "select",
    "maybeSingle",
  ]);
  assert.deepEqual(calls[0], { operation: "from", table: "report_pdf_jobs" });
  assert.equal(calls[1].values.status, "completed");
  assert.equal(calls[1].values.file_path, "monthly/version-id.pdf");
  assert.equal(calls[1].values.last_error, null);
  assert.equal(calls[1].values.locked_until, null);
  assert.equal(Number.isNaN(Date.parse(calls[1].values.updated_at)), false);
  assert.deepEqual(calls.slice(2), [
    { operation: "eq", column: "id", value: "job-id" },
    { operation: "eq", column: "status", value: "processing" },
    { operation: "select", columns: "id" },
    { operation: "maybeSingle" },
  ]);
});

test("job completion fails explicitly when Supabase returns an error", async () => {
  const { client } = reportPdfJobSupabase({ data: null, error: { code: "XX000" } });

  await assert.rejects(
    completeReportPdfJob({
      supabase: client,
      jobId: "job-id",
      filePath: "monthly/version-id.pdf",
      driveWarning: null,
    }),
    { message: "report_pdf_status_update_failed" },
  );
});

test("job completion fails explicitly when no processing row was updated", async () => {
  const { client } = reportPdfJobSupabase({ data: null });

  await assert.rejects(
    completeReportPdfJob({
      supabase: client,
      jobId: "job-id",
      filePath: "monthly/version-id.pdf",
      driveWarning: null,
    }),
    { message: "report_pdf_status_update_failed" },
  );
});

test("processPdfJob uploads to Storage, syncs Drive, and completes afterward", async () => {
  const harness = createPdfWorkerHarness();

  await harness.run();

  assert.equal(harness.jobState.status, "completed");
  assert.equal(harness.jobState.filePath, "invoice/invoice-123.pdf");
  assert.equal(harness.jobState.lastError, null);
  assert.equal(harness.storedPdf.subarray(0, 5).toString(), "%PDF-");
  assert.equal(harness.invoiceDriveFileId, "drive-file-123");
  assert.ok(harness.operations.indexOf("storage-upload") < harness.operations.indexOf("drive-upload"));
  assert.ok(harness.operations.indexOf("drive-upload") < harness.operations.indexOf("completion-update"));
  assert.ok(harness.operations.indexOf("invoice-drive-id-persisted") < harness.operations.indexOf("completion-update"));
  assert.equal(harness.operations.filter(operation => operation === "completion-update").length, 1);
  assert.equal(harness.operations.includes("retry-update"), false);
});

test("processPdfJob completes with a Drive warning and keeps the Storage PDF", async () => {
  const harness = createPdfWorkerHarness({ driveError: new Error("mock_drive_failure") });

  await harness.run();

  assert.equal(harness.jobState.status, "completed");
  assert.equal(harness.storedPdf.subarray(0, 5).toString(), "%PDF-");
  assert.match(harness.jobState.lastError, /private PDF remains available in application storage/);
  assert.ok(harness.operations.indexOf("storage-upload") < harness.operations.indexOf("drive-upload"));
  assert.ok(harness.operations.indexOf("drive-upload") < harness.operations.indexOf("completion-update"));
  assert.equal(harness.operations.filter(operation => operation === "retry-update").length, 0);
});

test("processPdfJob sends Storage failures to retry without Drive or completion", async () => {
  const harness = createPdfWorkerHarness({ storageError: new Error("mock_storage_failure") });

  await harness.run();

  assert.equal(harness.jobState.status, "queued");
  assert.equal(harness.jobState.lastError, "report_pdf_upload_failed");
  assert.equal(harness.operations.includes("drive-upload"), false);
  assert.equal(harness.operations.includes("completion-update"), false);
  assert.equal(harness.operations.filter(operation => operation === "retry-update").length, 1);
});

test("processPdfJob sends completion failures to the existing retry handler", async () => {
  const harness = createPdfWorkerHarness({ completionError: { code: "XX000" } });

  await harness.run();

  assert.equal(harness.jobState.status, "queued");
  assert.equal(harness.jobState.lastError, "report_pdf_status_update_failed");
  assert.ok(harness.operations.indexOf("storage-upload") < harness.operations.indexOf("drive-upload"));
  assert.ok(harness.operations.indexOf("drive-upload") < harness.operations.indexOf("completion-update"));
  assert.ok(harness.operations.indexOf("completion-update") < harness.operations.indexOf("retry-update"));
  assert.equal(harness.operations.includes("completion-persisted"), false);
  assert.equal(harness.operations.filter(operation => operation === "retry-update").length, 1);
});
