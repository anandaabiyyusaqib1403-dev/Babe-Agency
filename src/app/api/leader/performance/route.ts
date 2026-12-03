import { NextRequest, NextResponse } from "next/server";
import { authorizeLeaderHubRequest, isUuid, leaderHubRpcError } from "@/lib/leader-hub-api";
import { getLeaderTaskPerformance } from "@/lib/leader-hub-service";
import { reportLeaderHubQueryError } from "@/lib/leader-hub";

function validDate(value: string | null): value is string {
  return value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(`${value}T00:00:00.000Z`))
    && new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;
}

function isMissingFunction(error: unknown) {
  if (typeof error !== "object" || error === null) return false;
  const detail = error as { code?: unknown; message?: unknown };
  const message = typeof detail.message === "string" ? detail.message : "";
  return detail.code === "42883"
    || detail.code === "PGRST202"
    || message.includes("does not exist")
    || message.includes("schema cache")
    || message.includes("prerequisites_missing");
}

function getTimezoneOffsetMs(date: Date, timezone: string): number {
  try {
    const utcDate = new Date(date.toLocaleString("en-US", { timeZone: "UTC" }));
    const tzDate = new Date(date.toLocaleString("en-US", { timeZone: timezone }));
    return tzDate.getTime() - utcDate.getTime();
  } catch {
    return 7 * 3600 * 1000;
  }
}

function getPeriodUtcBounds(from: string, to: string, timezone: string): { startUtc: Date; endUtc: Date } {
  const dFrom = new Date(`${from}T00:00:00Z`);
  const offsetFrom = getTimezoneOffsetMs(dFrom, timezone);
  const startUtc = new Date(dFrom.getTime() - offsetFrom);

  const nextDay = new Date(`${to}T00:00:00Z`);
  nextDay.setUTCDate(nextDay.getUTCDate() + 1);
  const offsetTo = getTimezoneOffsetMs(nextDay, timezone);
  const endUtc = new Date(nextDay.getTime() - offsetTo);

  return { startUtc, endUtc };
}

function formatLocalDate(isoString: string, timezone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(isoString));
  } catch {
    return isoString.slice(0, 10);
  }
}

type FallbackDatabase = {
  from: (table: string) => any;
};

