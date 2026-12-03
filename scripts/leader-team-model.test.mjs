import assert from "node:assert/strict";
import test from "node:test";
import { deriveTeamDirectoryEmptyState } from "../src/lib/leader-team-model.ts";

const base = { search: "", assignment: "all", memberFiltersAvailable: false, memberStatus: "active", scope: "agency", totalAssignedTeams: null };

test("member directory empty states distinguish search, eligibility, and active-member results", () => {
  assert.equal(deriveTeamDirectoryEmptyState({ ...base, search: "  Sari " }), "NO_SEARCH_RESULTS");
  assert.equal(deriveTeamDirectoryEmptyState({ ...base, assignment: "unassigned", memberFiltersAvailable: true }), "NO_ELIGIBLE_MEMBERS");
  assert.equal(deriveTeamDirectoryEmptyState(base), "NO_ACTIVE_MEMBERS");
});

test("team-scoped directory explains when the leader has no assigned team", () => {
  assert.equal(deriveTeamDirectoryEmptyState({ ...base, scope: "team", totalAssignedTeams: 0 }), "NO_ASSIGNED_TEAMS");
  assert.equal(deriveTeamDirectoryEmptyState({ ...base, scope: "team", totalAssignedTeams: 2 }), "NO_ACTIVE_MEMBERS");
});

test("a successful empty result under another supported filter stays distinct", () => {
  assert.equal(deriveTeamDirectoryEmptyState({ ...base, memberStatus: "inactive" }), "NO_MEMBERS_MATCH");
});
