"use client";

import { useEffect, useRef, useState } from "react";
import { ImagePlus, LoaderCircle, Trash2, Upload } from "lucide-react";
import {
  BRAND_ASSET_ACCEPT,
  clientBrandAssetSchema,
  MAX_BRAND_ASSET_BYTES,
  type BrandAssetType,
  type ClientBrandAsset,
} from "@/lib/client-brand-profile";

type LegacyAsset = { id: string; name: string };
type Props = {
  clientId: string;
  assetType: BrandAssetType;
  title: string;
  description: string;
  asset?: ClientBrandAsset;
  legacyAsset?: LegacyAsset | null;
  onUploaded: (asset: ClientBrandAsset, warning?: string) => void;
  onRemoved: (assetId: string) => void;
};

function uploadFile(
  clientId: string,
  assetType: BrandAssetType,
  file: File,
  assetId: string | undefined,
  onProgress: (progress: number) => void,
) {
  return new Promise<{ asset: ClientBrandAsset; warning?: string }>((resolve, reject) => {
    const body = new FormData();
    body.append("file", file, file.name);
    body.append("asset_type", assetType);
    if (assetId) body.append("asset_id", assetId);

    const request = new XMLHttpRequest();
    request.open("POST", `/api/clients/${clientId}/brand-assets`);
    request.setRequestHeader("Accept", "application/json");
    request.responseType = "json";
    request.timeout = 120_000;
    request.upload.onprogress = event => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    request.onload = () => {
      const payload = request.response as { ok?: boolean; asset?: unknown; warning?: unknown; error?: { message?: unknown } } | null;
      if (request.status < 200 || request.status >= 300 || !payload?.ok) {
        const message = typeof payload?.error?.message === "string"
          ? payload.error.message
          : "Gambar gagal diunggah. Coba lagi.";
        reject(new Error(message));
        return;
      }
      const parsedAsset = clientBrandAssetSchema.safeParse(payload.asset);
      if (!parsedAsset.success) {
        reject(new Error("Respons upload gambar tidak valid. Muat ulang halaman."));
        return;
      }
      resolve({
        asset: parsedAsset.data,
        ...(typeof payload.warning === "string" ? { warning: payload.warning } : {}),
      });
    };
    request.onerror = () => reject(new Error("Koneksi terputus saat mengunggah gambar."));
    request.ontimeout = () => reject(new Error("Upload gambar terlalu lama. Coba lagi."));
    request.onabort = () => reject(new Error("Upload gambar dibatalkan."));
    request.send(body);
  });
}

export default function BrandAssetUploadCard({
  clientId,
  assetType,
  title,
  description,
  asset,
  legacyAsset,
  onUploaded,
  onRemoved,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [previewFailed, setPreviewFailed] = useState(false);

  useEffect(() => {
    if (!file) {
      setPreviewUrl("");
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const persistedPreview = asset
    ? `/api/clients/${clientId}/brand-assets/${asset.id}`
    : legacyAsset
      ? `/api/documents/${legacyAsset.id}`
      : "";
  const preview = previewUrl || (!previewFailed ? persistedPreview : "");

  useEffect(() => {
    setPreviewFailed(false);
  }, [persistedPreview]);

  function chooseFile(selected: File | undefined) {
    if (!selected) return;
    const extensions: Record<string, string[]> = {
      "image/jpeg": ["jpg", "jpeg"],
      "image/png": ["png"],
      "image/webp": ["webp"],
    };
    const extension = selected.name.split(".").pop()?.toLowerCase() ?? "";
    if (!extensions[selected.type]?.includes(extension)) {
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
      setError("Gunakan file JPG, PNG, atau WebP dengan ekstensi yang sesuai.");
      return;
    }
    if (selected.size < 1 || selected.size > MAX_BRAND_ASSET_BYTES || selected.name.length > 255) {
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
      setError("Ukuran gambar harus antara 1 byte dan 5 MB.");
      return;
    }
    setFile(selected);
    setProgress(0);
    setError("");
    setWarning("");
    setPreviewFailed(false);
  }

  async function upload() {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    setWarning("");
    setProgress(0);
    try {
      const result = await uploadFile(clientId, assetType, file, asset?.id, setProgress);
      onUploaded(result.asset, result.warning);
      setWarning(result.warning ?? "");
      setFile(null);
      setProgress(100);
      if (inputRef.current) inputRef.current.value = "";
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Gambar gagal diunggah. Coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!asset || busy || !window.confirm(`Hapus ${title} dari profil brand?`)) return;
    setBusy(true);
    setError("");
    setWarning("");
    try {
      const response = await fetch(`/api/clients/${clientId}/brand-assets/${asset.id}`, {
        method: "DELETE",
        headers: { Accept: "application/json" },
      });
      const payload = await response.json() as { ok?: boolean; error?: { message?: unknown } };
      if (!response.ok || !payload.ok) {
        throw new Error(typeof payload.error?.message === "string" ? payload.error.message : "Gambar gagal dihapus. Coba lagi.");
      }
      onRemoved(asset.id);
      setFile(null);
      setPreviewFailed(false);
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : "Gambar gagal dihapus. Coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="brand-asset-card">
      <div className="brand-asset-preview">
        {preview ? (
          <img
            src={preview}
            alt={`Pratinjau ${title}`}
            onError={() => setPreviewFailed(true)}
          />
        ) : (
          <ImagePlus size={27} aria-hidden="true" />
        )}
      </div>
      <div className="brand-asset-info">
        <strong>{title}</strong>
        <span>{description}</span>
        {asset && <small>{asset.file_name}</small>}
        {!asset && legacyAsset && <small>File lama tersedia di Google Drive: {legacyAsset.name}</small>}
        <div className="brand-asset-actions">
          <button
            type="button"
            className="brand-asset-select"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          >
            <Upload size={14} aria-hidden="true" />
            {asset || legacyAsset ? "Pilih pengganti" : "Pilih gambar"}
          </button>
          <input
            ref={inputRef}
            type="file"
            accept={BRAND_ASSET_ACCEPT}
            className="brand-visually-hidden"
            tabIndex={-1}
            aria-hidden="true"
            disabled={busy}
            onChange={event => chooseFile(event.target.files?.[0])}
          />
          {asset && (
            <button type="button" className="brand-icon-button danger" disabled={busy} onClick={remove} aria-label={`Hapus ${title}`}>
              <Trash2 size={15} aria-hidden="true" />
            </button>
          )}
        </div>
        {file && (
          <div className="brand-asset-pending">
            <span title={file.name}>{file.name}</span>
            <button type="button" className="brand-add-button" disabled={busy} onClick={upload}>
              {busy ? <LoaderCircle className="brand-spin" size={14} aria-hidden="true" /> : <Upload size={14} aria-hidden="true" />}
              {busy ? "Mengunggah..." : "Simpan gambar"}
            </button>
          </div>
        )}
        {busy && (
          <div
            className="brand-upload-progress"
            role="progressbar"
            aria-label={`Progres upload ${title}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
          >
            <span style={{ width: `${progress}%` }} />
            <small>{progress}%</small>
          </div>
        )}
        {error && <small className="brand-color-error" role="alert">{error}</small>}
        {warning && <small className="brand-asset-warning" role="status">{warning}</small>}
      </div>
    </article>
  );
}