async function getLeaderPerformanceDirect(
  database: FallbackDatabase,
  input: {
    periodStart: string;
    periodEnd: string;
    memberId: string | null;
    scopedTeamIds: string[] | null;
    targetTeamId: string | null;
    status: string | null;
    search: string;
    sort: string;
    limit: number;
    offset: number;
  },
) {
  const { data: settingsData, error: settingsError } = await database
    .from("agency_settings")
    .select("id, timezone")
    .eq("is_singleton", true)
    .abortSignal(AbortSignal.timeout(10_000))
    .maybeSingle();

  if (settingsError) {
    return { data: null, error: settingsError };
  }

  const isConfigured = Boolean(settingsData);
  const timezone = settingsData?.timezone ?? "Asia/Jakarta";

  const effectiveTeamIds = input.targetTeamId ? [input.targetTeamId] : input.scopedTeamIds;
  let allowedMemberIds: string[] | null = null;

  if (effectiveTeamIds && effectiveTeamIds.length > 0) {
    const { data: memberships, error: membershipError } = await database
      .from("leader_team_memberships")
      .select("member_id")
      .in("team_id", effectiveTeamIds)
      .eq("status", "active")
      .is("ended_at", null)
      .abortSignal(AbortSignal.timeout(10_000));

    if (membershipError) {
      return { data: null, error: membershipError };
    }

    allowedMemberIds = Array.from(new Set<string>((memberships ?? []).map((m: { member_id: string }) => m.member_id)));
    if (allowedMemberIds.length === 0) {
      return {
        data: {
          available: isConfigured,
          hasActivity: false,
          source: "weekly_work_planner",
          definition: {
            assigned: "Non-cancelled primary-assignee tasks created in the selected local-date range.",
            completed: "Tasks completed in the selected local-date range.",
            inProgress: "Tasks currently in status in_progress; review and revision remain separate statuses.",
          },
          summary: { assignedTasks: 0, completedTasks: 0, inProgressTasks: 0 },
          pagination: { total: 0, limit: input.limit, offset: input.offset },
          completionsByDate: [],
          byMember: [],
        },
        error: null,
      };
    }
  }

  let memberQuery = database
    .from("agency_members")
    .select("id, full_name")
    .eq("is_active", true)
    .abortSignal(AbortSignal.timeout(10_000));

  if (input.memberId) {
    memberQuery = memberQuery.eq("id", input.memberId);
  }
  if (allowedMemberIds !== null) {
    memberQuery = memberQuery.in("id", allowedMemberIds);
  }
  if (input.search) {
    memberQuery = memberQuery.ilike("full_name", `%${input.search}%`);
  }

  const { data: membersData, error: membersError } = await memberQuery;
  if (membersError) {
    return { data: null, error: membersError };
  }

  const activeMembers: Array<{ id: string; full_name: string }> = membersData ?? [];
  const memberIds = activeMembers.map(m => m.id);

  if (memberIds.length === 0) {
    return {
      data: {
        available: isConfigured,
        hasActivity: false,
        source: "weekly_work_planner",
        definition: {
          assigned: "Non-cancelled primary-assignee tasks created in the selected local-date range.",
          completed: "Tasks completed in the selected local-date range.",
          inProgress: "Tasks currently in status in_progress; review and revision remain separate statuses.",
        },
        summary: { assignedTasks: 0, completedTasks: 0, inProgressTasks: 0 },
        pagination: { total: 0, limit: input.limit, offset: input.offset },
        completionsByDate: [],
        byMember: [],
      },
      error: null,
    };
  }

  const memberTeams = new Map<string, string[]>();
  const { data: teamMemberships, error: teamsError } = await database
    .from("leader_team_memberships")
    .select("member_id, team_id, leader_teams(id, name, status)")
    .in("member_id", memberIds)
    .eq("status", "active")
    .is("ended_at", null)
    .abortSignal(AbortSignal.timeout(10_000));

  if (!teamsError && teamMemberships) {
    for (const row of teamMemberships) {
      const team = row.leader_teams as { id?: string; name?: string; status?: string } | null;
      if (team && team.status === "active" && team.name) {
        const current = memberTeams.get(row.member_id) ?? [];
        if (!current.includes(team.name)) current.push(team.name);
        memberTeams.set(row.member_id, current);
      }
    }
  }

  const { startUtc, endUtc } = getPeriodUtcBounds(input.periodStart, input.periodEnd, timezone);
  const startIso = startUtc.toISOString();
  const endIso = endUtc.toISOString();

  let taskQuery = database
    .from("work_tasks")
    .select("id, assigned_to, status, created_at, completed_at, updated_at, title, due_date")
    .in("assigned_to", memberIds)
    .abortSignal(AbortSignal.timeout(10_000));

  if (input.status) {
    taskQuery = taskQuery.eq("status", input.status);
  }

  const { data: taskRows, error: tasksError } = await taskQuery;
  if (tasksError) {
    return { data: null, error: tasksError };
  }

  const allTasks: Array<{
    id: string;
    assigned_to: string;
    status: string;
    created_at: string;
    completed_at: string | null;
    updated_at: string | null;
    title: string | null;
    due_date: string | null;
  }> = taskRows ?? [];

  const inScopeTasks = allTasks.filter(t => {
    const inCreated = t.created_at >= startIso && t.created_at < endIso;
    const inCompleted = Boolean(t.completed_at && t.completed_at >= startIso && t.completed_at < endIso);
    const inOpenStatus = ["todo", "in_progress", "review", "revision"].includes(t.status);
    return inCreated || inCompleted || inOpenStatus;
  });

  const memberTasksMap = new Map<string, typeof inScopeTasks>();
  for (const t of inScopeTasks) {
    const list = memberTasksMap.get(t.assigned_to) ?? [];
    list.push(t);
    memberTasksMap.set(t.assigned_to, list);
  }

  const memberStats = activeMembers.map(m => {
    const tasks = memberTasksMap.get(m.id) ?? [];
    let assignedCount = 0;
    let completedCount = 0;
    let inProgressCount = 0;
    let cohortCompletedCount = 0;
    let lastActivity: string | null = null;

    for (const t of tasks) {
      const inCreated = t.created_at >= startIso && t.created_at < endIso;
      const inCompleted = Boolean(t.completed_at && t.completed_at >= startIso && t.completed_at < endIso);

      if (inCreated && t.status !== "cancelled") {
        assignedCount++;
      }
      if (t.status === "done" && inCompleted) {
        completedCount++;
      }
      if (t.status === "in_progress") {
        inProgressCount++;
      }
      if (inCreated && t.status === "done") {
        cohortCompletedCount++;
      }
      if (t.updated_at) {
        if (!lastActivity || t.updated_at > lastActivity) {
          lastActivity = t.updated_at;
        }
      }
    }

    const recentTasks = [...tasks]
      .sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? ""))
      .slice(0, 5)
      .map(t => ({
        title: t.title ?? "Task",
        status: String(t.status ?? ""),
        due_date: t.due_date ?? null,
        updated_at: t.updated_at ?? t.created_at,
      }));

    const completionRate = assignedCount > 0
      ? Math.round((cohortCompletedCount * 100 / assignedCount) * 10) / 10
      : null;

    return {
      member_id: m.id,
      full_name: m.full_name,
      teams: memberTeams.get(m.id) ?? [],
      assigned_tasks: assignedCount,
      completed_tasks: completedCount,
      in_progress_tasks: inProgressCount,
      completion_rate: completionRate,
      last_activity_at: lastActivity,
      recent_tasks: recentTasks,
    };
  });

  const completionsDateMap = new Map<string, number>();
  for (const t of inScopeTasks) {
    if (t.status === "done" && t.completed_at && t.completed_at >= startIso && t.completed_at < endIso) {
      const localDate = formatLocalDate(t.completed_at, timezone);
      completionsDateMap.set(localDate, (completionsDateMap.get(localDate) ?? 0) + 1);
    }
  }

  const completionsByDate = Array.from(completionsDateMap.entries())
    .map(([date, completedTasks]) => ({ date, completedTasks }))
    .sort((a, b) => a.date.localeCompare(b.date));

  let totalAssigned = 0;
  let totalCompleted = 0;
  let totalInProgress = 0;

  for (const row of memberStats) {
    totalAssigned += row.assigned_tasks;
    totalCompleted += row.completed_tasks;
    totalInProgress += row.in_progress_tasks;
  }

  const summary = {
    assignedTasks: totalAssigned,
    completedTasks: totalCompleted,
    inProgressTasks: totalInProgress,
  };

  memberStats.sort((a, b) => {
    if (input.sort === "name_asc") return a.full_name.localeCompare(b.full_name, "id");
    if (input.sort === "name_desc") return b.full_name.localeCompare(a.full_name, "id");
    if (input.sort === "assigned_desc") return b.assigned_tasks - a.assigned_tasks || a.full_name.localeCompare(b.full_name, "id");
    if (input.sort === "completed_desc") return b.completed_tasks - a.completed_tasks || a.full_name.localeCompare(b.full_name, "id");
    return a.full_name.localeCompare(b.full_name, "id");
  });

  const total = memberStats.length;
  const pagedMembers = memberStats.slice(input.offset, input.offset + input.limit);

  return {
    data: {
      available: isConfigured,
      hasActivity: inScopeTasks.length > 0,
      source: "weekly_work_planner",
      definition: {
        assigned: "Non-cancelled primary-assignee tasks created in the selected local-date range.",
        completed: "Tasks completed in the selected local-date range.",
        inProgress: "Tasks currently in status in_progress; review and revision remain separate statuses.",
      },
      summary,
      pagination: { total, limit: input.limit, offset: input.offset },
      completionsByDate,
      byMember: pagedMembers,
    },
    error: null,
  };
}

