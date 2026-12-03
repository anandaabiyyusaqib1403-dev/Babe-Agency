"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Button } from "@/components/ui";
import {
  invoiceSignatureImageDataUrl,
  MAX_INVOICE_SIGNATURE_FILE_BYTES,
  type InvoiceSignatureImage as InvoiceSignatureImageData,
} from "@/lib/invoice-signature";

export function InvoiceSignatureImage({ src }: { src: string | null }) {
  if (!src) return null;

  return (
    <Image
      className="invoice-signature-mark"
      src={src}
      alt="Tanda tangan"
      width={240}
      height={72}
      unoptimized
    />
  );
}

export function InvoiceSignatureUpload({
  existing,
  hasInvalidExisting,
  signatoryName,
  signatoryTitle,
  onPreviewChange,
}: {
  existing: InvoiceSignatureImageData | null;
  hasInvalidExisting: boolean;
  signatoryName: string;
  signatoryTitle: string;
  onPreviewChange: (source: string | null) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [removed, setRemoved] = useState(false);
  const [error, setError] = useState("");
  const existingSource = existing ? invoiceSignatureImageDataUrl(existing) : null;

  useEffect(() => {
    if (!file) {
      setFilePreview(null);
      onPreviewChange(removed ? null : existingSource);
      return;
    }

    const source = URL.createObjectURL(file);
    setFilePreview(source);
    onPreviewChange(source);
    return () => URL.revokeObjectURL(source);
  }, [existingSource, file, onPreviewChange, removed]);

  function chooseFile(event: React.ChangeEvent<HTMLInputElement>) {
    const nextFile = event.target.files?.[0] ?? null;
    if (!nextFile) return;

    if (nextFile.type !== "image/png" && nextFile.type !== "image/jpeg") {
      setError("Gunakan file PNG atau JPG.");
      setFile(null);
      event.target.value = "";
      return;
    }
    if (nextFile.size > MAX_INVOICE_SIGNATURE_FILE_BYTES) {
      setError("Ukuran file tanda tangan maksimal 256 KB.");
      setFile(null);
      event.target.value = "";
      return;
    }

    setError("");
    setRemoved(false);
    setFile(nextFile);
  }

  function removeFile() {
    if (fileInput.current) fileInput.current.value = "";
    setFile(null);
    setRemoved(true);
    setError("");
  }

  const previewSource = file ? filePreview : removed ? null : existingSource;

  return (
    <div className="invoice-signature-upload">
      <input type="hidden" name="remove_signature" value={removed ? "true" : "false"} />
      <label htmlFor="invoice-signature-file">
        File tanda tangan
        <input
          ref={fileInput}
          id="invoice-signature-file"
          className="invoice-signature-file-input"
          type="file"
          name="signature_file"
          accept=".png,.jpg,.jpeg,image/png,image/jpeg"
          onChange={chooseFile}
        />
      </label>
      <small>PNG atau JPG · Maksimal 256 KB. SVG tidak didukung.</small>
      {hasInvalidExisting && !file && !removed && (
        <p className="workspace-inline-error" role="alert">
          File tanda tangan draft tidak dapat dibaca. Unggah file baru atau hapus file ini sebelum menyimpan.
        </p>
      )}
      {error && <p className="workspace-inline-error" role="alert">{error}</p>}
      {previewSource && <InvoiceSignatureImage src={previewSource} />}
      {(existing || file || hasInvalidExisting) && !removed && (
        <Button type="button" className="workspace-text-button" onClick={removeFile}>
          Hapus file tanda tangan
        </Button>
      )}
      <div className="invoice-signature-author">
        <span>Disahkan oleh</span>
        <strong>{signatoryName || "Belum diatur"}</strong>
        {signatoryTitle && <span>{signatoryTitle}</span>}
      </div>
    </div>
  );
}
