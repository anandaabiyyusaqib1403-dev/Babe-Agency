type AuthFailure = {
  code?: unknown;
  name?: unknown;
} | null;

export type WorkspaceVerificationState =
  | { status: "unconfigured" }
  | { status: "unauthenticated" }
  | { status: "member_not_found" }
  | { status: "member_inactive" }
  | { status: "unavailable"; stage: "authentication" | "membership" }
  | { status: "ready" };

export type LeaderRoleVerification =
  | { status: "unavailable" }
  | { status: "forbidden" }
  | { status: "authorized"; role: "super_admin" | "leader" };

export function isMissingLeaderAccessSchema(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const detail = error as { code?: unknown; message?: unknown };
  if (typeof detail.message !== "string") return false;
  const missingAccessScope = detail.code === "42703" && /\baccess_scope\b/i.test(detail.message);
  if (!/leader_access/i.test(detail.message) && !missingAccessScope) return false;
  return detail.code === "42P01" || detail.code === "42703" || detail.code === "PGRST205";
}

export function isExpiredAuthSession(error: AuthFailure): boolean {
  if (!error) return false;
  if (error.name === "AuthSessionMissingError") return true;
  return error.code === "session_not_found"
    || error.code === "session_expired"
    || error.code === "refresh_token_not_found"
    || error.code === "bad_jwt";
}

export function resolveLeaderRoleVerification(
  role: string | null,
  lookupFailed: boolean,
): LeaderRoleVerification {
  if (lookupFailed) return { status: "unavailable" };
  if (role === "super_admin" || role === "leader") return { status: "authorized", role };
  return { status: "forbidden" };
}

export function resolveWorkspaceVerificationState({
  configured,
  userId,
  authError,
  memberFound,
  memberActive,
  membershipError,
}: {
  configured: boolean;
  userId: string | null;
  authError: AuthFailure;
  memberFound: boolean;
  memberActive: boolean;
  membershipError: boolean;
}): WorkspaceVerificationState {
  if (!configured) return { status: "unconfigured" };
  if (authError) {
    return isExpiredAuthSession(authError)
      ? { status: "unauthenticated" }
      : { status: "unavailable", stage: "authentication" };
  }
  if (!userId) return { status: "unauthenticated" };
  if (membershipError) return { status: "unavailable", stage: "membership" };
  if (!memberFound) return { status: "member_not_found" };
  if (!memberActive) return { status: "member_inactive" };
  return { status: "ready" };
}
