import type { LeaderWorkspaceContext } from "@/lib/leader-hub";

type LeaderHubDatabase = LeaderWorkspaceContext["supabase"];

export type LeaderTeamInput = {
  name: string;
  description: string;
  status: "active" | "inactive";
};

export async function getLeaderAgencyMemberDirectory(
  database: LeaderHubDatabase,
  input: { search: string; limit: number; offset: number },
) {
  return database.rpc("get_leader_agency_member_directory", {
    p_search: input.search,
    p_limit: input.limit,
    p_offset: input.offset,
  });
}

export async function getLeaderTeamManagementDirectory(
  database: LeaderHubDatabase,
  input: { search: string; status: "active" | "inactive" | null; sort: "name_asc" | "name_desc" | "newest" | "oldest" | "members"; limit: number; offset: number },
) {
  return database.rpc("get_leader_team_management_directory", {
    p_search: input.search,
    p_status: input.status,
    p_sort: input.sort,
    p_limit: input.limit,
    p_offset: input.offset,
  });
}

export async function getLeaderTeamMembers(database: LeaderHubDatabase, teamId: string, limit: number, offset: number) {
  return database.rpc("get_leader_team_members", {
    p_team: teamId,
    p_limit: limit,
    p_offset: offset,
  });
}

export async function createLeaderTeam(database: LeaderHubDatabase, input: Pick<LeaderTeamInput, "name" | "description">) {
  return database.rpc("create_leader_team", {
    p_name: input.name,
    p_description: input.description,
  });
}

export async function createLeaderTeamWithMembers(
  database: LeaderHubDatabase,
  input: { name: string; description: string; leaderId: string | null; initialMemberIds: string[] },
) {
  return database.rpc("create_leader_team_with_members", {
    p_name: input.name,
    p_description: input.description,
    p_team_leader: input.leaderId,
    p_initial_members: input.initialMemberIds,
  });
}

export async function updateLeaderTeam(database: LeaderHubDatabase, teamId: string, input: LeaderTeamInput) {
  return database.rpc("update_leader_team", {
    p_team: teamId,
    p_name: input.name,
    p_description: input.description,
    p_status: input.status,
  });
}

export async function deactivateLeaderTeam(database: LeaderHubDatabase, teamId: string) {
  return database.rpc("deactivate_leader_team", { p_team: teamId });
}

export async function setLeaderTeamMembership(
  database: LeaderHubDatabase,
  input: { teamId: string; memberId: string; position: string; department: string; responsibilities: string; status: string },
) {
  return database.rpc("save_leader_team_membership", {
    p_team: input.teamId,
    p_member: input.memberId,
    p_position: input.position,
    p_department: input.department,
    p_responsibilities: input.responsibilities,
    p_status: input.status,
  });
}

export async function removeLeaderTeamMembership(database: LeaderHubDatabase, teamId: string, membershipId: string) {
  return database.rpc("remove_leader_team_membership", { p_team: teamId, p_membership: membershipId });
}

export async function transferLeaderTeamMembership(database: LeaderHubDatabase, sourceTeamId: string, membershipId: string, targetTeamId: string) {
  return database.rpc("transfer_leader_team_membership", {
    p_source_team: sourceTeamId,
    p_membership: membershipId,
    p_target_team: targetTeamId,
  });
}

export async function setLeaderTeamLeader(database: LeaderHubDatabase, teamId: string, memberId: string, assigned: boolean) {
  return database.rpc("set_leader_team_leader", {
    p_team: teamId,
    p_member: memberId,
    p_assigned: assigned,
  });
}

export type LeaderAnnouncementInput = {
  title: string;
  content: string;
  category: string;
  priority: string;
  target: { scope: "all" } | { scope: "teams"; team_ids: string[] } | { scope: "members"; member_ids: string[] };
  expiresAt: string | null;
  imagePath: string | null;
  destinationUrl: string | null;
  ctaLabel: string | null;
};

export async function createLeaderAnnouncementDraft(database: LeaderHubDatabase, input: LeaderAnnouncementInput) {
  return database.rpc("create_leader_announcement_draft_with_media", {
    p_title: input.title,
    p_content: input.content,
    p_category: input.category,
    p_priority: input.priority,
    p_target: input.target,
    p_expires_at: input.expiresAt,
    p_image_path: input.imagePath,
    p_destination_url: input.destinationUrl,
    p_cta_label: input.ctaLabel,
  });
}

