import type { Metadata } from "next";
import { LeaderHubPage } from "@/components/leader-hub-page";
import { LeaderPerformanceExperience } from "@/components/leader-hub-workspace";
import "./performance.css";
import { getLeaderHubAccess } from "@/lib/leader-hub";
import "../leader.css";
import "../leader-interactions.css";

export const metadata: Metadata = { title: "Performa Tim" };

export default async function LeaderPerformancePage({ searchParams }: { searchParams: Promise<{ teamId?: string | string[] }> }) {
  const access = await getLeaderHubAccess();
  if (access.status !== "authorized") return <LeaderHubPage access={access} activePath="/leader/performance" title="Performa Tim">{null}</LeaderHubPage>;
  const { teamId } = await searchParams;
  const initialTeamId = typeof teamId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(teamId) ? teamId : "all";
  return <LeaderHubPage access={access} activePath="/leader/performance" title="Performa Tim" description="Pantau penyelesaian pekerjaan, aktivitas anggota, dan perkembangan kinerja tim BABE AGENCY."><LeaderPerformanceExperience key={initialTeamId} initialTeamId={initialTeamId} /></LeaderHubPage>;
}
