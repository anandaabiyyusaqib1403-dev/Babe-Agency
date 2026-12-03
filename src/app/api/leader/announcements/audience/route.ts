import { NextRequest, NextResponse } from "next/server";
import { authorizeLeaderHubRequest, isUuid, leaderHubRpcError } from "@/lib/leader-hub-api";
import { getLeaderAgencyMemberDirectory, getLeaderTeamMembers } from "@/lib/leader-hub-service";

function parseIds(values: string[]) {
  if (values.length > 100 || values.some(value => !isUuid(value))) return null;
  return [...new Set(values)];
}

async function getAgencyMembers(database: Parameters<typeof getLeaderAgencyMemberDirectory>[0]) {
  const ids: string[] = [];
  for (let offset = 0; offset <= 100_000; offset += 100) {
    const response = await getLeaderAgencyMemberDirectory(database, { search: "", limit: 100, offset });
    if (response.error) return { ids: [], error: response.error };
    const result = response.data as { data?: { id: string }[]; total?: number } | null;
    ids.push(...(result?.data ?? []).map(member => member.id));
    if (ids.length >= (result?.total ?? 0) || !(result?.data?.length)) break;
  }
  return { ids, error: null };
}

async function getTeamMembers(database: Parameters<typeof getLeaderTeamMembers>[0], teamIds: string[]) {
  const ids = new Set<string>();
  for (const teamId of teamIds) {
    for (let offset = 0; offset <= 100_000; offset += 100) {
      const response = await getLeaderTeamMembers(database, teamId, 100, offset);
      if (response.error) return { ids: [], error: response.error };
      const result = response.data as { data?: { member_id: string; is_active: boolean; status: string }[]; total?: number } | null;
      for (const member of result?.data ?? []) if (member.is_active && member.status === "active") ids.add(member.member_id);
      if (offset + 100 >= (result?.total ?? 0) || !(result?.data?.length)) break;
    }
  }
  return { ids: [...ids], error: null };
}

export async function GET(request: NextRequest) {
  const result = await authorizeLeaderHubRequest();
  if ("response" in result) return result.response;
  const params = request.nextUrl.searchParams;
  const scope = params.get("scope");
  const teamIds = parseIds(params.getAll("teamId"));
  const memberIds = parseIds(params.getAll("memberId"));
  if (!teamIds || !memberIds || !["all", "teams", "members"].includes(scope ?? "")) {
    return NextResponse.json({ error: "invalid_announcement_target" }, { status: 400 });
  }
  const { supabase: database, user } = result.access.context;
  const workspaceLeader = result.access.role === "super_admin" || result.access.scope === "agency";
  if (scope === "all") {
    if (!workspaceLeader) return NextResponse.json({ error: "agency_scope_required" }, { status: 403 });
    const directory = await getAgencyMembers(database);
    if (directory.error) return leaderHubRpcError("leader announcement audience", directory.error);
    return NextResponse.json({ data: { recipientCount: directory.ids.filter(id => id !== user.id).length } });
  }

  if (scope === "teams" && !teamIds.length) return NextResponse.json({ error: "invalid_announcement_target" }, { status: 400 });
  if (scope === "members" && !memberIds.length) return NextResponse.json({ error: "invalid_announcement_target" }, { status: 400 });

  if (scope === "teams") {
    const audience = await getTeamMembers(database, teamIds);
    if (audience.error) return leaderHubRpcError("leader announcement team audience", audience.error);
    return NextResponse.json({ data: { recipientCount: audience.ids.filter(id => id !== user.id).length } });
  }

  let eligibleIds: string[];
  if (workspaceLeader) {
    const directory = await getAgencyMembers(database);
    if (directory.error) return leaderHubRpcError("leader announcement member audience", directory.error);
    eligibleIds = directory.ids;
  } else {
    const assignments = await database.from("leader_team_leaders").select("team_id").eq("member_id", user.id);
    if (assignments.error) return leaderHubRpcError("leader announcement team permissions", assignments.error);
    const allowedTeamIds = [...new Set((assignments.data ?? []).map(item => item.team_id))];
    const audience = await getTeamMembers(database, allowedTeamIds);
    if (audience.error) return leaderHubRpcError("leader announcement member audience", audience.error);
    eligibleIds = audience.ids;
  }
  const eligible = new Set(eligibleIds);
  if (memberIds.some(id => !eligible.has(id))) return NextResponse.json({ error: "announcement_member_scope_required" }, { status: 403 });
  return NextResponse.json({ data: { recipientCount: memberIds.filter(id => id !== user.id).length } });
}
