import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { authorizeLeaderHubRequest, leaderHubRpcError } from "@/lib/leader-hub-api";

export async function GET(request: NextRequest) {
  const result = await authorizeLeaderHubRequest();
  if ("response" in result) return result.response;
  if (result.access.scope !== "agency") {
    return NextResponse.json({ error: "agency_scope_required" }, { status: 403 });
  }
  const value = request.nextUrl.searchParams.get("recentLimit");
  const recentLimit = value === null ? 10 : /^[1-9]\d*$/.test(value) ? Number(value) : NaN;
  if (!Number.isInteger(recentLimit) || recentLimit < 1 || recentLimit > 50) {
    return NextResponse.json({ error: "invalid_query" }, { status: 400 });
  }
  const database = result.access.context.supabase;
  const [overview, announcements, audits, teams] = await Promise.all([
    database.rpc("get_leader_hub_overview", {
    p_recent_limit: recentLimit,
    }),
    database.from("announcements")
      .select("id,title,content,category,priority,publication_status,target,published_at,scheduled_at,created_at,author_id")
      .eq("publication_status", "published")
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(3),
    database.from("leader_audit_logs")
      .select("id,actor_id,action,resource_type,resource_id,team_id,created_at")
      .order("created_at", { ascending: false })
      .limit(recentLimit),
    database.from("leader_teams")
      .select("id,name,status")
      .eq("status", "active")
      .order("name", { ascending: true })
      .limit(6),
  ]);
  const teamIds = (teams.data ?? []).map(team => team.id);
  const teamCounts = teamIds.length
    ? await database.rpc("get_leader_team_membership_counts", { p_team_ids: teamIds })
    : { data: [], error: null };
  const activityActorIds = [...new Set((audits.data ?? []).flatMap(row => row.actor_id ? [row.actor_id] : []))];
  const announcementAuthorIds = [...new Set((announcements.data ?? []).flatMap(row => row.author_id ? [row.author_id] : []))];
  const actorIds = [...new Set([...activityActorIds, ...announcementAuthorIds])];
  const actors = actorIds.length
    ? await database.from("agency_members").select("id,full_name").in("id", actorIds)
    : { data: [], error: null };
  const names = new Map((actors.data ?? []).map(actor => [actor.id, actor.full_name]));
  const failed = (operation: string, error: unknown) => {
    const referenceId = randomUUID();
    const detail = typeof error === "object" && error !== null ? error as Record<string, unknown> : {};
    const status = typeof detail.status === "number" ? detail.status : undefined;
    const code = typeof detail.code === "string" ? detail.code : undefined;
    const message = typeof detail.message === "string" ? detail.message : "";
    console.error(`[leader-hub] overview section failed ${JSON.stringify({ referenceId, operation, code, status })}`);
    const missingSource = code === "42883" || code === "42P01" || code === "42703" || code === "PGRST202";
    const denied = status === 403 || code === "42501" || message.includes("access_required");
    const safeMessage = denied
      ? "Akses data bagian ini ditolak oleh kebijakan database."
      : missingSource
        ? "Sumber data bagian ini belum tersedia di project Supabase yang aktif."
        : "Data belum dapat dimuat. Silakan coba lagi.";
    return { status: "error" as const, message: safeMessage, referenceId };
  };
  const metrics = overview.error
    ? failed("overview_metrics", overview.error)
    : { status: "ready" as const, data: overview.data as Record<string, number> };
  const activity = audits.error || (activityActorIds.length > 0 && actors.error)
    ? failed("overview_activity", audits.error ?? actors.error)
    : { status: "ready" as const, data: (audits.data ?? []).map(row => ({ ...row, actorName: row.actor_id ? names.get(row.actor_id) ?? "Anggota BABE AGENCY" : "Sistem" })) };
  const announcementSection = announcements.error || (announcementAuthorIds.length > 0 && actors.error)
    ? failed("overview_announcements", announcements.error ?? actors.error)
    : { status: "ready" as const, data: (announcements.data ?? []).map(row => ({ ...row, authorName: row.author_id ? names.get(row.author_id) ?? "BABE AGENCY" : "BABE AGENCY" })) };
  const teamDistribution = teams.error || teamCounts.error
    ? failed("overview_team_distribution", teams.error ?? teamCounts.error)
    : { status: "ready" as const, data: (teams.data ?? []).map(team => ({ ...team, memberCount: Number((teamCounts.data ?? []).find(count => count.team_id === team.id)?.membership_count ?? 0) })) };
  return NextResponse.json({ data: { metrics, activity, announcements: announcementSection, teamDistribution } });
}
