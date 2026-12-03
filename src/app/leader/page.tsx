import type { Metadata } from "next";
import { LeaderHubPage } from "@/components/leader-hub-page";
import { LeaderOverviewExperience } from "@/components/leader-hub-workspace";
import { getLeaderHubAccess } from "@/lib/leader-hub";
import "./leader.css";
import "./leader-interactions.css";
import "./leader-overview.css";

export const metadata: Metadata = { title: "Leader Hub" };

export default async function LeaderOverviewPage() {
  const access = await getLeaderHubAccess();
  if (access.status !== "authorized") return <LeaderHubPage access={access} activePath="/leader" title="Leader Hub">{null}</LeaderHubPage>;
  const currentDate = new Intl.DateTimeFormat("id-ID", { dateStyle: "full", timeZone: "Asia/Jakarta" }).format(new Date());
  return <LeaderHubPage access={access} activePath="/leader" title="Leader Hub" description="Pantau operasional, kelola tim, dan koordinasikan seluruh aktivitas BABE AGENCY."><LeaderOverviewExperience currentDate={currentDate} /></LeaderHubPage>;
}
