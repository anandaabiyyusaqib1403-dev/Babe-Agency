import { NextRequest, NextResponse } from "next/server";
import { authorizeLeaderHubRequest, isRecord, isUuid, leaderHubRpcError } from "@/lib/leader-hub-api";
import { createLeaderTeam, getLeaderTeamManagementDirectory, setLeaderTeamLeader, setLeaderTeamMembership } from "@/lib/leader-hub-service";

const maxPageSize = 100;

function positiveInteger(value: string | null, fallback: number, max: number) {
  if (value === null) return fallback;
  if (!/^[1-9]\d*$/.test(value)) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number <= max ? number : null;
}

export async function GET(request: NextRequest) {
  const result = await authorizeLeaderHubRequest();
  if ("response" in result) return result.response;

  const page = positiveInteger(request.nextUrl.searchParams.get("page"), 1, 1_000_000);
  const pageSize = positiveInteger(request.nextUrl.searchParams.get("pageSize"), 25, maxPageSize);
  const status = request.nextUrl.searchParams.get("status");
  const search = (request.nextUrl.searchParams.get("search") ?? "").trim();
  const sort = request.nextUrl.searchParams.get("sort") ?? "name_asc";
  const allowedSorts = new Set(["name_asc", "name_desc", "newest", "oldest", "members"]);
  if (page === null || pageSize === null || search.length > 100 || !allowedSorts.has(sort)
    || (status !== null && status !== "active" && status !== "inactive")) {
    return NextResponse.json({ error: "invalid_query" }, { status: 400 });
  }
  const start = (page - 1) * pageSize;
  if (!Number.isSafeInteger(start)) return NextResponse.json({ error: "invalid_query" }, { status: 400 });

  const database = result.access.context.supabase;
  // Opt-in for Overview; existing directory consumers retain their response and query cost.
  async function respondWithTeams<T extends { id: string; status: string }>(data: T[], total: number, features: Record<string, boolean>) {
    if (request.nextUrl.searchParams.get("includeTeamCapabilities") !== "1") {
      return NextResponse.json({ data, pagination: { page, pageSize, total }, capabilities: features });
    }
    const resolved = await Promise.all(data.map(async team => {
      const management = await database.rpc("can_manage_leader_team", { p_team: team.id });
      return { team, management };
    }));
    const failed = resolved.find(item => item.management.error || typeof item.management.data !== "boolean");
    if (failed) return leaderHubRpcError("leader team capability resolution", failed.management.error ?? { message: "team_capabilities_unavailable" });
    return NextResponse.json({
      data: resolved.map(({ team, management }) => ({ ...team, capabilities: {
        teamId: team.id,
        canView: true, // Rows already passed the authorized directory RPC or RLS query.
        canManage: management.data === true,
        canManageMemberships: management.data === true && team.status === "active",
      } })),
      pagination: { page, pageSize, total },
      capabilities: features,
    });
  }
  const directory = await getLeaderTeamManagementDirectory(database, {
    search,
    status: status as "active" | "inactive" | null,
    sort: sort as "name_asc" | "name_desc" | "newest" | "oldest" | "members",
    limit: pageSize,
    offset: start,
  });
  if (!directory.error) {
    if (request.nextUrl.searchParams.get("includeTeamCapabilities") === "1") {
      const payload = directory.data;
      if (!isRecord(payload) || !Array.isArray(payload.data) || typeof payload.total !== "number"
        || !Number.isSafeInteger(payload.total) || payload.total < 0
        || payload.data.some(team => !isRecord(team) || typeof team.id !== "string" || typeof team.status !== "string")) {
        return leaderHubRpcError("leader team directory response", { message: "invalid_team_directory_response" });
      }
    }
    const payload = directory.data as { data?: { id: string; status: string }[]; total?: number } | null;
    return respondWithTeams(payload?.data ?? [], payload?.total ?? 0, { leaderSearch: true, memberSort: true, activeMemberCount: true });
  }
  if (!isMissingFunction(directory.error)) return leaderHubRpcError("leader team management directory", directory.error);

  if (sort === "members") {
    return NextResponse.json({ error: "team_directory_feature_unavailable" }, { status: 503 });
  }
  let query = database
    .from("leader_teams")
    .select("id,name,description,status,created_at,updated_at", { count: "exact" })
    .order(sort.startsWith("name_") ? "name" : "created_at", { ascending: sort === "name_asc" || sort === "oldest" })
    .order("id", { ascending: true })
    .range(start, start + pageSize - 1)
    .abortSignal(AbortSignal.timeout(10_000));
  if (status) query = query.eq("status", status);
  let leaderTeamIds: string[] = [];
  if (search && result.access.scope === "agency") {
    const escaped = search.replace(/[\\%_*,().]/g, "\\$&");
    const matchingMembers = await database.from("agency_members")
      .select("id")
      .eq("is_active", true)
      .ilike("full_name", `%${escaped}%`)
      .limit(500);
    if (matchingMembers.error) return leaderHubRpcError("leader team leader search", matchingMembers.error);
    const matchingMemberIds = (matchingMembers.data ?? []).map(member => member.id);
    if (matchingMemberIds.length) {
      const assignments = await database.from("leader_team_leaders")
        .select("team_id")
        .in("member_id", matchingMemberIds);
      if (assignments.error) return leaderHubRpcError("leader team leader search", assignments.error);
      leaderTeamIds = [...new Set((assignments.data ?? []).map(row => row.team_id))];
    }
    const filters = [`name.ilike.%${escaped}%`, `description.ilike.%${escaped}%`];
    if (leaderTeamIds.length) filters.push(`id.in.(${leaderTeamIds.join(",")})`);
    query = query.or(filters.join(","));
  }

  const { data: teams, count, error } = await query;
  if (error) return leaderHubRpcError("leader team list", error);

  const ids = (teams ?? []).map(team => team.id);
  const [membershipCounts, assignments] = ids.length
    ? await Promise.all([
      database.rpc("get_leader_team_membership_counts", { p_team_ids: ids }),
      database.from("leader_team_leaders").select("team_id,member_id").in("team_id", ids),
    ])
    : [{ data: [], error: null }, { data: [], error: null }];
  if (membershipCounts.error) return leaderHubRpcError("leader team membership counts", membershipCounts.error);
  if (assignments.error) return leaderHubRpcError("leader team leaders", assignments.error);
  const leaderIds = [...new Set((assignments.data ?? []).map(row => row.member_id))];
  const leaderMembers = leaderIds.length
    ? await database.from("agency_members").select("id,full_name").in("id", leaderIds)
    : { data: [], error: null };
  if (leaderMembers.error) return leaderHubRpcError("leader team leaders", leaderMembers.error);
  const counts = new Map<string, number>();
  for (const membership of membershipCounts.data ?? []) {
    counts.set(membership.team_id, Number(membership.membership_count));
  }

  const names = new Map((leaderMembers.data ?? []).map(member => [member.id, member.full_name]));
  const leaderNames = new Map<string, Array<{ id: string; fullName: string }>>();
  for (const assignment of assignments.data ?? []) {
    const rows = leaderNames.get(assignment.team_id) ?? [];
    rows.push({ id: assignment.member_id, fullName: names.get(assignment.member_id) ?? "Anggota agensi" });
    leaderNames.set(assignment.team_id, rows);
  }
  return respondWithTeams(
    (teams ?? []).map(team => ({ ...team, membershipCount: counts.get(team.id) ?? 0, countKind: "recorded", leaders: leaderNames.get(team.id) ?? [] })),
    count ?? 0,
    { leaderSearch: true, memberSort: false, activeMemberCount: false },
  );
}

