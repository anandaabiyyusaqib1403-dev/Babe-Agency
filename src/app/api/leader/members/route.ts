import { NextRequest, NextResponse } from "next/server";
import { getLeaderHubAccess, reportLeaderHubQueryError } from "@/lib/leader-hub";
import { getLeaderAgencyMemberDirectory } from "@/lib/leader-hub-service";

const PAGE_SIZE_MAX = 100;

function parsePositiveInteger(value: string | null, fallback: number, max: number) {
  if (value === null) return fallback;
  if (!/^[1-9]\d*$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed <= max ? parsed : null;
}

export async function GET(request: NextRequest) {
  const access = await getLeaderHubAccess();
  if (access.status === "unauthenticated") {
    return NextResponse.json({ error: "authentication_required" }, { status: 401 });
  }
  if (access.status !== "authorized") {
    const status = access.status === "forbidden" ? 403 : 503;
    return NextResponse.json({ error: access.status === "forbidden" ? "leader_access_required" : "leader_hub_unavailable" }, { status });
  }

  const params = request.nextUrl.searchParams;
  const page = parsePositiveInteger(params.get("page"), 1, 1_000_000);
  const pageSize = parsePositiveInteger(params.get("pageSize"), 25, PAGE_SIZE_MAX);
  const search = (params.get("search") ?? "").trim();
  const status = params.get("status") ?? "active";
  const assignment = params.get("assignment") ?? "all";
  const teamId = params.get("teamId");
  if (page === null || pageSize === null || search.length > 100
    || !["active", "inactive", "all"].includes(status)
    || !["all", "assigned", "unassigned"].includes(assignment)
    || (teamId !== null && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(teamId))) {
    return NextResponse.json({ error: "invalid_query" }, { status: 400 });
  }

  const start = (page - 1) * pageSize;
  if (!Number.isSafeInteger(start)) {
    return NextResponse.json({ error: "invalid_query" }, { status: 400 });
  }

  const database = access.context.supabase;
  if (access.scope === "team") {
    if (access.role === "super_admin") {
      if (status !== "active" || assignment !== "all" || teamId) {
        return NextResponse.json({ error: "member_filters_unavailable" }, { status: 503 });
      }
      return getAgencyScopedMemberDirectory(database, access, {
        page,
        pageSize,
        offset: start,
        search,
      });
    }
    return getTeamScopedMemberDirectory(database, access.context.user.id, {
      page,
      pageSize,
      offset: start,
      search,
      status: status as "active" | "inactive" | "all",
      assignment: assignment as "all" | "assigned" | "unassigned",
      teamId,
    });
  }
  if (access.scope === "agency") {
    if (status !== "active" || assignment !== "all" || teamId) {
      return NextResponse.json({ error: "member_filters_unavailable" }, { status: 503 });
    }

    return getAgencyScopedMemberDirectory(database, access, {
      page,
      pageSize,
      offset: start,
      search,
    });
  }
  return NextResponse.json({ error: "leader_access_required" }, { status: 403 });
}

async function getAgencyScopedMemberDirectory(
  database: Parameters<typeof getLeaderAgencyMemberDirectory>[0],
  access: Extract<Awaited<ReturnType<typeof getLeaderHubAccess>>, { status: "authorized" }>,
  input: { page: number; pageSize: number; offset: number; search: string },
) {
  const legacyDirectory = await getLeaderAgencyMemberDirectory(database, {
    search: input.search,
    limit: input.pageSize,
    offset: input.offset,
  });
  if (legacyDirectory.error) {
    reportLeaderHubQueryError("agency member directory", legacyDirectory.error);
    return NextResponse.json({ error: "member_directory_unavailable" }, { status: 503 });
  }

  const directoryResult = legacyDirectory.data as { data: Array<{ id: string; full_name: string; is_active: boolean; joined_at: string; job_title: string | null }>; total: number };
  const members = directoryResult.data ?? [];

  const memberIds = (members ?? []).map(member => member.id);
  const membershipsResult = memberIds.length
    ? await database
        .from("leader_team_memberships")
        .select("id,team_id,member_id,position,department,status,joined_at")
        .in("member_id", memberIds)
        .is("ended_at", null)
        .order("joined_at", { ascending: false })
        .abortSignal(AbortSignal.timeout(10_000))
    : { data: [], error: null };

  if (membershipsResult.error) {
    reportLeaderHubQueryError("agency member team memberships", membershipsResult.error);
    return NextResponse.json({ error: "member_directory_unavailable" }, { status: 503 });
  }

  const teamIds = [...new Set((membershipsResult.data ?? []).map(membership => membership.team_id))];
  const teamsResult = teamIds.length
    ? await database
        .from("leader_teams")
        .select("id,name,status")
        .in("id", teamIds)
        .abortSignal(AbortSignal.timeout(10_000))
    : { data: [], error: null };

  if (teamsResult.error) {
    reportLeaderHubQueryError("agency member team names", teamsResult.error);
    return NextResponse.json({ error: "member_directory_unavailable" }, { status: 503 });
  }

  const teamsById = new Map((teamsResult.data ?? []).map(team => [team.id, team]));
  const membershipsByMember = new Map<string, Array<{
    id: string;
    teamId: string;
    teamName: string;
    teamStatus: string;
    position: string;
    department: string;
    status: string;
    joinedAt: string;
  }>>();

  for (const membership of membershipsResult.data ?? []) {
    const team = teamsById.get(membership.team_id);
    if (!team) continue;
    const rows = membershipsByMember.get(membership.member_id) ?? [];
    rows.push({
      id: membership.id,
      teamId: membership.team_id,
      teamName: team.name,
      teamStatus: team.status,
      position: membership.position,
      department: membership.department,
      status: membership.status,
      joinedAt: membership.joined_at,
    });
    membershipsByMember.set(membership.member_id, rows);
  }

  return NextResponse.json({
    data: (members ?? []).map(member => ({
      id: member.id,
      fullName: member.full_name,
      isActive: member.is_active,
      joinedAt: member.joined_at,
      jobTitle: member.job_title,
      role: null,
      leaderEligible: false,
      teams: membershipsByMember.get(member.id) ?? [],
    })),
    pagination: { page: input.page, pageSize: input.pageSize, total: directoryResult.total ?? 0 },
    capabilities: { memberStatus: false, assignmentFilter: false, teamFilter: false, searchFields: "name" },
  });
}

async function getTeamScopedMemberDirectory(
  database: Parameters<typeof getLeaderAgencyMemberDirectory>[0],
  userId: string,
  input: {
    page: number;
    pageSize: number;
    offset: number;
    search: string;
    status: "active" | "inactive" | "all";
    assignment: "all" | "assigned" | "unassigned";
    teamId: string | null;
  },
) {
  if (input.status !== "active" || input.assignment === "unassigned") {
    return NextResponse.json({ error: "agency_leader_access_required" }, { status: 403 });
  }

  const assignments = await database
    .from("leader_team_leaders")
    .select("team_id")
    .eq("member_id", userId)
    .abortSignal(AbortSignal.timeout(10_000));
  if (assignments.error) {
    reportLeaderHubQueryError("team scoped leader team assignments", assignments.error, {
      route: "/api/leader/members",
      stage: "database",
      authorization: "team",
      httpStatus: 503,
    });
    return NextResponse.json({ error: "member_directory_unavailable" }, { status: 503 });
  }

  const allowedTeamIds = [...new Set((assignments.data ?? []).map(row => row.team_id))];
  if (input.teamId && !allowedTeamIds.includes(input.teamId)) {
    return NextResponse.json({ error: "leader_team_access_required" }, { status: 403 });
  }

  const scopedTeamIds = input.teamId ? [input.teamId] : allowedTeamIds;
  if (!scopedTeamIds.length) {
    return NextResponse.json({
      data: [],
      pagination: { page: input.page, pageSize: input.pageSize, total: 0 },
      summary: { activeMembers: 0, inactiveMembers: 0, assignedMembers: 0, unassignedMembers: 0 },
      capabilities: { memberStatus: false, assignmentFilter: false, teamFilter: true, searchFields: "name-role-team" },
    });
  }

  const [teamRows, membershipRows] = await Promise.all([
    database
      .from("leader_teams")
      .select("id,name,status")
      .in("id", scopedTeamIds)
      .abortSignal(AbortSignal.timeout(10_000)),
    database
      .from("leader_team_memberships")
      .select("id,team_id,member_id,position,department,status,joined_at")
      .in("team_id", scopedTeamIds)
      .is("ended_at", null)
      .abortSignal(AbortSignal.timeout(10_000)),
  ]);
  if (teamRows.error || membershipRows.error) {
    reportLeaderHubQueryError("team scoped member directory", teamRows.error ?? membershipRows.error, {
      route: "/api/leader/members",
      stage: "database",
      authorization: "team",
      httpStatus: 503,
    });
    return NextResponse.json({ error: "member_directory_unavailable" }, { status: 503 });
  }

  const teamById = new Map((teamRows.data ?? []).map(team => [team.id, team]));
  const activeTeamIds = new Set((teamRows.data ?? []).filter(team => team.status === "active").map(team => team.id));
  const memberships = (membershipRows.data ?? []).filter(membership => activeTeamIds.has(membership.team_id));
  const memberIds = [...new Set(memberships.map(membership => membership.member_id))];
  if (!memberIds.length) {
    return NextResponse.json({
      data: [],
      pagination: { page: input.page, pageSize: input.pageSize, total: 0 },
      summary: { activeMembers: 0, inactiveMembers: 0, assignedMembers: 0, unassignedMembers: 0 },
      capabilities: { memberStatus: false, assignmentFilter: false, teamFilter: true, searchFields: "name-role-team" },
    });
  }

  const [memberRows, leaderRows] = await Promise.all([
    database
      .from("agency_members")
      .select("id,full_name,role,is_active,joined_at")
      .in("id", memberIds)
      .abortSignal(AbortSignal.timeout(10_000)),
    database
      .from("leader_access")
      .select("member_id,access_role")
      .in("member_id", memberIds)
      .abortSignal(AbortSignal.timeout(10_000)),
  ]);
  if (memberRows.error || leaderRows.error) {
    reportLeaderHubQueryError("team scoped member identity lookup", memberRows.error ?? leaderRows.error, {
      route: "/api/leader/members",
      stage: "database",
      authorization: "team",
      httpStatus: 503,
    });
    return NextResponse.json({ error: "member_directory_unavailable" }, { status: 503 });
  }

  const membershipsByMember = new Map<string, Array<{
    teamId: string;
    teamName: string;
    teamStatus: string;
    position: string;
    department: string;
    status: string;
    joinedAt: string;
  }>>();
  for (const membership of memberships) {
    const team = teamById.get(membership.team_id);
    if (!team) continue;
    const rows = membershipsByMember.get(membership.member_id) ?? [];
    rows.push({
      teamId: membership.team_id,
      teamName: team.name,
      teamStatus: team.status,
      position: membership.position,
      department: membership.department,
      status: membership.status,
      joinedAt: membership.joined_at,
    });
    membershipsByMember.set(membership.member_id, rows);
  }

  const leaderEligibleIds = new Set(
    (leaderRows.data ?? []).filter(row => row.access_role === "leader").map(row => row.member_id),
  );
  const normalizedSearch = input.search.trim().toLowerCase();
  const filtered = (memberRows.data ?? [])
    .filter(member => member.is_active)
    .filter(member => {
      if (input.assignment === "assigned") {
        return (membershipsByMember.get(member.id) ?? []).some(team => team.status === "active");
      }
      return true;
    })
    .filter(member => {
      if (!normalizedSearch) return true;
      const teams = membershipsByMember.get(member.id) ?? [];
      return `${member.full_name} ${member.role ?? ""} ${teams.map(team => `${team.teamName} ${team.position} ${team.department}`).join(" ")}`
        .toLowerCase()
        .includes(normalizedSearch);
    })
    .sort((a, b) => a.full_name.localeCompare(b.full_name, "id") || a.id.localeCompare(b.id));

  const activeCount = filtered.filter(member => member.is_active).length;
  const paged = filtered.slice(input.offset, input.offset + input.pageSize);
  return NextResponse.json({
    data: paged.map(member => ({
      id: member.id,
      fullName: member.full_name,
      isActive: member.is_active,
      joinedAt: member.joined_at,
      jobTitle: null,
      role: member.role,
      leaderEligible: leaderEligibleIds.has(member.id),
      teams: membershipsByMember.get(member.id) ?? [],
    })),
    pagination: { page: input.page, pageSize: input.pageSize, total: filtered.length },
    summary: {
      activeMembers: activeCount,
      inactiveMembers: 0,
      assignedMembers: activeCount,
      unassignedMembers: 0,
    },
    capabilities: { memberStatus: false, assignmentFilter: false, teamFilter: true, searchFields: "name-role-team" },
  });
}
