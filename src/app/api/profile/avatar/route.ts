import { NextResponse } from "next/server";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: Request) {
  const context = await getActiveWorkspaceContext();
  if (!context) return new NextResponse(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  const requestedId = new URL(request.url).searchParams.get("member_id") ?? context.user.id;
  if (!uuid.test(requestedId)) return new NextResponse(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  const { data: member, error } = await context.supabase.from("agency_members").select("avatar_path").eq("id", requestedId).maybeSingle();
  if (error || !member?.avatar_path || !member.avatar_path.startsWith(`${requestedId}/avatar-`)) {
    return new NextResponse(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  }
  const { data: image, error: storageError } = await context.supabase.storage.from("profile-photos").download(member.avatar_path);
  if (storageError || !image) return new NextResponse(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  return new NextResponse(await image.arrayBuffer(), {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}
