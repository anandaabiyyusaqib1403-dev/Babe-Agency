import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { authorizeLeaderHubRequest, isRecord, leaderHubRpcError } from "@/lib/leader-hub-api";
import { announcementImageType, canDeleteAnnouncementImagePath, safeAnnouncementImagePath } from "@/lib/announcement-media-validation.mjs";

const bucket = "announcement-media";
const maxBytes = 5 * 1024 * 1024;

export async function POST(request: NextRequest) {
  const result = await authorizeLeaderHubRequest();
  if ("response" in result) return result.response;
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || file.size < 1 || file.size > maxBytes) {
    return NextResponse.json({ error: "invalid_announcement_image" }, { status: 400 });
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = announcementImageType(bytes);
  if (!type || (file.type && file.type !== type.mime)) return NextResponse.json({ error: "invalid_announcement_image" }, { status: 400 });
  const userId = result.access.context.user.id;
  const path = `${userId}/${crypto.randomUUID()}.${type.extension}`;
  try {
    const admin = createAdminClient();
    const { error } = await admin.storage.from(bucket).upload(path, bytes, { contentType: type.mime, cacheControl: "3600", upsert: false });
    if (error) return NextResponse.json({ error: "announcement_image_upload_failed" }, { status: 503 });
    const signed = await admin.storage.from(bucket).createSignedUrl(path, 60 * 60);
    if (signed.error || !signed.data?.signedUrl) {
      await admin.storage.from(bucket).remove([path]);
      return NextResponse.json({ error: "announcement_image_upload_failed" }, { status: 503 });
    }
    return NextResponse.json({ data: { path, signedUrl: signed.data.signedUrl } }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "announcement_image_upload_failed" }, { status: 503 });
  }
}

export async function GET(request: NextRequest) {
  const result = await authorizeLeaderHubRequest();
  if ("response" in result) return result.response;
  const path = safeAnnouncementImagePath(request.nextUrl.searchParams.get("path"));
  if (!path) return NextResponse.json({ error: "announcement_image_not_found" }, { status: 404 });
  const { data: announcement, error } = await result.access.context.supabase.from("announcements").select("id").eq("image_path", path).maybeSingle();
  if (error) return leaderHubRpcError("leader announcement image access", error);
  if (!announcement) return NextResponse.json({ error: "announcement_image_not_found" }, { status: 404 });
  try {
    const signed = await createAdminClient().storage.from(bucket).createSignedUrl(path, 60 * 60);
    if (signed.error || !signed.data?.signedUrl) return NextResponse.json({ error: "announcement_image_unavailable" }, { status: 503 });
    return NextResponse.json({ data: { signedUrl: signed.data.signedUrl } });
  } catch {
    return NextResponse.json({ error: "announcement_image_unavailable" }, { status: 503 });
  }
}

export async function DELETE(request: NextRequest) {
  const result = await authorizeLeaderHubRequest();
  if ("response" in result) return result.response;
  const body: unknown = await request.json().catch(() => null);
  const path = safeAnnouncementImagePath(isRecord(body) && typeof body.path === "string" ? body.path : null);
  if (!path) return NextResponse.json({ error: "invalid_announcement_image" }, { status: 400 });
  if (!canDeleteAnnouncementImagePath(path, result.access.context.user.id, result.access.role === "super_admin")) {
    return NextResponse.json({ error: "announcement_image_not_found" }, { status: 404 });
  }
  try {
    const admin = createAdminClient();
    const attached = await admin.from("announcements").select("id", { count: "exact", head: true }).eq("image_path", path);
    if (attached.error) return NextResponse.json({ error: "announcement_image_cleanup_failed" }, { status: 503 });
    if ((attached.count ?? 0) > 0) return NextResponse.json({ error: "announcement_image_in_use" }, { status: 409 });
    const removed = await admin.storage.from(bucket).remove([path]);
    if (removed.error) return NextResponse.json({ error: "announcement_image_cleanup_failed" }, { status: 503 });
    return new NextResponse(null, { status: 204 });
  } catch {
    return NextResponse.json({ error: "announcement_image_cleanup_failed" }, { status: 503 });
  }
}
