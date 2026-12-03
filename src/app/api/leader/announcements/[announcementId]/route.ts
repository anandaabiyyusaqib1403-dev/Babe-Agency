import { NextRequest, NextResponse } from "next/server";
import { authorizeLeaderHubRequest, isRecord, isUuid, leaderHubRpcError } from "@/lib/leader-hub-api";
import {
  archiveLeaderAnnouncement,
  cancelLeaderAnnouncement,
  deleteLeaderAnnouncementDraft,
  publishLeaderAnnouncement,
  scheduleLeaderAnnouncement,
  updateLeaderAnnouncementDraft,
} from "@/lib/leader-hub-service";
import { parseAnnouncementInput } from "@/lib/leader-hub-validation";

type RouteContext = { params: Promise<{ announcementId: string }> };

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  const result = await authorizeLeaderHubRequest();
  if ("response" in result) return result.response;
  const { announcementId } = await params;
  if (!isUuid(announcementId)) return NextResponse.json({ error: "invalid_announcement_id" }, { status: 400 });
  const body: unknown = await request.json().catch(() => null);
  if (!isRecord(body) || typeof body.action !== "string") {
    return NextResponse.json({ error: "invalid_announcement_action" }, { status: 400 });
  }

  const database = result.access.context.supabase;
  if (body.action === "edit") {
    const input = parseAnnouncementInput(body);
    if (!input) return NextResponse.json({ error: "invalid_announcement" }, { status: 400 });
    const updated = await updateLeaderAnnouncementDraft(database, announcementId, input);
    if (updated.error) return leaderHubRpcError("leader announcement update", updated.error);
    return NextResponse.json({ data: { id: announcementId, publicationStatus: "draft" } });
  }
  if (body.action === "schedule") {
    if (typeof body.scheduledAt !== "string" || !Number.isFinite(Date.parse(body.scheduledAt))) {
      return NextResponse.json({ error: "invalid_schedule_time" }, { status: 400 });
    }
    const scheduledAt = new Date(body.scheduledAt).toISOString();
    const scheduled = await scheduleLeaderAnnouncement(database, announcementId, scheduledAt);
    if (scheduled.error) return leaderHubRpcError("leader announcement schedule", scheduled.error);
    return NextResponse.json({ data: { id: announcementId, publicationStatus: "scheduled", scheduledAt } });
  }
  if (body.action === "publish") {
    const published = await publishLeaderAnnouncement(database, announcementId);
    if (published.error) return leaderHubRpcError("leader announcement publish", published.error);
    return NextResponse.json({ data: published.data });
  }
  if (body.action === "cancel") {
    const cancelled = await cancelLeaderAnnouncement(database, announcementId);
    if (cancelled.error) return leaderHubRpcError("leader announcement cancel", cancelled.error);
    return NextResponse.json({ data: { id: announcementId, publicationStatus: "cancelled" } });
  }
  if (body.action === "archive") {
    const archived = await archiveLeaderAnnouncement(database, announcementId);
    if (archived.error) return leaderHubRpcError("leader announcement archive", archived.error);
    return NextResponse.json({ data: { id: announcementId, publicationStatus: "archived" } });
  }
  return NextResponse.json({ error: "invalid_announcement_action" }, { status: 400 });
}

export async function DELETE(_request: NextRequest, { params }: RouteContext) {
  const result = await authorizeLeaderHubRequest();
  if ("response" in result) return result.response;
  const { announcementId } = await params;
  if (!isUuid(announcementId)) return NextResponse.json({ error: "invalid_announcement_id" }, { status: 400 });
  const deleted = await deleteLeaderAnnouncementDraft(result.access.context.supabase, announcementId);
  if (deleted.error) return leaderHubRpcError("leader announcement draft delete", deleted.error);
  return new NextResponse(null, { status: 204 });
}
