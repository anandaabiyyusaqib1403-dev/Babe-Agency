export type LeaderOverviewCapabilities = {
  canViewAgencySummary: boolean;
  canListAgencyMemberDirectory: boolean;
  canCreateTeam: boolean;
  canManageTeamStructure: boolean;
  canViewTeamPerformance: boolean;
  canManageAnnouncements: boolean;
  canViewAnnouncements: boolean;
  canViewAnnouncementHistory: boolean;
};

export type TeamCapabilities = {
  teamId: string;
  canView: boolean;
  canManage: boolean;
  canManageMemberships: boolean;
};

// Called at the server boundary, after active membership and Leader Hub access verification.
// Directory and creation guards share canManage; summary GET separately requires agency scope.
// Performance allows a global request for canManage, or an explicitly authorized team below.
// Announcement list/history admit verified Hub users, with record visibility enforced by RLS.
export function resolveLeaderOverviewCapabilities(access: { scope: "agency" | "team"; canManage: boolean }): LeaderOverviewCapabilities {
  return {
    canViewAgencySummary: access.scope === "agency",
    canListAgencyMemberDirectory: access.canManage,
    canCreateTeam: access.canManage,
    canManageTeamStructure: access.canManage,
    canViewTeamPerformance: access.canManage,
    canManageAnnouncements: access.canManage,
    canViewAnnouncements: true,
    canViewAnnouncementHistory: true,
  };
}

type OverviewTeam = { id: string; status: string; capabilities?: TeamCapabilities };
export type LeaderOverviewState = "ACCESS_LOADING" | "ACCESS_ERROR" | "ACCESS_DENIED" | "DATA_LOADING" | "DATA_ERROR" | "NO_TEAMS_CAN_CREATE" | "NO_ASSIGNED_TEAMS" | "TEAM_SCOPE_READY" | "AGENCY_SCOPE_READY";
type OverviewInput = {
  access: "loading" | "error" | "denied" | "authorized";
  capabilities: LeaderOverviewCapabilities;
  teams: { loading: boolean; error: string | null; data: OverviewTeam[] | null; total: number | null };
  summary: { loading: boolean; error: string | null; ready: boolean };
};

export function deriveLeaderOverviewState({ access, capabilities, teams, summary }: OverviewInput): { state: LeaderOverviewState; capabilities: LeaderOverviewCapabilities; error?: string; performanceTeamId?: string } {
  let performanceTeamId: string | undefined;
  const result = (state: LeaderOverviewState, error?: string) => ({ state, capabilities, error, performanceTeamId });
  if (access === "loading") return result("ACCESS_LOADING");
  if (access === "error") return result("ACCESS_ERROR");
  if (access === "denied") return result("ACCESS_DENIED");
  if (teams.loading || (capabilities.canViewAgencySummary && summary.loading)) return result("DATA_LOADING");
  const error = teams.error ?? (capabilities.canViewAgencySummary ? summary.error : null);
  if (error) return result("DATA_ERROR", error);
  if (!teams.data || teams.total === null || !Number.isSafeInteger(teams.total) || teams.total < 0
    || (teams.data.length === 0) !== (teams.total === 0)
    || teams.data.some(team => team.capabilities?.teamId !== team.id || !team.capabilities.canView)) {
    return result("DATA_ERROR", "Daftar tim dan cakupan akses belum dapat diverifikasi. Coba muat kembali.");
  }
  if (capabilities.canViewAgencySummary && !summary.ready) return result("DATA_ERROR", "Ringkasan agency belum dapat diverifikasi.");
  const activeTeams = teams.data.filter(team => team.status === "active");
  if (!capabilities.canViewTeamPerformance) performanceTeamId = activeTeams.find(team => team.capabilities?.canView)?.id;
  capabilities = {
    ...capabilities,
    canViewTeamPerformance: capabilities.canViewTeamPerformance || activeTeams.some(team => team.capabilities?.canView),
    canManageAnnouncements: capabilities.canManageAnnouncements || activeTeams.some(team => team.capabilities?.canManage),
  };
  if (teams.total === 0) return result(capabilities.canCreateTeam ? "NO_TEAMS_CAN_CREATE" : "NO_ASSIGNED_TEAMS");
  return result(capabilities.canViewAgencySummary ? "AGENCY_SCOPE_READY" : "TEAM_SCOPE_READY");
}

export function deriveTeamMembershipState({ loading, error, total }: { loading: boolean; error: string | null; total: number | null }) {
  if (loading) return "LOADING";
  if (error || total === null || !Number.isSafeInteger(total) || total < 0) return "ERROR";
  return total === 0 ? "EMPTY" : "READY";
}
