import { randomUUID } from "node:crypto";
import { verifyWorkspaceContext } from "@/lib/workspace-access";
import { isMissingLeaderAccessSchema, resolveLeaderRoleVerification } from "@/lib/workspace-access-check";

export type LeaderWorkspaceContext = Extract<
  Awaited<ReturnType<typeof verifyWorkspaceContext>>,
  { status: "ready" }
>["context"];

export type LeaderHubCapabilities = { role: "super_admin" | "leader"; scope: "agency" | "team"; canManage: boolean };

export type LeaderHubAccess =
  | {
      status: "unavailable";
      reason: "configuration" | "authentication" | "membership" | "access" | "schema";
      context: LeaderWorkspaceContext | null;
      referenceId?: string;
    }
  | { status: "unauthenticated"; context: null }
  | { status: "member_not_found"; context: null }
  | { status: "member_inactive"; context: null }
  | { status: "forbidden"; context: LeaderWorkspaceContext }
  | ({ status: "authorized"; context: LeaderWorkspaceContext } & LeaderHubCapabilities);

function logAccessFailure(
  stage: string,
  error: unknown,
  referenceId: string,
  context: { route?: string; operationStage?: string; authorization?: string; httpStatus?: number; databaseMessage?: string } = {},
) {
  const detail = typeof error === "object" && error !== null
    ? error as Record<string, unknown>
    : null;
  const diagnostic = {
    referenceId,
    stage,
    route: context.route,
    operationStage: context.operationStage,
    authorization: context.authorization,
    httpStatus: context.httpStatus,
    name: typeof detail?.name === "string" ? detail.name : undefined,
    code: typeof detail?.code === "string" ? detail.code : undefined,
    status: typeof detail?.status === "number" ? detail.status : undefined,
    databaseMessage: context.databaseMessage
      ?.replace(/[\u0000-\u001f\u007f]/g, " ")
      .slice(0, 240),
  };
  console.error(`[leader-hub] request failed ${JSON.stringify(diagnostic)}`);
}

export async function getLeaderHubAccess(): Promise<LeaderHubAccess> {
  const workspace = await verifyWorkspaceContext();
  if (workspace.status === "unconfigured") {
    return { status: "unavailable", reason: "configuration", context: null };
  }
  if (workspace.status === "unauthenticated") return { status: "unauthenticated", context: null };
  if (workspace.status === "member_not_found" || workspace.status === "member_inactive") {
    return { status: workspace.status, context: null };
  }
  if (workspace.status === "unavailable") {
    const referenceId = randomUUID();
    logAccessFailure(workspace.stage, workspace.error, referenceId);
    return { status: "unavailable", reason: workspace.stage, context: null, referenceId };
  }

  const { context } = workspace;

  try {
    // Select the self row so legacy databases without access_scope remain queryable.
    // RLS limits this result to the authenticated member's own assignment.
    const { data: accessData, error } = await context.supabase
      .from("leader_access")
      .select("*")
      .eq("member_id", context.user.id)
      .abortSignal(AbortSignal.timeout(10_000))
      .maybeSingle();

    const verification = resolveLeaderRoleVerification(accessData?.access_role ?? null, Boolean(error));
    if (verification.status === "unavailable") {
      const referenceId = randomUUID();
      logAccessFailure("leader_access_lookup", error, referenceId);
      return {
        status: "unavailable",
        reason: isMissingLeaderAccessSchema(error) ? "schema" : "access",
        context,
        referenceId,
      };
    }

    const accessScope = accessData?.access_scope === "agency" ? "agency" : "team";

    return verification.status === "authorized"
      ? {
        status: "authorized",
        context,
        role: verification.role,
        scope: accessScope,
        canManage: verification.role === "super_admin" || accessScope === "agency",
      }
      : { status: "forbidden", context };
  } catch (error) {
    const referenceId = randomUUID();
    logAccessFailure("leader_access_lookup", error, referenceId);
    return { status: "unavailable", reason: "access", context, referenceId };
  }
}

export function reportLeaderHubQueryError(
  operation: string,
  error: unknown,
  context: { route?: string; stage?: string; operationStage?: string; authorization?: string; httpStatus?: number; databaseMessage?: string } = {},
) {
  const referenceId = randomUUID();
  logAccessFailure(operation, error, referenceId, {
    route: context.route,
    operationStage: context.operationStage ?? context.stage ?? "database",
    authorization: context.authorization,
    httpStatus: context.httpStatus,
    databaseMessage: context.databaseMessage,
  });
  return referenceId;
}
