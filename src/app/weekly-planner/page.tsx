import type { Metadata } from "next";
import { WorkspaceShell } from "@/components/workspace-shell";
import { WeeklyPlanner } from "@/components/weekly-planner";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";
import { SetupNotice } from "@/components/setup-notice";
import { dateKey } from "@/lib/creative-workflow";
import { parseWeeklyPlannerEntry } from "@/lib/weekly-planner-navigation";
import "../weekly-planner.css";

export const metadata: Metadata = { title: "Weekly Work Planner" };

export default async function WeeklyPlannerPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await getActiveWorkspaceContext();
  if (!context) return <SetupNotice />;
  const plannerEntry = parseWeeklyPlannerEntry(await searchParams);

  return (
    <WorkspaceShell
      title="Weekly Work Planner"
      section="Workspace / Weekly Work Planner"
      memberName={context.member.full_name}
      memberEmail={context.member.email}
      hidePageHeading
    >
      <WeeklyPlanner
        today={dateKey()}
        initialClientId={plannerEntry.initialClientId}
        initialSection={plannerEntry.initialSection}
      />
    </WorkspaceShell>
  );
}