export async function POST(request: NextRequest) {
  const result = await authorizeLeaderHubRequest();
  if ("response" in result) return result.response;
  const body: unknown = await request.json().catch(() => null);
  if (!isRecord(body)
    || typeof body.name !== "string" || body.name.trim().length < 1 || body.name.trim().length > 100
    || (body.description !== undefined && (typeof body.description !== "string" || body.description.length > 2000))
    || (body.leaderId !== undefined && body.leaderId !== null && !isUuid(body.leaderId))
    || (body.initialMemberIds !== undefined && (!Array.isArray(body.initialMemberIds) || body.initialMemberIds.length > 100 || body.initialMemberIds.some(id => !isUuid(id))))) {
    return NextResponse.json({ error: "invalid_team" }, { status: 400 });
  }

  if (!result.access.canManage) return NextResponse.json({ error: "agency_leader_access_required" }, { status: 403 });
  const name = body.name.trim();
  const database = result.access.context.supabase;
  const escapedName = name.replace(/[\\%_]/g, "\\$&");
  const existingName = await database.from("leader_teams").select("id").ilike("name", escapedName).limit(1);
  if (existingName.error) return leaderHubRpcError("leader team duplicate check", existingName.error);
  if (existingName.data?.length) return NextResponse.json({ error: "leader_team_name_conflict" }, { status: 409 });

  const description = typeof body.description === "string" ? body.description : "";
  const leaderId = typeof body.leaderId === "string" ? body.leaderId : null;
  const initialMemberIds = [...new Set([
    ...(Array.isArray(body.initialMemberIds) ? body.initialMemberIds as string[] : []),
    ...(leaderId ? [leaderId] : []),
  ])];
  const created = await createLeaderTeam(database, { name, description });
  if (created.error && isMissingFunction(created.error)) {
    return NextResponse.json({ error: "team_creation_workflow_unavailable" }, { status: 503 });
  }
  if (created.error) return leaderHubRpcError("leader team create", created.error);
  const createdTeamId = typeof created.data === "string" ? created.data : null;
  if (!createdTeamId || !isUuid(createdTeamId)) {
    return NextResponse.json({ error: "leader_team_creation_failed" }, { status: 503 });
  }

  const membershipFailures: Array<{ memberId: string; error: string }> = [];
  for (const memberId of initialMemberIds) {
    const saved = await setLeaderTeamMembership(database, {
      teamId: createdTeamId,
      memberId,
      position: "",
      department: "",
      responsibilities: "",
      status: "active",
    });
    if (saved.error) {
      membershipFailures.push({
        memberId,
        error: typeof saved.error === "object" && saved.error !== null && "message" in saved.error
          ? String(saved.error.message)
          : "membership_save_failed",
      });
    }
  }

  const leaderMembershipFailed = leaderId && membershipFailures.some(failure => failure.memberId === leaderId);
  const leaderFailure = leaderId
    ? leaderMembershipFailed || Boolean((await setLeaderTeamLeader(database, createdTeamId, leaderId, true)).error)
    : false;

  return NextResponse.json({
    data: {
      id: createdTeamId,
      complete: !leaderFailure && membershipFailures.length === 0,
      leaderFailure,
      membershipFailures: membershipFailures.map(failure => failure.memberId),
    },
  }, { status: 201 });
}

function isMissingFunction(error: unknown) {
  if (typeof error !== "object" || error === null) return false;
  const detail = error as { code?: unknown; message?: unknown };
  return detail.code === "42883" || detail.code === "PGRST202";
}
