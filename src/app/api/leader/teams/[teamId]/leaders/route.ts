import { NextRequest, NextResponse } from "next/server";
import { authorizeLeaderHubRequest, isRecord, isUuid, leaderHubRpcError } from "@/lib/leader-hub-api";
import { setLeaderTeamLeader } from "@/lib/leader-hub-service";

type RouteContext = { params: Promise<{ teamId: string }> };

async function updateAssignment(request: NextRequest, context: RouteContext, assigned: boolean) {
  const result = await authorizeLeaderHubRequest();
  if ("response" in result) return result.response;
  const { teamId } = await context.params;
  if (!isUuid(teamId)) return NextResponse.json({ error: "invalid_team_id" }, { status: 400 });
  const body: unknown = await request.json().catch(() => null);
  if (!isRecord(body) || !isUuid(body.memberId)) {
    return NextResponse.json({ error: "invalid_leader_id" }, { status: 400 });
  }
  const changed = await setLeaderTeamLeader(result.access.context.supabase, teamId, body.memberId, assigned);
  if (changed.error) return leaderHubRpcError("leader team leader assignment", changed.error);
  return NextResponse.json({ data: { teamId, memberId: body.memberId, assigned } });
}

export async function POST(request: NextRequest, context: RouteContext) {
  return updateAssignment(request, context, true);
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  return updateAssignment(request, context, false);
}
