import { NextResponse } from "next/server";
import { z } from "zod";
import {
  brandAssetError,
  getClientBrandAssetContext,
  hasSameOrigin,
} from "@/lib/client-brand-assets-api";

const uuid = z.string().uuid();
const bucket = "client-brand-assets";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ clientId: string; assetId: string }> },
) {
  const { clientId, assetId } = await params;
  if (!uuid.safeParse(clientId).success || !uuid.safeParse(assetId).success) {
    return brandAssetError("ASSET_NOT_FOUND", "Aset brand tidak ditemukan.", 404);
  }

  const context = await getClientBrandAssetContext();
  if (!context.ok) return context.response;

  const { data: asset, error } = await context.supabase
    .from("client_brand_assets")
    .select("storage_path")
    .eq("id", assetId)
    .eq("client_id", clientId)
    .eq("status", "active")
    .maybeSingle();
  if (error) {
    console.error("Could not load a client brand asset preview.", error);
    return brandAssetError("ASSET_UNAVAILABLE", "Pratinjau gambar tidak dapat dimuat.", 503);
  }
  if (!asset) return brandAssetError("ASSET_NOT_FOUND", "Aset brand tidak ditemukan.", 404);

  const { data: signed, error: signedError } = await context.supabase.storage
    .from(bucket)
    .createSignedUrl(asset.storage_path, 60);
  if (signedError || !signed) {
    console.error("Could not create a signed URL for a client brand asset.", signedError);
    return brandAssetError("PREVIEW_UNAVAILABLE", "Pratinjau gambar tidak dapat dimuat.", 503);
  }

  return NextResponse.redirect(signed.signedUrl, {
    status: 307,
    headers: {
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ clientId: string; assetId: string }> },
) {
  if (!hasSameOrigin(request)) {
    return brandAssetError("INVALID_ORIGIN", "Delete origin could not be verified.", 403);
  }

  const { clientId, assetId } = await params;
  if (!uuid.safeParse(clientId).success || !uuid.safeParse(assetId).success) {
    return brandAssetError("INVALID_ASSET", "Aset brand tidak valid.", 400);
  }

  const context = await getClientBrandAssetContext();
  if (!context.ok) return context.response;

  const { data: asset, error: lookupError } = await context.supabase
    .from("client_brand_assets")
    .select("id,storage_path,status")
    .eq("id", assetId)
    .eq("client_id", clientId)
    .in("status", ["active", "deleting"])
    .maybeSingle();
  if (lookupError) {
    console.error("Could not load a client brand asset before removal.", lookupError);
    return brandAssetError("ASSET_UNAVAILABLE", "Aset brand tidak dapat dimuat. Coba lagi.", 503);
  }
  if (!asset) {
    return NextResponse.json(
      { ok: true },
      { headers: { "cache-control": "private, no-store" } },
    );
  }

  if (asset.status === "active") {
    const { data: deletingAsset, error: markError } = await context.supabase
      .from("client_brand_assets")
      .update({ status: "deleting" })
      .eq("id", asset.id)
      .eq("client_id", clientId)
      .eq("status", "active")
      .select("id")
      .maybeSingle();
    if (markError) {
      console.error("Could not mark a client brand asset for removal.", markError);
      return brandAssetError("ASSET_UNAVAILABLE", "Aset brand tidak dapat dihapus. Coba lagi.", 503);
    }
    if (!deletingAsset) {
      return brandAssetError("ASSET_CHANGED", "Aset brand baru saja berubah. Muat ulang lalu coba lagi.", 409);
    }
  }

  const { error: storageError } = await context.supabase.storage
    .from(bucket)
    .remove([asset.storage_path]);
  if (storageError) {
    console.error("Could not remove a client brand asset from storage.", storageError);
    if (asset.status === "active") {
      const { error: restoreError } = await context.supabase
        .from("client_brand_assets")
        .update({ status: "active" })
        .eq("id", asset.id)
        .eq("client_id", clientId)
        .eq("status", "deleting");
      if (restoreError) {
        console.error("Could not restore a client brand asset after removal failed.", restoreError);
      }
    }
    return brandAssetError("ASSET_DELETE_FAILED", "Gambar belum dapat dihapus. Coba lagi.", 502);
  }

  const { error: metadataError } = await context.supabase
    .from("client_brand_assets")
    .delete()
    .eq("id", asset.id)
    .eq("client_id", clientId)
    .eq("status", "deleting");
  if (metadataError) {
    console.error("Could not remove deleted client brand asset metadata.", metadataError);
    return brandAssetError("ASSET_METADATA_DELETE_FAILED", "Gambar telah dihapus, tetapi statusnya belum tersinkron. Coba lagi.", 503);
  }

  return NextResponse.json(
    { ok: true },
    { headers: { "cache-control": "private, no-store" } },
  );
}
