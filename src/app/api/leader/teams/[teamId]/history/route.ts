import { NextRequest, NextResponse } from "next/server";
import { authorizeLeaderHubRequest, isUuid, leaderHubRpcError } from "@/lib/leader-hub-api";

type RouteContext = { params: Promise<{ teamId: string }> };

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
  const database = result.access.context.supabase;
  if (result.access.scope === "team") {
    const { data: allowed, error: accessError } = await database.rpc("can_access_leader_team", { p_team: teamId });
    if (accessError) return leaderHubRpcError("leader team history authorization", accessError);
    if (!allowed) return NextResponse.json({ error: "leader_team_access_required" }, { status: 403 });
  }
  const page = positiveInteger(request.nextUrl.searchParams.get("page"), 1, 1_000_000);
  const pageSize = positiveInteger(request.nextUrl.searchParams.get("pageSize"), 25, 100);
  if (page === null || pageSize === null) return NextResponse.json({ error: "invalid_query" }, { status: 400 });
  const offset = (page - 1) * pageSize;
  if (!Number.isSafeInteger(offset)) return NextResponse.json({ error: "invalid_query" }, { status: 400 });

  const { data, count, error } = await database
    .from("leader_team_member_history")
    .select("id,member_id,action_type,old_values,new_values,changed_by,created_at", { count: "exact" })
    .eq("team_id", teamId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + pageSize - 1)
    .abortSignal(AbortSignal.timeout(10_000));
  if (error) return leaderHubRpcError("leader team membership history", error);
  const { data: auditRows, error: auditError } = await database
    .from("leader_audit_logs")
    .select("id,actor_id,action,resource_type,resource_id,old_values,new_values,created_at")
    .eq("team_id", teamId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(pageSize)
    .abortSignal(AbortSignal.timeout(10_000));
  if (auditError) return leaderHubRpcError("leader team audit history", auditError);
  const rows = data ?? [];
  const memberIds = [...new Set([
    ...rows.flatMap(row => [row.member_id, row.changed_by].filter((id): id is string => Boolean(id))),
    ...(auditRows ?? []).flatMap(row => row.actor_id ? [row.actor_id] : []),
  ])];
  const memberNames = memberIds.length
    ? await database.from("agency_members").select("id,full_name").in("id", memberIds)
    : { data: [], error: null };
  if (memberNames.error) return leaderHubRpcError("leader team history names", memberNames.error);
  const names = new Map((memberNames.data ?? []).map(member => [member.id, member.full_name]));
  const relatedTeamIds = result.access.scope === "agency"
    ? [...new Set(rows.flatMap(row => [row.old_values?.transfer_from, row.new_values?.transfer_to].filter((id): id is string => typeof id === "string")))]
    : [];
  const relatedTeams = relatedTeamIds.length
    ? await database.from("leader_teams").select("id,name").in("id", relatedTeamIds)
    : { data: [], error: null };
  if (relatedTeams.error) return leaderHubRpcError("leader team history team names", relatedTeams.error);
  const teamNames = new Map((relatedTeams.data ?? []).map(team => [team.id, team.name]));
  return NextResponse.json({
    data: {
      membership: rows.map(row => ({
      ...row,
      member_name: names.get(row.member_id) ?? "Anggota agensi",
      actor_name: row.changed_by ? names.get(row.changed_by) ?? "Anggota agensi" : "Sistem",
      previous_team_name: typeof row.old_values?.transfer_from === "string" ? teamNames.get(row.old_values.transfer_from) ?? null : null,
      new_team_name: typeof row.new_values?.transfer_to === "string" ? teamNames.get(row.new_values.transfer_to) ?? null : null,
      })),
      activity: (auditRows ?? []).map(row => ({
        ...row,
        actor_name: row.actor_id ? names.get(row.actor_id) ?? "Anggota agensi" : "Sistem",
      })),
    },
    pagination: { page, pageSize, total: count ?? 0 },
  });
}
