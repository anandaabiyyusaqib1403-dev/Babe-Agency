import assert from "node:assert/strict";
import test from "node:test";
import {
  buildTaskManagementHref,
  buildWeeklyPlannerHref,
  parseWeeklyPlannerEntry,
} from "../src/lib/weekly-planner-navigation.ts";

test("task management opens the planner task section with the selected client", () => {
  assert.equal(
    buildWeeklyPlannerHref("client 1"),
    "/weekly-planner?section=tasks&client_id=client+1",
  );
});

test("the planner links back to task management with the selected client", () => {
  assert.equal(buildTaskManagementHref("client-1"), "/tasks?client_id=client-1");
  assert.equal(buildTaskManagementHref(""), "/tasks");
});

test("planner entry only accepts scalar URL parameters", () => {
  assert.deepEqual(
    parseWeeklyPlannerEntry({ section: "tasks", client_id: "client-1" }),
    { initialClientId: "client-1", initialSection: "tasks" },
  );
  assert.deepEqual(
    parseWeeklyPlannerEntry({ section: ["tasks"], client_id: ["client-1"] }),
    { initialClientId: "", initialSection: "overview" },
  );
});
