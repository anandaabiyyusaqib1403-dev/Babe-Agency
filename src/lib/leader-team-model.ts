export type TeamDirectoryEmptyState =
  | "NO_SEARCH_RESULTS"
  | "NO_ELIGIBLE_MEMBERS"
  | "NO_ASSIGNED_TEAMS"
  | "NO_ACTIVE_MEMBERS"
  | "NO_MEMBERS_MATCH";

export function deriveTeamDirectoryEmptyState(input: {
  search: string;
  assignment: string;
  memberFiltersAvailable: boolean;
  memberStatus: string;
  scope: "agency" | "team";
  totalAssignedTeams: number | null;
}): TeamDirectoryEmptyState {
  if (input.search.trim()) return "NO_SEARCH_RESULTS";
  if (input.assignment === "unassigned" && input.memberFiltersAvailable) return "NO_ELIGIBLE_MEMBERS";
  if (input.scope === "team" && input.totalAssignedTeams === 0) return "NO_ASSIGNED_TEAMS";
  if (input.memberStatus === "active") return "NO_ACTIVE_MEMBERS";
  return "NO_MEMBERS_MATCH";
}
