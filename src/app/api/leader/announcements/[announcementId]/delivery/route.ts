import { NextRequest, NextResponse } from "next/server";
import { authorizeLeaderHubRequest, isUuid, leaderHubRpcError } from "@/lib/leader-hub-api";
import { getLeaderAnnouncementDelivery } from "@/lib/leader-hub-service";

type RouteContext = { params: Promise<{ announcementId: string }> };

function positiveInteger(value: string | null, fallback: number, max: number) {
  if (value === null) return fallback;
  if (!/^[1-9]\d*$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed <= max ? parsed : null;
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  const result = await authorizeLeaderHubRequest();
  if ("response" in result) return result.response;
  const { announcementId } = await params;
  if (!isUuid(announcementId)) return NextResponse.json({ error: "invalid_announcement_id" }, { status: 400 });
  const page = positiveInteger(request.nextUrl.searchParams.get("page"), 1, 1_000_000);
  const pageSize = positiveInteger(request.nextUrl.searchParams.get("pageSize"), 25, 100);
  if (page === null || pageSize === null) return NextResponse.json({ error: "invalid_query" }, { status: 400 });
  const offset = (page - 1) * pageSize;
  if (!Number.isSafeInteger(offset)) return NextResponse.json({ error: "invalid_query" }, { status: 400 });

  const delivery = await getLeaderAnnouncementDelivery(result.access.context.supabase, announcementId, pageSize, offset);
  if (delivery.error) return leaderHubRpcError("leader announcement delivery history", delivery.error);
  return NextResponse.json({ data: delivery.data });
}
