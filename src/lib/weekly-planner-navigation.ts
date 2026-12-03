export type WeeklyPlannerSection = "overview" | "tasks";

type PlannerSearchParams = Readonly<Record<string, string | string[] | undefined>>;

export function buildWeeklyPlannerHref(clientId = ""): string {
  const params = new URLSearchParams({ section: "tasks" });
  if (clientId) params.set("client_id", clientId);
  return `/weekly-planner?${params.toString()}`;
}

export function buildTaskManagementHref(clientId = ""): string {
  const params = new URLSearchParams();
  if (clientId) params.set("client_id", clientId);
  const query = params.toString();
  return query ? `/tasks?${query}` : "/tasks";
}

export function parseWeeklyPlannerEntry(params: PlannerSearchParams): {
  initialClientId: string;
  initialSection: WeeklyPlannerSection;
} {
  return {
    initialClientId: typeof params.client_id === "string" ? params.client_id : "",
    initialSection: params.section === "tasks" ? "tasks" : "overview",
  };
}
