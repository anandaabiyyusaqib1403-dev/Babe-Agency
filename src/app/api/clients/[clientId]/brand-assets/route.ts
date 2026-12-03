import { NextResponse } from "next/server";
import { z } from "zod";
import {
  brandAssetTypes,
  MAX_BRAND_ASSET_BYTES,
  validateBrandAssetFile,
} from "@/lib/client-brand-profile";
import {
  brandAssetError,
  getClientBrandAssetContext,
  hasSameOrigin,
} from "@/lib/client-brand-assets-api";

const uuid = z.string().uuid();
const assetTypeSchema = z.enum(brandAssetTypes);
const bucket = "client-brand-assets";
const maxMultipartBytes = MAX_BRAND_ASSET_BYTES + 64 * 1024;
const assetFields = "id,client_id,asset_type,storage_path,file_name,mime_type,size_bytes,status,created_at";

function successResponse(data: Record<string, unknown>) {
  return NextResponse.json(
    { ok: true, ...data },
    {
      headers: {
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      },
    },
  );
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ clientId: string }> },
) {
  if (!hasSameOrigin(request)) {
    return brandAssetError("INVALID_ORIGIN", "Upload origin could not be verified.", 403);
  }

  const { clientId } = await params;
  if (!uuid.safeParse(clientId).success) {
    return brandAssetError("INVALID_CLIENT", "Client tidak valid.", 400);
  }

  const contentLength = request.headers.get("content-length");
  if (contentLength && (!/^\d+$/.test(contentLength) || Number(contentLength) > maxMultipartBytes)) {
    return brandAssetError("FILE_TOO_LARGE", "Ukuran gambar maksimal 5 MB.", 413);
  }

  const context = await getClientBrandAssetContext();
  if (!context.ok) return context.response;

  const { data: client, error: clientError } = await context.supabase
    .from("clients")
    .select("id,status")
    .eq("id", clientId)
    .is("deleted_at", null)
    .maybeSingle();
  if (clientError) {
    console.error("Could not verify the client for a brand asset upload.", clientError);
    return brandAssetError("CLIENT_UNAVAILABLE", "Client tidak dapat diverifikasi. Coba lagi.", 503);
  }
  if (!client) return brandAssetError("CLIENT_NOT_FOUND", "Client tidak ditemukan.", 404);
  if (client.status === "archived") {
    return brandAssetError("CLIENT_ARCHIVED", "Client yang diarsipkan tidak dapat diubah.", 409);
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return brandAssetError("INVALID_FORM", "Form upload tidak dapat dibaca.", 400);
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return brandAssetError("FILE_REQUIRED", "Pilih file gambar untuk diunggah.", 400);
  }
  const parsedAssetType = assetTypeSchema.safeParse(form.get("asset_type"));
  if (!parsedAssetType.success) {
    return brandAssetError("INVALID_ASSET_TYPE", "Jenis aset brand tidak valid.", 400);
  }

  const assetIdValue = form.get("asset_id");
  let existingAsset: {
    id: string;
    storage_path: string;
    asset_type: string;
  } | null = null;
  if (assetIdValue !== null) {
    const parsedAssetId = uuid.safeParse(assetIdValue);
    if (!parsedAssetId.success) {
      return brandAssetError("INVALID_ASSET", "Aset yang akan diganti tidak valid.", 400);
    }

    const { data, error } = await context.supabase
      .from("client_brand_assets")
      .select("id,storage_path,asset_type")
      .eq("id", parsedAssetId.data)
      .eq("client_id", clientId)
      .eq("asset_type", parsedAssetType.data)
      .eq("status", "active")
      .maybeSingle();
    if (error) {
      console.error("Could not load the brand asset before replacement.", error);
      return brandAssetError("ASSET_UNAVAILABLE", "Aset brand tidak dapat dimuat. Coba lagi.", 503);
    }
    if (!data) return brandAssetError("ASSET_NOT_FOUND", "Aset brand tidak ditemukan.", 404);
    existingAsset = data;
  }

  const signature = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const validation = validateBrandAssetFile(file, signature);
  if (!validation.ok) {
    return brandAssetError("INVALID_FILE", validation.message, 422);
  }

  const storagePath = `${clientId}/brand-${globalThis.crypto.randomUUID()}.${validation.extension}`;
  const { error: uploadError } = await context.supabase.storage
    .from(bucket)
    .upload(storagePath, file, {
      cacheControl: "3600",
      contentType: file.type,
      upsert: false,
    });
  if (uploadError) {
    console.error("Could not upload a client brand asset.", uploadError);
    return brandAssetError("UPLOAD_FAILED", "Gambar gagal diunggah. Coba lagi.", 502);
  }

  const metadata = {
    storage_path: storagePath,
    file_name: file.name,
    mime_type: file.type,
    size_bytes: file.size,
    status: "active",
  };
  const result = existingAsset
    ? await context.supabase
      .from("client_brand_assets")
      .update(metadata)
      .eq("id", existingAsset.id)
      .eq("client_id", clientId)
      .eq("status", "active")
      .select(assetFields)
      .single()
    : await context.supabase
      .from("client_brand_assets")
      .insert({
        ...metadata,
        client_id: clientId,
        asset_type: parsedAssetType.data,
        uploaded_by: context.user.id,
      })
      .select(assetFields)
      .single();

  if (result.error || !result.data) {
    const { error: cleanupError } = await context.supabase.storage
      .from(bucket)
      .remove([storagePath]);
    if (cleanupError) {
      console.error("Could not clean up an unreferenced brand asset upload.", cleanupError);
    }
    if (result.error?.code === "23505") {
      return brandAssetError("ASSET_SLOT_CONFLICT", "Aset ini baru saja diubah. Muat ulang lalu coba lagi.", 409);
    }
    console.error("Could not save client brand asset metadata.", result.error);
    return brandAssetError("ASSET_SAVE_FAILED", "Informasi gambar gagal disimpan. Coba lagi.", 503);
  }

  let warning: string | undefined;
  if (existingAsset) {
    const { error: removeError } = await context.supabase.storage
      .from(bucket)
      .remove([existingAsset.storage_path]);
    if (removeError) {
      console.error("Could not remove the replaced client brand asset.", removeError);
      warning = "Gambar baru tersimpan, tetapi file lama belum dapat dibersihkan.";
    }
  }

  return successResponse({
    asset: result.data,
    ...(warning ? { warning } : {}),
  });
}
