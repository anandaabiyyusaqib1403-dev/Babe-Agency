import { NextRequest, NextResponse } from "next/server";
import { authorizeLeaderHubRequest, isRecord, isUuid, leaderHubRpcError } from "@/lib/leader-hub-api";
import { deactivateLeaderTeam, updateLeaderTeam } from "@/lib/leader-hub-service";

type RouteContext = { params: Promise<{ teamId: string }> };

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  const result = await authorizeLeaderHubRequest();
  if ("response" in result) return result.response;
  const { teamId } = await params;
  if (!isUuid(teamId)) return NextResponse.json({ error: "invalid_team_id" }, { status: 400 });

  const body: unknown = await request.json().catch(() => null);
  if (!isRecord(body)
    || typeof body.name !== "string" || body.name.trim().length < 1 || body.name.trim().length > 100
    || (body.description !== undefined && (typeof body.description !== "string" || body.description.length > 2000))
    || (body.status !== "active" && body.status !== "inactive")) {
    return NextResponse.json({ error: "invalid_team" }, { status: 400 });
  }

  const updated = await updateLeaderTeam(result.access.context.supabase, teamId, {
    name: body.name.trim(),
    description: typeof body.description === "string" ? body.description : "",
    status: body.status,
  });
  if (updated.error) return leaderHubRpcError("leader team update", updated.error);
  return NextResponse.json({ data: { id: teamId, status: body.status } });
}

export async function DELETE(_request: NextRequest, { params }: RouteContext) {
  const result = await authorizeLeaderHubRequest();
  if ("response" in result) return result.response;
  const { teamId } = await params;
  if (!isUuid(teamId)) return NextResponse.json({ error: "invalid_team_id" }, { status: 400 });

  const deactivated = await deactivateLeaderTeam(result.access.context.supabase, teamId);
  if (deactivated.error) return leaderHubRpcError("leader team deactivate", deactivated.error);
  return new NextResponse(null, { status: 204 });
}
