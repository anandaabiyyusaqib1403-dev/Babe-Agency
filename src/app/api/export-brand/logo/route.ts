import { NextResponse } from "next/server";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";
import { getAgencyLogoAssetContent } from "@/lib/agency-logo-assets";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const context = await getActiveWorkspaceContext();
  if (!context) return NextResponse.json({ error: "session_unavailable" }, { status: 401 });
  const assetId = new URL(request.url).searchParams.get("asset_id") ?? "";
  if (!assetId) return NextResponse.json({ error: "logo_asset_required" }, { status: 400 });
  try {
    const asset = await getAgencyLogoAssetContent(assetId);
    if (!asset) return NextResponse.json({ error: "official_logo_not_found" }, { status: 404 });
    return new NextResponse(asset.body, { headers: { "Content-Type": asset.mimeType, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch {
    return NextResponse.json({ error: "official_logo_unavailable" }, { status: 503 });
  }
}
