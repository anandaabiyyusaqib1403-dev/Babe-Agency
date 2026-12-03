import { NextResponse } from "next/server";
import { getLeaderHubAccess, reportLeaderHubQueryError } from "@/lib/leader-hub";

export async function authorizeLeaderHubRequest() {
  const access = await getLeaderHubAccess();
  if (access.status === "authorized") return { access } as const;
  if (access.status === "unauthenticated") {
    return { response: NextResponse.json({ error: "authentication_required" }, { status: 401 }) } as const;
  }
  if (access.status === "forbidden") {
    return { response: NextResponse.json({ error: "leader_access_required" }, { status: 403 }) } as const;
  }
  return { response: NextResponse.json({ error: "leader_hub_unavailable" }, { status: 503 }) } as const;
}

const knownErrors: Record<string, { status: number; code: string }> = {
  authentication_required: { status: 401, code: "authentication_required" },
  active_agency_member_required: { status: 403, code: "active_agency_member_required" },
  leader_hub_access_required: { status: 403, code: "leader_access_required" },
  leader_access_required: { status: 403, code: "leader_access_required" },
  agency_scope_required: { status: 403, code: "agency_scope_required" },
  leader_team_access_required: { status: 403, code: "leader_team_access_required" },
  invalid_performance_query: { status: 400, code: "invalid_query" },
  invalid_task_status: { status: 400, code: "invalid_query" },
  agency_leader_access_required: { status: 403, code: "agency_leader_access_required" },
  leader_team_name_conflict: { status: 409, code: "leader_team_name_conflict" },
  duplicate_leader_team_name: { status: 409, code: "leader_team_name_conflict" },
  invalid_team_directory_query: { status: 400, code: "invalid_query" },
  invalid_member_directory_query: { status: 400, code: "invalid_query" },
  member_filters_unavailable: { status: 503, code: "member_filters_unavailable" },
  announcement_author_required: { status: 403, code: "announcement_author_required" },
  announcement_team_access_required: { status: 403, code: "announcement_team_access_required" },
  announcement_member_scope_required: { status: 403, code: "announcement_member_scope_required" },
  announcement_target_access_required: { status: 403, code: "announcement_target_access_required" },
  announcement_not_found: { status: 404, code: "announcement_not_found" },
  announcement_not_editable: { status: 409, code: "announcement_not_editable" },
  announcement_not_deletable: { status: 409, code: "announcement_not_deletable" },
  announcement_not_schedulable: { status: 409, code: "announcement_not_schedulable" },
  announcement_not_cancellable: { status: 409, code: "announcement_not_cancellable" },
  announcement_not_archivable: { status: 409, code: "announcement_not_archivable" },
  announcement_not_publishable: { status: 409, code: "announcement_not_publishable" },
  announcement_no_active_recipients: { status: 409, code: "announcement_no_active_recipients" },
  announcement_not_due: { status: 409, code: "announcement_not_due" },
  announcement_already_expired: { status: 409, code: "announcement_already_expired" },
  announcement_has_delivery_history: { status: 409, code: "announcement_has_delivery_history" },
  announcement_read_access_required: { status: 403, code: "announcement_read_access_required" },
  invalid_delivery_query: { status: 400, code: "invalid_query" },
  invalid_announcement: { status: 400, code: "invalid_announcement" },
  invalid_announcement_target: { status: 400, code: "invalid_announcement_target" },
  invalid_schedule_time: { status: 400, code: "invalid_schedule_time" },
  invalid_leader_evaluation: { status: 400, code: "invalid_leader_evaluation" },
  evaluation_member_team_required: { status: 400, code: "evaluation_member_team_required" },
  evaluation_not_found: { status: 404, code: "evaluation_not_found" },
  finalized_evaluation_requires_agency_admin: { status: 403, code: "finalized_evaluation_requires_agency_admin" },
  invalid_overview_limit: { status: 400, code: "invalid_query" },
  invalid_performance_period: { status: 400, code: "invalid_performance_period" },
  leader_performance_dashboard_prerequisites_missing: { status: 503, code: "performance_service_unavailable" },
  performance_service_unavailable: { status: 503, code: "performance_service_unavailable" },
  super_admin_required: { status: 403, code: "super_admin_required" },
  invalid_leader_hub_access: { status: 400, code: "invalid_leader_hub_access" },
  last_super_admin_required: { status: 409, code: "last_super_admin_required" },
  leader_team_not_found: { status: 404, code: "leader_team_not_found" },
  active_team_membership_not_found: { status: 404, code: "active_team_membership_not_found" },
  active_leader_required: { status: 400, code: "active_leader_required" },
  active_leader_team_required: { status: 400, code: "active_leader_team_required" },
  invalid_team: { status: 400, code: "invalid_team" },
  invalid_team_membership: { status: 400, code: "invalid_team_membership" },
  invalid_team_leader: { status: 400, code: "invalid_team_leader" },
  same_target_team: { status: 409, code: "same_target_team" },
};

export function leaderHubRpcError(operation: string, error: unknown) {
  const detail = typeof error === "object" && error !== null ? error as Record<string, unknown> : {};
  const message = typeof detail.message === "string" ? detail.message : "";
  const known = knownErrors[message];
  const isTeamNameConflict = detail.code === "23505" && detail.constraint === "leader_teams_normalized_name_key";
  const code = known?.code ?? (isTeamNameConflict ? "leader_team_name_conflict" : detail.code === "23505" ? "conflict" : "leader_hub_operation_failed");
  const referenceId = reportLeaderHubQueryError(operation, {
    name: detail.name,
    code: detail.code,
    status: known?.status,
  }, {
    databaseMessage: message,
  });
  return NextResponse.json({
    error: code,
    ...(code === "leader_hub_operation_failed" ? { referenceId } : {}),
  }, { status: known?.status ?? (detail.code === "23505" ? 409 : 500) });
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string"
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
