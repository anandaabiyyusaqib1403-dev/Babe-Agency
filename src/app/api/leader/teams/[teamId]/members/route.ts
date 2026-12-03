import { NextRequest, NextResponse } from "next/server";
import { authorizeLeaderHubRequest, isRecord, isUuid, leaderHubRpcError } from "@/lib/leader-hub-api";
import { getLeaderTeamMembers, removeLeaderTeamMembership, setLeaderTeamMembership } from "@/lib/leader-hub-service";

type RouteContext = { params: Promise<{ teamId: string }> };
const membershipStatuses = new Set(["active", "inactive", "on_leave"]);

function positiveInteger(value: string | null, fallback: number, max: number) {
  if (value === null) return fallback;
  if (!/^[1-9]\d*$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed <= max ? parsed : null;
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  const result = await authorizeLeaderHubRequest();
  if ("response" in result) return result.response;
  const { teamId } = await params;
  if (!isUuid(teamId)) return NextResponse.json({ error: "invalid_team_id" }, { status: 400 });
  const page = positiveInteger(request.nextUrl.searchParams.get("page"), 1, 1_000_000);
  const pageSize = positiveInteger(request.nextUrl.searchParams.get("pageSize"), 25, 100);
  if (page === null || pageSize === null) return NextResponse.json({ error: "invalid_query" }, { status: 400 });
  const offset = (page - 1) * pageSize;
  if (!Number.isSafeInteger(offset)) return NextResponse.json({ error: "invalid_query" }, { status: 400 });

  const members = await getLeaderTeamMembers(result.access.context.supabase, teamId, pageSize, offset);
  if (members.error) return leaderHubRpcError("leader team members", members.error);
  const payload = members.data as { data: unknown[]; total: number };
  return NextResponse.json({ data: payload.data ?? [], pagination: { page, pageSize, total: payload.total ?? 0 } });
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  const result = await authorizeLeaderHubRequest();
  if ("response" in result) return result.response;
  const { teamId } = await params;
  if (!isUuid(teamId)) return NextResponse.json({ error: "invalid_team_id" }, { status: 400 });
  const body: unknown = await request.json().catch(() => null);
  if (!isRecord(body) || !isUuid(body.memberId)
    || (body.position !== undefined && (typeof body.position !== "string" || body.position.length > 120))
    || (body.department !== undefined && (typeof body.department !== "string" || body.department.length > 120))
    || (body.responsibilities !== undefined && (typeof body.responsibilities !== "string" || body.responsibilities.length > 2000))
    || (body.status !== undefined && (typeof body.status !== "string" || !membershipStatuses.has(body.status)))) {
    return NextResponse.json({ error: "invalid_team_membership" }, { status: 400 });
  }
  const saved = await setLeaderTeamMembership(result.access.context.supabase, {
    teamId,
    memberId: body.memberId,
    position: typeof body.position === "string" ? body.position : "",
    department: typeof body.department === "string" ? body.department : "",
    responsibilities: typeof body.responsibilities === "string" ? body.responsibilities : "",
    status: typeof body.status === "string" ? body.status : "active",
  });
  if (saved.error) return leaderHubRpcError("leader team membership save", saved.error);
  return NextResponse.json({ data: { id: saved.data } }, { status: 201 });
}

export async function DELETE(request: NextRequest, { params }: RouteContext) {
  const result = await authorizeLeaderHubRequest();
  if ("response" in result) return result.response;
  const { teamId } = await params;
  if (!isUuid(teamId)) return NextResponse.json({ error: "invalid_team_id" }, { status: 400 });
  const body: unknown = await request.json().catch(() => null);
  if (!isRecord(body) || !isUuid(body.membershipId)) {
    return NextResponse.json({ error: "invalid_membership_id" }, { status: 400 });
  }
  const removed = await removeLeaderTeamMembership(result.access.context.supabase, teamId, body.membershipId);
  if (removed.error) return leaderHubRpcError("leader team membership remove", removed.error);
  return new NextResponse(null, { status: 204 });
}