export async function GET(request: NextRequest) {
  const result = await authorizeLeaderHubRequest();
  if ("response" in result) return result.response;

  const { access } = result;
  const database = access.context.supabase;

  const periodStart = request.nextUrl.searchParams.get("from");
  const periodEnd = request.nextUrl.searchParams.get("to");
  const memberValue = request.nextUrl.searchParams.get("memberId");
  const teamValue = request.nextUrl.searchParams.get("teamId");
  const statusValue = request.nextUrl.searchParams.get("status");
  const search = (request.nextUrl.searchParams.get("search") ?? "").trim();
  const sort = request.nextUrl.searchParams.get("sort") ?? "name_asc";
  const pageValue = request.nextUrl.searchParams.get("page") ?? "1";
  const pageSizeValue = request.nextUrl.searchParams.get("pageSize") ?? "25";
  const statuses = new Set(["todo", "in_progress", "review", "revision", "done", "cancelled"]);
  const page = /^\d+$/.test(pageValue) ? Number(pageValue) : NaN;
  const pageSize = /^\d+$/.test(pageSizeValue) ? Number(pageSizeValue) : NaN;

  if (!validDate(periodStart) || !validDate(periodEnd)
    || periodStart > periodEnd
    || (memberValue !== null && !isUuid(memberValue))
    || (teamValue !== null && !isUuid(teamValue))
    || (statusValue !== null && statusValue !== "all" && !statuses.has(statusValue))
    || search.length > 120 || !["name_asc", "name_desc", "assigned_desc", "completed_desc"].includes(sort)
    || !Number.isSafeInteger(page) || page < 1 || page > 1_000_000
    || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    return NextResponse.json({ error: "invalid_query" }, { status: 400 });
  }

  const dayDiff = (Date.parse(`${periodEnd}T00:00:00.000Z`) - Date.parse(`${periodStart}T00:00:00.000Z`)) / 86_400_000;
  if (dayDiff > 366 || dayDiff < 0) {
    return NextResponse.json({ error: "invalid_performance_period" }, { status: 400 });
  }

  let scopedTeamIds: string[] | null = null;

  if (access.scope === "team") {
    const assignments = await database
      .from("leader_team_leaders")
      .select("team_id")
      .eq("member_id", access.context.user.id)
      .abortSignal(AbortSignal.timeout(10_000));

    if (assignments.error) {
      reportLeaderHubQueryError("team scoped leader team assignments", assignments.error, {
        route: "/api/leader/performance",
        stage: "database",
        authorization: "team",
        httpStatus: 503,
      });
      return NextResponse.json({ error: "leader_hub_unavailable" }, { status: 503 });
    }

    const allowedTeamIds = Array.from(new Set<string>((assignments.data ?? []).map((row: { team_id: string }) => row.team_id)));
    if (!allowedTeamIds.length) {
      return NextResponse.json({
        data: {
          available: true,
          hasActivity: false,
          source: "weekly_work_planner",
          definition: {
            assigned: "Non-cancelled primary-assignee tasks created in the selected local-date range.",
            completed: "Tasks completed in the selected local-date range.",
            inProgress: "Tasks currently in status in_progress; review and revision remain separate statuses.",
          },
          summary: { assignedTasks: 0, completedTasks: 0, inProgressTasks: 0 },
          pagination: { total: 0, limit: pageSize, offset: (page - 1) * pageSize },
          completionsByDate: [],
          byMember: [],
          scopedNoTeam: true,
        },
        pagination: { page, pageSize, total: 0 },
        summary: { assignedTasks: 0, completedTasks: 0, inProgressTasks: 0 },
      });
    }

    if (teamValue && !allowedTeamIds.includes(teamValue)) {
      return NextResponse.json({ error: "leader_team_access_required" }, { status: 403 });
    }

    scopedTeamIds = teamValue ? [teamValue] : allowedTeamIds;
  } else if (access.scope === "agency") {
    if (teamValue) {
      scopedTeamIds = [teamValue];
    }
  }

  let rpcAttempt = null;
  if (!scopedTeamIds || scopedTeamIds.length === 1) {
    const rpcTeam = scopedTeamIds ? scopedTeamIds[0] : null;
    rpcAttempt = await getLeaderTaskPerformance(database, {
      periodStart,
      periodEnd,
      memberId: memberValue,
      teamId: rpcTeam,
      status: statusValue && statusValue !== "all" ? statusValue : null,
      search,
      sort,
      limit: pageSize,
      offset: (page - 1) * pageSize,
    });
  }

  if (rpcAttempt && !rpcAttempt.error && rpcAttempt.data !== null) {
    const dashboard = rpcAttempt.data as { byMember?: unknown[]; summary?: Record<string, number>; pagination?: { total?: number } };
    return NextResponse.json({
      data: dashboard,
      pagination: { page, pageSize, total: dashboard?.pagination?.total ?? 0 },
      summary: dashboard?.summary ?? null,
    });
  }

  if (rpcAttempt?.error && !isMissingFunction(rpcAttempt.error)) {
    return leaderHubRpcError("leader task performance", rpcAttempt.error);
  }

  const fallback = await getLeaderPerformanceDirect(database, {
    periodStart,
    periodEnd,
    memberId: memberValue,
    scopedTeamIds,
    targetTeamId: teamValue,
    status: statusValue && statusValue !== "all" ? statusValue : null,
    search,
    sort,
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });

  if (fallback.error) {
    return leaderHubRpcError("leader task performance direct query", fallback.error);
  }

  return NextResponse.json({
    data: fallback.data,
    pagination: { page, pageSize, total: fallback.data?.pagination?.total ?? 0 },
    summary: fallback.data?.summary ?? null,
  });
}
