export type WeeklyTask = {
  id: string;
  title: string;
  clientName?: string;
  clientId?: string;
  assigneeName?: string;
  collaborators?: string[];
  dueDate?: string;
  weekLabel?: string;
  weekOrder?: number;
  status: "todo" | "in_progress" | "review" | "revision" | "completed" | "cancelled";
  priority?: "low" | "medium" | "high";
};

type PlannerTaskSource = {
  id: string;
  title: string;
  client: string;
  clientId?: string | null;
  pic: string;
  collaborators?: readonly string[];
  deadline: string;
  week: number;
  priority?: "Low" | "Medium" | "High";
  status: "todo" | "in_progress" | "review" | "revision" | "done" | "cancelled";
};

function normalizePriority(priority?: PlannerTaskSource["priority"]): WeeklyTask["priority"] {
  switch (priority) {
    case "Low": return "low";
    case "Medium": return "medium";
    case "High": return "high";
    default: return undefined;
  }
}

export type TeamWorkloadMember = {
  name: string;
  main: number;
  collaboration: number;
  completed: number;
  overdue: number;
  total: number;
  taskIds: string[];
  percentage: number;
};

export type TeamWorkloadData = {
  total: number;
  primary: number;
  collaboration: number;
  completed: number;
  overdue: number;
  members: TeamWorkloadMember[];
};

export function buildWeeklyPlannerTasks(
  tasks: readonly PlannerTaskSource[],
): WeeklyTask[] {
  return tasks.map((task) => ({
      id: task.id,
      title: task.title,
      clientName: task.client,
      assigneeName: task.pic,
      dueDate: task.deadline,
      weekLabel: `Week ${task.week}`,
      weekOrder: task.week,
      status: task.status === "done" ? "completed" : task.status,
      ...(task.clientId ? { clientId: task.clientId } : {}),
      ...(task.collaborators ? { collaborators: [...task.collaborators] } : {}),
      ...(normalizePriority(task.priority) ? { priority: normalizePriority(task.priority) } : {}),
  }));
}

export function buildWeeklyWorkOverviewTasks(
  tasks: readonly PlannerTaskSource[],
): WeeklyTask[] {
  return buildWeeklyPlannerTasks(tasks).filter((task) => task.status !== "cancelled");
}

function validDateKey(value?: string) {
  const key = value?.slice(0, 10);
  if (!key || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;

  const [year, month, day] = key.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return key;
}

export function buildTeamWorkloadData(
  tasks: readonly WeeklyTask[],
  today: string,
): TeamWorkloadData {
  const todayKey = validDateKey(today);
  const activeTasks = tasks.filter((task) => task.status !== "cancelled");
  const members = new Map<string, {
    main: number;
    collaboration: number;
    completed: number;
    overdue: number;
    taskIds: Set<string>;
  }>();

  const getMember = (name: string) => {
    const member = members.get(name) ?? {
      main: 0,
      collaboration: 0,
      completed: 0,
      overdue: 0,
      taskIds: new Set<string>(),
    };
    members.set(name, member);
    return member;
  };

  for (const task of activeTasks) {
    const mainName = task.assigneeName?.trim() || "";
    const dueKey = validDateKey(task.dueDate);

    if (mainName) {
      const main = getMember(mainName);
      main.main += 1;
      main.taskIds.add(task.id);
      if (task.status === "completed") main.completed += 1;
      if (todayKey && dueKey && dueKey < todayKey && task.status !== "completed") {
        main.overdue += 1;
      }
    }

    const collaborators = new Set(
      (task.collaborators ?? [])
        .map((name) => name.trim())
        .filter((name) => name && name !== mainName),
    );
    for (const name of collaborators) {
      const member = getMember(name);
      member.collaboration += 1;
      member.taskIds.add(task.id);
    }
  }

  const memberData = Array.from(members.entries())
    .map(([name, data]) => ({
      name,
      main: data.main,
      collaboration: data.collaboration,
      completed: data.completed,
      overdue: data.overdue,
      total: data.main,
      taskIds: Array.from(data.taskIds),
      percentage: data.main ? Math.round((data.completed / data.main) * 100) : 0,
    }))
    .sort((left, right) => right.main - left.main || left.name.localeCompare(right.name));

  return {
    total: activeTasks.length,
    primary: memberData.reduce((sum, member) => sum + member.main, 0),
    collaboration: memberData.reduce((sum, member) => sum + member.collaboration, 0),
    completed: activeTasks.filter((task) => task.status === "completed").length,
    overdue: activeTasks.filter((task) => {
      const dueKey = validDateKey(task.dueDate);
      return todayKey !== null && dueKey !== null && dueKey < todayKey && task.status !== "completed";
    }).length,
    members: memberData,
  };
}
