import { NextRequest, NextResponse } from "next/server";
import { authorizeLeaderHubRequest, isRecord, isUuid, leaderHubRpcError } from "@/lib/leader-hub-api";
import { transferLeaderTeamMembership } from "@/lib/leader-hub-service";

type RouteContext = { params: Promise<{ teamId: string }> };

export async function POST(request: NextRequest, { params }: RouteContext) {
  const result = await authorizeLeaderHubRequest();
  if ("response" in result) return result.response;
  const { teamId } = await params;
  if (!isUuid(teamId)) return NextResponse.json({ error: "invalid_team_id" }, { status: 400 });
  const body: unknown = await request.json().catch(() => null);
  if (!isRecord(body) || !isUuid(body.membershipId) || !isUuid(body.targetTeamId)) {
    return NextResponse.json({ error: "invalid_membership_transfer" }, { status: 400 });
  }
  const transferred = await transferLeaderTeamMembership(
    result.access.context.supabase,
    teamId,
    body.membershipId,
    body.targetTeamId,
  );
  if (transferred.error) return leaderHubRpcError("leader team membership transfer", transferred.error);
  return NextResponse.json({ data: { membershipId: transferred.data, teamId: body.targetTeamId } });
}