export async function updateLeaderAnnouncementDraft(database: LeaderHubDatabase, announcementId: string, input: LeaderAnnouncementInput) {
  return database.rpc("update_leader_announcement_draft_with_media", {
    p_announcement: announcementId,
    p_title: input.title,
    p_content: input.content,
    p_category: input.category,
    p_priority: input.priority,
    p_target: input.target,
    p_expires_at: input.expiresAt,
    p_image_path: input.imagePath,
    p_destination_url: input.destinationUrl,
    p_cta_label: input.ctaLabel,
  });
}

export async function scheduleLeaderAnnouncement(database: LeaderHubDatabase, announcementId: string, scheduledAt: string) {
  return database.rpc("schedule_leader_announcement", {
    p_announcement: announcementId,
    p_scheduled_at: scheduledAt,
  });
}

export async function publishLeaderAnnouncement(database: LeaderHubDatabase, announcementId: string) {
  return database.rpc("publish_leader_announcement", { p_announcement: announcementId });
}

export async function cancelLeaderAnnouncement(database: LeaderHubDatabase, announcementId: string) {
  return database.rpc("cancel_leader_announcement", { p_announcement: announcementId });
}

export async function archiveLeaderAnnouncement(database: LeaderHubDatabase, announcementId: string) {
  return database.rpc("archive_leader_announcement", { p_announcement: announcementId });
}

export async function deleteLeaderAnnouncementDraft(database: LeaderHubDatabase, announcementId: string) {
  return database.rpc("delete_leader_announcement_draft", { p_announcement: announcementId });
}

export type LeaderEvaluationInput = {
  teamId: string;
  memberId: string;
  periodStart: string;
  periodEnd: string;
  ratings: Record<string, unknown>;
  observations: string;
  strengths: string;
  improvementAreas: string;
  recommendations: string;
  status: "draft" | "finalized";
};

export async function createLeaderEvaluation(database: LeaderHubDatabase, input: LeaderEvaluationInput) {
  return database.rpc("create_leader_evaluation", {
    p_team: input.teamId,
    p_member: input.memberId,
    p_period_start: input.periodStart,
    p_period_end: input.periodEnd,
    p_ratings: input.ratings,
    p_observations: input.observations,
    p_strengths: input.strengths,
    p_improvement_areas: input.improvementAreas,
    p_recommendations: input.recommendations,
    p_status: input.status,
  });
}

export async function updateLeaderEvaluation(database: LeaderHubDatabase, evaluationId: string, input: Omit<LeaderEvaluationInput, "teamId" | "memberId">) {
  return database.rpc("update_leader_evaluation", {
    p_evaluation: evaluationId,
    p_period_start: input.periodStart,
    p_period_end: input.periodEnd,
    p_ratings: input.ratings,
    p_observations: input.observations,
    p_strengths: input.strengths,
    p_improvement_areas: input.improvementAreas,
    p_recommendations: input.recommendations,
    p_status: input.status,
  });
}

export async function getLeaderTaskPerformance(
  database: LeaderHubDatabase,
  input: { periodStart: string; periodEnd: string; memberId: string | null; teamId?: string | null; status?: string | null; search?: string; sort?: string; limit?: number; offset?: number },
) {
  return database.rpc("get_leader_performance_dashboard", {
    p_period_start: input.periodStart,
    p_period_end: input.periodEnd,
    p_member: input.memberId,
    p_team: input.teamId ?? null,
    p_status: input.status ?? null,
    p_search: input.search ?? "",
    p_sort: input.sort ?? "name_asc",
    p_limit: input.limit ?? 25,
    p_offset: input.offset ?? 0,
  });
}

export async function setLeaderHubAccess(
  database: LeaderHubDatabase,
  input: { memberId: string; accessRole: "leader" | "super_admin"; accessScope: "team" | "agency" },
) {
  return database.rpc("set_leader_hub_access", {
    p_member: input.memberId,
    p_access_role: input.accessRole,
    p_access_scope: input.accessScope,
  });
}

export async function getLeaderAnnouncementDelivery(database: LeaderHubDatabase, announcementId: string, limit: number, offset: number) {
  return database.rpc("get_leader_announcement_delivery", {
    p_announcement: announcementId,
    p_limit: limit,
    p_offset: offset,
  });
}
