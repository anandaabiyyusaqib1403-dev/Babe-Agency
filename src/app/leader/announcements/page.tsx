import type { Metadata } from "next";
import { LeaderHubPage } from "@/components/leader-hub-page";
import { LeaderAnnouncementsExperience } from "@/components/leader-hub-workspace";
import { getLeaderHubAccess } from "@/lib/leader-hub";
import "../leader.css";
import "../leader-interactions.css";

export const metadata: Metadata = { title: "Pengumuman" };

export default async function LeaderAnnouncementsPage() {
  const access = await getLeaderHubAccess();
  if (access.status !== "authorized") return <LeaderHubPage access={access} activePath="/leader/announcements" title="Pengumuman">{null}</LeaderHubPage>;
  return <LeaderHubPage access={access} activePath="/leader/announcements" title="Pengumuman" description="Sampaikan informasi, arahan, dan pembaruan penting kepada BABE AGENCY."><LeaderAnnouncementsExperience /></LeaderHubPage>;
}
