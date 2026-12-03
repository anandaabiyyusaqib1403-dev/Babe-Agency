import { headers } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { resolveWorkspaceVerificationState } from "@/lib/workspace-access-check";

type WorkspaceContext = {
  supabase: Awaited<ReturnType<typeof createClient>>;
  member: { id: string; full_name: string; email: string | null; is_active: boolean };
  user: NonNullable<Awaited<ReturnType<Awaited<ReturnType<typeof createClient>>["auth"]["getUser"]>>["data"]["user"]>;
};

export type WorkspaceContextVerification =
  | { status: "ready"; context: WorkspaceContext }
  | { status: "unavailable"; stage: "authentication" | "membership"; error: unknown }
  | { status: "unconfigured" }
  | { status: "unauthenticated" }
  | { status: "member_not_found" }
  | { status: "member_inactive" };

function isLocalDevelopment(host: string | null) {
  if (process.env.NODE_ENV !== "development" || !host) return false;
  const hostname = host.startsWith("[") ? host.slice(1, host.indexOf("]")) : host.split(":")[0];
  return ["localhost", "127.0.0.1", "::1"].includes(hostname);
}

function logPerformance(operation: string, startedAt: number, enabled: boolean) {
  if (!enabled) return;
  console.info(`[perf] ${JSON.stringify({
    route: "workspace-access",
    operation,
    durationMs: Number((performance.now() - startedAt).toFixed(1)),
  })}`);
}

async function measure<T>(operation: string, enabled: boolean, run: () => T | PromiseLike<T>): Promise<T> {
  const startedAt = performance.now();
  try {
    return await run();
  } finally {
    logPerformance(operation, startedAt, enabled);
  }
}

const getActiveWorkspaceContextForRequest = cache(async (unauthenticated: "redirect" | "return") => {
  const totalStartedAt = performance.now();
  const perfEnabled = isLocalDevelopment((await headers()).get("host"));

  // Temporary local diagnostics: remove the timing helpers and call sites after collecting samples.
  try {
    if (!isSupabaseConfigured()) return null;

    const supabase = await createClient();
    const { data: { user } } = await measure("auth.getUser", perfEnabled, () => supabase.auth.getUser());
    if (!user) {
      if (unauthenticated === "redirect") redirect("/login");
      return null;
    }

    const { data: member, error } = await measure("membership.lookup", perfEnabled, () => supabase
      .from("agency_members")
      .select("id, full_name, email, is_active")
      .eq("id", user.id)
      .maybeSingle());

    if (error || !member?.is_active) {
      if (unauthenticated === "redirect") redirect("/workspace");
      return null;
    }
    return { supabase, member, user };
  } finally {
    logPerformance("context.total", totalStartedAt, perfEnabled);
  }
});

const verifyWorkspaceContextForRequest = cache(async (): Promise<WorkspaceContextVerification> => {
  if (!isSupabaseConfigured()) return { status: "unconfigured" };

  let stage: "authentication" | "membership" = "authentication";
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError) {
      const state = resolveWorkspaceVerificationState({
        configured: true,
        userId: user?.id ?? null,
        authError,
        memberFound: false,
        memberActive: false,
        membershipError: false,
      });
      if (state.status === "unauthenticated") return state;
      return { status: "unavailable", stage, error: authError };
    }

    if (!user) return { status: "unauthenticated" };

    stage = "membership";
    const { data: member, error: membershipError } = await supabase
      .from("agency_members")
      .select("id, full_name, email, is_active")
      .eq("id", user.id)
      .abortSignal(AbortSignal.timeout(10_000))
      .maybeSingle();

    const state = resolveWorkspaceVerificationState({
      configured: true,
      userId: user.id,
      authError: null,
      memberFound: Boolean(member),
      memberActive: member?.is_active === true,
      membershipError: Boolean(membershipError),
    });
    if (state.status === "unavailable") {
      return { status: "unavailable", stage, error: membershipError };
    }
    if (state.status === "member_not_found" || state.status === "member_inactive") return state;
    if (state.status === "ready" && member) return { status: "ready", context: { supabase, member, user } };
    return { status: "member_not_found" };
  } catch (error) {
    unstable_rethrow(error);
    return { status: "unavailable", stage, error };
  }
});

export function verifyWorkspaceContext() {
  return verifyWorkspaceContextForRequest();
}

export function getActiveWorkspaceContext(options: { unauthenticated?: "redirect" | "return" } = {}) {
  return getActiveWorkspaceContextForRequest(options.unauthenticated ?? "redirect");
}
