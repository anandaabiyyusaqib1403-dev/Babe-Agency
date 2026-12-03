export type PerformanceScope = "agency" | "team";

export type PerformanceState =
  | "ACCESS_LOADING"
  | "ACCESS_DENIED"
  | "ACCESS_ERROR"
  | "NO_ASSIGNED_TEAMS"
  | "DATA_LOADING"
  | "DATA_ERROR"
  | "READY";

export type TrendEmptyState =
  | "NONE"
  | "EMPTY_TREND";

export type ActivityEmptyState =
  | "NONE"
  | "NO_SEARCH_RESULTS"
  | "EMPTY_OPERATIONAL";

export type EvaluationEmptyState =
  | "NONE"
  | "NO_FILTER_RESULTS"
  | "EMPTY_EVALUATIONS";

export type PerformanceTeam = {
  id: string;
  name: string;
  status: "active" | "inactive";
};

export function resolveLeaderPerformanceScope(input: {
  scope: PerformanceScope;
  teams: PerformanceTeam[];
  teamsLoaded: boolean;
  requestedTeamId?: string;
}): {
  effectiveTeamId: string;
  allowedTeamIds: string[];
  noAssignedTeams: boolean;
} {
  const activeTeams = input.teams.filter(t => t.status === "active");
  const allowedTeamIds = activeTeams.map(t => t.id);

  if (input.scope === "agency") {
    const validRequested = input.requestedTeamId && (input.requestedTeamId === "all" || allowedTeamIds.includes(input.requestedTeamId));
    return {
      effectiveTeamId: validRequested ? input.requestedTeamId! : "all",
      allowedTeamIds,
      noAssignedTeams: false,
    };
  }

  // Team scope
  if (input.teamsLoaded && activeTeams.length === 0) {
    return {
      effectiveTeamId: "",
      allowedTeamIds: [],
      noAssignedTeams: true,
    };
  }

  const matchesRequested = input.requestedTeamId && allowedTeamIds.includes(input.requestedTeamId);
  return {
    effectiveTeamId: matchesRequested ? input.requestedTeamId! : (allowedTeamIds[0] ?? ""),
    allowedTeamIds,
    noAssignedTeams: false,
  };
}

export function deriveLeaderPerformanceState(input: {
  access: "loading" | "error" | "denied" | "authorized";
  teamsLoading: boolean;
  teamsError: string | null;
  noAssignedTeams: boolean;
  performanceLoading: boolean;
  performanceError: string | null;
}): {
  state: PerformanceState;
  error?: string;
} {
  if (input.access === "loading") return { state: "ACCESS_LOADING" };
  if (input.access === "error") return { state: "ACCESS_ERROR", error: "Akses Leader Hub belum dapat diverifikasi." };
  if (input.access === "denied") return { state: "ACCESS_DENIED", error: "Akses ke halaman performa ditolak." };

  if (input.teamsLoading) return { state: "DATA_LOADING" };
  if (input.teamsError) return { state: "DATA_ERROR", error: input.teamsError };
  if (input.noAssignedTeams) return { state: "NO_ASSIGNED_TEAMS" };

  if (input.performanceLoading) return { state: "DATA_LOADING" };
  if (input.performanceError) return { state: "DATA_ERROR", error: input.performanceError };

  return { state: "READY" };
}

export function calculateCompletionRate(assigned: unknown, completed: unknown): number | null {
  const assignedNum = typeof assigned === "number" ? assigned : Number(assigned);
  const completedNum = typeof completed === "number" ? completed : Number(completed);

  if (!Number.isFinite(assignedNum) || !Number.isFinite(completedNum) || assignedNum <= 0) {
    return null;
  }
  const rate = (completedNum / assignedNum) * 100;
  return Math.round(rate * 10) / 10;
}

export function formatCompletionRate(rate: number | null | undefined): string {
  if (typeof rate !== "number" || !Number.isFinite(rate)) return "-";
  return `${new Intl.NumberFormat("id-ID", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(rate)}%`;
}

export function deriveTrendEmptyState(input: {
  loading: boolean;
  error: string | null;
  completionsCount: number;
}): TrendEmptyState {
  if (input.loading || input.error) return "NONE";
  return input.completionsCount === 0 ? "EMPTY_TREND" : "NONE";
}

export function deriveActivityEmptyState(input: {
  loading: boolean;
  error: string | null;
  rowsCount: number;
  search: string;
}): ActivityEmptyState {
  if (input.loading || input.error) return "NONE";
  if (input.rowsCount > 0) return "NONE";
  return input.search.trim() ? "NO_SEARCH_RESULTS" : "EMPTY_OPERATIONAL";
}

export function deriveEvaluationEmptyState(input: {
  loading: boolean;
  error: string | null;
  itemsCount: number;
  totalRecords: number;
}): EvaluationEmptyState {
  if (input.loading || input.error) return "NONE";
  if (input.itemsCount > 0) return "NONE";
  return input.totalRecords > 0 ? "NO_FILTER_RESULTS" : "EMPTY_EVALUATIONS";
}
