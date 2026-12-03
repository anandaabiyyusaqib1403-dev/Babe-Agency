import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { SetupNotice } from "@/components/setup-notice";

function isLocalDevelopment(host: string | null) {
  if (process.env.NODE_ENV !== "development" || !host) return false;
  const hostname = host.startsWith("[") ? host.slice(1, host.indexOf("]")) : host.split(":")[0];
  return ["localhost", "127.0.0.1", "::1"].includes(hostname);
}

function logPerformance(operation: string, startedAt: number, enabled: boolean) {
  if (!enabled) return;
  console.info(`[perf] ${JSON.stringify({
    route: "/workspace",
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

export default async function WorkspacePage() {
  // Temporary local diagnostics: remove the timing helpers and call sites after collecting samples.
  const totalStartedAt = performance.now();
  const perfEnabled = isLocalDevelopment((await headers()).get("host"));
  try {
    if (!isSupabaseConfigured()) return <SetupNotice />;
    const supabase = await createClient();
    const { data: { user } } = await measure("auth.getUser", perfEnabled, () => supabase.auth.getUser());
    if (!user) redirect("/login");
    const { data: member, error } = await measure("membership.lookup", perfEnabled, () => supabase.from("agency_members").select("full_name,is_active").eq("id", user.id).maybeSingle());
    if (error || !member?.is_active) return <main className="access-page"><div className="access-mark">b.</div><div className="login-eyebrow">WORKSPACE ACCESS</div><h1>{error ? "Workspace check unavailable" : "Access not enabled"}<span>.</span></h1><p>{error ? "We could not verify your membership against the current database schema. Ask the project owner to reconcile pending Supabase migrations." : "Your account is signed in, but it has no active BABE AGENCY membership. No workspace administrator is provisioned yet; the project owner must set up the first active member."}</p><form action="/auth/signout" method="post"><button className="button button-secondary">Sign out</button></form></main>;
    redirect("/dashboard");
  } finally {
    logPerformance("route.total", totalStartedAt, perfEnabled);
  }
}
