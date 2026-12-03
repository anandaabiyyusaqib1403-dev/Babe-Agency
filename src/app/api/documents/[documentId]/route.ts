import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getGoogleDriveAccessToken } from "@/lib/google-drive";
import { getUserFinancePermissions, hasFinanceCapability } from "@/lib/finance";

const nativeExports: Record<string, { mime: string; suffix: string }> = {
  "application/vnd.google-apps.document": { mime: "application/pdf", suffix: ".pdf" },
  "application/vnd.google-apps.spreadsheet": { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", suffix: ".xlsx" },
  "application/vnd.google-apps.presentation": { mime: "application/pdf", suffix: ".pdf" },
  "application/vnd.google-apps.drawing": { mime: "application/pdf", suffix: ".pdf" },
};
export async function GET(request: Request, { params }: { params: Promise<{ documentId: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return new NextResponse("Unauthorized", { status: 401 });
  const member = await supabase.from("agency_members").select("is_active").eq("id", user.id).maybeSingle();
  if (!member.data?.is_active) return new NextResponse("Forbidden", { status: 403 });
  const { documentId } = await params;
  const doc = await supabase.from("agency_documents").select("drive_file_id,name,mime_type,invoice_id").eq("id", documentId).maybeSingle();
  if (doc.error || !doc.data?.drive_file_id) return new NextResponse("Document not found", { status: 404 });
  if (doc.data.invoice_id) {
    const permissions = await getUserFinancePermissions(supabase, user.id);
    if (permissions.status !== "success") return new NextResponse("Finance permissions could not be verified.", { status: 503 });
    if (!hasFinanceCapability(permissions.permissions, "finance.read")) return new NextResponse("Forbidden", { status: 403 });
  }
  try {
    const token = await getGoogleDriveAccessToken(), fileId = encodeURIComponent(doc.data.drive_file_id);
    if (new URL(request.url).searchParams.get("check") === "1") {
      const metadata = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?fields=id,trashed&supportsAllDrives=true`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      });
      if (metadata.status === 404) return new NextResponse("This file is no longer available in Google Drive.", { status: 404 });
      if (!metadata.ok) return new NextResponse("Google Drive could not verify access to this file.", { status: 502 });
      const details = await metadata.json() as { trashed?: boolean };
      if (details.trashed) return new NextResponse("This file has been moved to Google Drive trash.", { status: 410 });
      return NextResponse.json({ available: true }, { headers: { "cache-control": "private, no-store" } });
    }
    const exported = nativeExports[doc.data.mime_type], mime = exported?.mime ?? doc.data.mime_type;
    const url = exported ? `https://www.googleapis.com/drive/v3/files/${fileId}/export?mimeType=${encodeURIComponent(mime)}` : `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&supportsAllDrives=true`;
    const file = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(30_000) });
    if (!file.ok) return new NextResponse("Drive file is unavailable", { status: 502 });
    const inline = /^(image\/(jpeg|png|webp|gif)|video\/(mp4|webm|quicktime)|application\/pdf)$/.test(mime);
    const disposition = new URL(request.url).searchParams.has("download") || !inline ? "attachment" : "inline";
    const name = doc.data.name + (exported && !doc.data.name.toLowerCase().endsWith(exported.suffix) ? exported.suffix : "");
    return new NextResponse(file.body, { headers: { "content-type": mime, "content-disposition": `${disposition}; filename*=UTF-8''${encodeURIComponent(name)}`, "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-security-policy": "sandbox; default-src 'none'" } });
  } catch (error) {
    return new NextResponse(error instanceof Error && error.message === "google_drive_reauth_required" ? "Google Drive authorization has expired. Re-run the local authorization setup." : "Drive connection failed", { status: 502 });
  }
}
