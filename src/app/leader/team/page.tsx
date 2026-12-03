import type { Metadata } from "next";
import { LeaderHubPage } from "@/components/leader-hub-page";
import { LeaderTeamExperience } from "@/components/leader-hub-workspace";
import { getLeaderHubAccess } from "@/lib/leader-hub";
import "../leader.css";
import "../leader-interactions.css";
import "./team.css";

export const metadata: Metadata = { title: "Struktur Tim" };

export default async function LeaderTeamPage({ searchParams }: { searchParams: Promise<{ view?: string | string[] }> }) {
  const access = await getLeaderHubAccess();
  if (access.status !== "authorized") return <LeaderHubPage access={access} activePath="/leader/team" title="Manajemen Tim">{null}</LeaderHubPage>;
  const { view } = await searchParams;
  const initialView = view === "members" ? "members" : "teams";
  return <LeaderHubPage access={access} activePath="/leader/team" title="Struktur Tim" description="Kelola susunan organisasi, anggota, dan pembagian tanggung jawab BABE AGENCY."><LeaderTeamExperience initialView={initialView} /></LeaderHubPage>;
}
