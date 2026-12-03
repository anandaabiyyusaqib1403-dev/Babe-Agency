import type { Metadata } from "next";
import { LeaderHubPage } from "@/components/leader-hub-page";
import { LeaderAnnouncementsExperience } from "@/components/leader-hub-workspace";
import { getLeaderHubAccess } from "@/lib/leader-hub";
import "../../leader.css";
import "../../leader-interactions.css";

export const metadata: Metadata = { title: "Riwayat Pengumuman" };

export default async function LeaderAnnouncementHistoryPage() {
  const access = await getLeaderHubAccess();
  if (access.status !== "authorized") return <LeaderHubPage access={access} activePath="/leader/announcements/history" title="Riwayat Pengumuman">{null}</LeaderHubPage>;
  return <LeaderHubPage access={access} activePath="/leader/announcements/history" title="Riwayat Pengumuman" description="Telusuri pengumuman yang terbit, berakhir, dan diarsipkan beserta status pengirimannya."><LeaderAnnouncementsExperience history /></LeaderHubPage>;
}
