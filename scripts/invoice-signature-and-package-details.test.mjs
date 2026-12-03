import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { invoicePackageQuotaDetails } from "../src/lib/invoice-package-details.ts";
import { invoiceSignatureImageSchema } from "../src/lib/invoice-signature.ts";
import {
  encodeInvoiceSignatureFile,
  InvoiceSignatureFileError,
  MAX_INVOICE_SIGNATURE_FILE_BYTES,
} from "../src/lib/invoice-signature-upload.ts";

test("invoice package details preserve each service and its included quota", () => {
  assert.deepEqual(invoicePackageQuotaDetails([
    { content_type: "Instagram Reels", quota: 4 },
    { content_type: "Instagram Feed", quota: 12 },
  ]), [
    { content_type: "Instagram Feed", quota: 12 },
    { content_type: "Instagram Reels", quota: 4 },
  ]);
});

test("invoice package details reject malformed quota data instead of hiding it", () => {
  assert.throws(
    () => invoicePackageQuotaDetails([{ content_type: "Reels", quota: -1 }]),
    /invoice_package_quota_invalid/,
  );
});

test("invoice signature uploads allow only bounded raster image data", () => {
  assert.equal(invoiceSignatureImageSchema.safeParse({
    mime_type: "image/png",
    data: "iVBORw0KGgo=",
  }).success, true);
  assert.equal(invoiceSignatureImageSchema.safeParse({
    mime_type: "image/svg+xml",
    data: "<svg onload='alert(1)'/>",
  }).success, false);
  assert.equal(invoiceSignatureImageSchema.safeParse({
    mime_type: "image/jpeg",
    data: "not-base64",
  }).success, false);
});

test("invoice signature upload checks the actual image bytes and caps file size", async () => {
  const pngBytes = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4////fwAJ+wP9KobjigAAAABJRU5ErkJggg==",
    "base64",
  );
  const image = await encodeInvoiceSignatureFile(new File([pngBytes], "signature.png", { type: "image/png" }));
  assert.equal(image.mime_type, "image/png");
  assert.equal(image.data, pngBytes.toString("base64"));
  const jpegBytes = Buffer.from([
    0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x01, 0x00, 0x01, 0x03,
    0x01, 0x11, 0x00, 0x02, 0x11, 0x00, 0x03, 0x11, 0x00,
    0xff, 0xda, 0x00, 0x0c, 0x03, 0x01, 0x00, 0x02, 0x00, 0x03, 0x00, 0x00, 0x3f, 0x00,
    0x00, 0xff, 0xd9,
  ]);
  const jpegImage = await encodeInvoiceSignatureFile(new File([jpegBytes], "signature.jpg", { type: "image/jpeg" }));
  assert.equal(jpegImage.mime_type, "image/jpeg");
  assert.equal(jpegImage.data, jpegBytes.toString("base64"));
  await assert.rejects(
    encodeInvoiceSignatureFile(new File([pngBytes], "signature.jpg", { type: "image/jpeg" })),
    error => error instanceof InvoiceSignatureFileError && error.code === "invoice_signature_file_invalid",
  );
  await assert.rejects(
    encodeInvoiceSignatureFile(new File(["not an image"], "signature.png", { type: "image/png" })),
    error => error instanceof InvoiceSignatureFileError && error.code === "invoice_signature_file_invalid",
  );
  const oversizedDimensions = Buffer.from(pngBytes);
  oversizedDimensions.writeUInt32BE(4097, 16);
  let crc = 0xffffffff;
  for (const byte of oversizedDimensions.subarray(12, 29)) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  oversizedDimensions.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 29);
  await assert.rejects(
    encodeInvoiceSignatureFile(new File([oversizedDimensions], "oversized-dimensions.png", { type: "image/png" })),
    error => error instanceof InvoiceSignatureFileError && error.code === "invoice_signature_file_invalid",
  );
  await assert.rejects(
    encodeInvoiceSignatureFile(new File([new Uint8Array(MAX_INVOICE_SIGNATURE_FILE_BYTES + 1)], "large.png", { type: "image/png" })),
    error => error instanceof InvoiceSignatureFileError && error.code === "invoice_signature_file_too_large",
  );
});

test("invoice drafts persist uploaded signatures and issued snapshots retain them for PDF output", async () => {
  const [migration, validation, worker, action, form, upload] = await Promise.all([
    readFile(new URL("../supabase/migrations/20261202110000_invoice_signature_file_upload.sql", import.meta.url), "utf8"),
    readFile(new URL("../supabase/migrations/20261202120000_invoice_signature_upload_validation.sql", import.meta.url), "utf8"),
    readFile(new URL("./background-worker.mjs", import.meta.url), "utf8"),
    readFile(new URL("../src/app/actions/document-actions.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/components/documents/invoice-draft-form.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/components/documents/invoice-signature-upload.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(migration, /save_invoice_draft_with_signature/);
  assert.match(migration, /p_signature_image jsonb/);
  assert.match(migration, /'signature_image'/);
  assert.match(migration, /signature_image',coalesce\(i\.agency_snapshot->'signature_image'/);
  assert.match(validation, /decode\(signature_data,'base64'\)/);
  assert.match(validation, /signature_width\*signature_height>2000000/);
  assert.match(worker, /signature_image/);
  assert.match(worker, /content_quotas/);
  assert.match(action, /signature_file/);
  assert.match(action, /save_invoice_draft_with_signature/);
  assert.match(form, /InvoiceSignatureUpload/);
  assert.match(form, /InvoiceSignatureImage/);
  assert.match(upload, /name="signature_file"/);
});
