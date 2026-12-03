import assert from "node:assert/strict";
import test from "node:test";

import {
  buildTeamWorkloadData,
  buildWeeklyPlannerTasks,
  buildWeeklyWorkOverviewTasks,
} from "../src/lib/weekly-work-overview.ts";

test("maps planner tasks for the overview and excludes cancelled work", () => {
  const result = buildWeeklyWorkOverviewTasks([
    {
      id: "task-1",
      title: "Create campaign",
      client: "Client A",
      pic: "Ari",
      deadline: "2026-11-18",
      week: 3,
      status: "done",
    },
    {
      id: "task-2",
      title: "Review draft",
      client: "Client B",
      pic: "Nia",
      deadline: "2026-11-20",
      week: 3,
      status: "review",
    },
    {
      id: "task-3",
      title: "Cancelled task",
      client: "Client A",
      pic: "Ari",
      deadline: "2026-11-19",
      week: 3,
      status: "cancelled",
    },
  ]);

  assert.deepEqual(result, [
    {
      id: "task-1",
      title: "Create campaign",
      clientName: "Client A",
      assigneeName: "Ari",
      dueDate: "2026-11-18",
      weekLabel: "Week 3",
      weekOrder: 3,
      status: "completed",
    },
    {
      id: "task-2",
      title: "Review draft",
      clientName: "Client B",
      assigneeName: "Nia",
      dueDate: "2026-11-20",
      weekLabel: "Week 3",
      weekOrder: 3,
      status: "review",
    },
  ]);
});

test("returns no overview entries when the selected scope has no active tasks", () => {
  assert.deepEqual(
    buildWeeklyWorkOverviewTasks([
      {
        id: "task-1",
        title: "Cancelled task",
        client: "Client A",
        pic: "Ari",
        deadline: "2026-11-19",
        week: 3,
        status: "cancelled",
      },
    ]),
    [],
  );
});

test("keeps cancelled tasks in the planner list and maps task details", () => {
  assert.deepEqual(
    buildWeeklyPlannerTasks([
      {
        id: "task-1",
        title: "Design review",
        client: "Client A",
        clientId: "client-a",
        pic: "Ari",
        collaborators: ["Nia"],
        deadline: "2026-11-18",
        week: 3,
        priority: "High",
        status: "done",
      },
      {
        id: "task-2",
        title: "Cancelled task",
        client: "Client A",
        pic: "Ari",
        deadline: "2026-11-19",
        week: 3,
        status: "cancelled",
      },
    ]),
    [
      {
        id: "task-1",
        title: "Design review",
        clientName: "Client A",
        clientId: "client-a",
        assigneeName: "Ari",
        collaborators: ["Nia"],
        dueDate: "2026-11-18",
        weekLabel: "Week 3",
        weekOrder: 3,
        status: "completed",
        priority: "high",
      },
      {
        id: "task-2",
        title: "Cancelled task",
        clientName: "Client A",
        assigneeName: "Ari",
        dueDate: "2026-11-19",
        weekLabel: "Week 3",
        weekOrder: 3,
        status: "cancelled",
      },
    ],
  );
});

test("counts primary assignments, unique collaboration links, completion and overdue", () => {
  const data = buildTeamWorkloadData(
    [
      {
        id: "task-1",
        title: "Finished work",
        clientName: "Client A",
        assigneeName: "Ari",
        collaborators: ["Nia"],
        dueDate: "2026-11-25",
        status: "completed",
      },
      {
        id: "task-2",
        title: "Late work",
        clientName: "Client B",
        assigneeName: "Ari",
        collaborators: ["Nia", "Nia", "Ari"],
        dueDate: "2026-11-24",
        status: "revision",
      },
      {
        id: "task-3",
        title: "Cancelled work",
        assigneeName: "Nia",
        dueDate: "2026-11-20",
        status: "cancelled",
      },
    ],
    "2026-11-25",
  );

  assert.deepEqual(
    {
      total: data.total,
      primary: data.primary,
      collaboration: data.collaboration,
      completed: data.completed,
      overdue: data.overdue,
    },
    { total: 2, primary: 2, collaboration: 2, completed: 1, overdue: 1 },
  );
  assert.deepEqual(
    data.members.map(({ name, main, collaboration, completed, overdue, percentage, taskIds }) => ({
      name,
      main,
      collaboration,
      completed,
      overdue,
      percentage,
      taskIds,
    })),
    [
      { name: "Ari", main: 2, collaboration: 0, completed: 1, overdue: 1, percentage: 50, taskIds: ["task-1", "task-2"] },
      { name: "Nia", main: 0, collaboration: 2, completed: 0, overdue: 0, percentage: 0, taskIds: ["task-1", "task-2"] },
    ],
  );
});
