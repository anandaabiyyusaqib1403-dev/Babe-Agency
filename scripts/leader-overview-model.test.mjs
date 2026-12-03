import assert from "node:assert/strict";
import test from "node:test";
import { resolveLeaderOverviewCapabilities, deriveLeaderOverviewState, deriveTeamMembershipState } from "../src/lib/leader-overview-model.ts";

const access = (scope, canManage) => resolveLeaderOverviewCapabilities({ scope, canManage });
const ready = (capabilities, total = 0, teams = []) => ({ access: "authorized", capabilities, teams: { loading: false, error: null, data: teams, total }, summary: { loading: false, error: null, ready: true } });
const team = { id: "team-a", status: "active", capabilities: { teamId: "team-a", canView: true, canManage: true, canManageMemberships: true } };

test("server capability mapping keeps super admin team summary separate from creation and directory", () => {
  const caps = access("team", true);
  assert.equal(caps.canViewAgencySummary, false);
  assert.equal(caps.canCreateTeam, true);
  assert.equal(caps.canListAgencyMemberDirectory, true);
  assert.equal(deriveLeaderOverviewState(ready(caps)).state, "NO_TEAMS_CAN_CREATE");
});
test("agency leader can create with no teams and sees actual summary when teams exist", () => {
  const caps = access("agency", true);
  assert.equal(deriveLeaderOverviewState(ready(caps)).state, "NO_TEAMS_CAN_CREATE");
  assert.equal(deriveLeaderOverviewState(ready(caps, 1, [team])).state, "AGENCY_SCOPE_READY");
});
test("team leader requires assigned data and never receives directory or create capabilities", () => {
  const caps = access("team", false);
  assert.equal(caps.canListAgencyMemberDirectory, false);
  assert.equal(caps.canCreateTeam, false);
  assert.equal(deriveLeaderOverviewState(ready(caps)).state, "NO_ASSIGNED_TEAMS");
  const result = deriveLeaderOverviewState(ready(caps, 1, [team]));
  assert.equal(result.state, "TEAM_SCOPE_READY");
  assert.equal(result.capabilities.canViewTeamPerformance, true);
  assert.equal(result.performanceTeamId, "team-a");
  assert.equal(result.capabilities.canManageAnnouncements, true);
});
test("access loading, error, and denied precede data states", () => {
  for (const [status, expected] of [["loading", "ACCESS_LOADING"], ["error", "ACCESS_ERROR"], ["denied", "ACCESS_DENIED"]]) {
    assert.equal(deriveLeaderOverviewState({ ...ready(access("team", true)), access: status }).state, expected);
  }
});
test("loading wins over empty and stale errors; API errors never become successful empty arrays", () => {
  const input = ready(access("agency", true));
  assert.equal(deriveLeaderOverviewState({ ...input, teams: { ...input.teams, loading: true, error: "old" } }).state, "DATA_LOADING");
  assert.equal(deriveLeaderOverviewState({ ...input, summary: { ...input.summary, loading: true } }).state, "DATA_LOADING");
  assert.equal(deriveLeaderOverviewState({ ...input, teams: { ...input.teams, error: "503" } }).state, "DATA_ERROR");
  assert.equal(deriveLeaderOverviewState({ ...input, summary: { ...input.summary, error: "503" } }).state, "DATA_ERROR");
});
test("a genuine empty result requires an empty array and total zero", () => {
  const input = ready(access("team", true));
  assert.equal(deriveLeaderOverviewState(input).state, "NO_TEAMS_CAN_CREATE");
  for (const total of [null, 1]) assert.equal(deriveLeaderOverviewState({ ...input, teams: { ...input.teams, total } }).state, "DATA_ERROR");
  assert.equal(deriveLeaderOverviewState({ ...input, teams: { ...input.teams, data: null } }).state, "DATA_ERROR");
});
test("capability changes recompute state without role strings", () => {
  const input = ready(access("team", true));
  assert.equal(deriveLeaderOverviewState(input).state, "NO_TEAMS_CAN_CREATE");
  assert.equal(deriveLeaderOverviewState({ ...input, capabilities: access("team", false) }).state, "NO_ASSIGNED_TEAMS");
  assert.equal(deriveLeaderOverviewState(ready({ ...access("agency", true), canViewAgencySummary: false }, 1, [team])).state, "TEAM_SCOPE_READY");
});
test("team capabilities apply only to the matching authorized team", () => {
  const wrongTeam = { ...team, capabilities: { ...team.capabilities, teamId: "another-team" } };
  const result = deriveLeaderOverviewState(ready(access("team", false), 1, [wrongTeam]));
  assert.equal(result.state, "DATA_ERROR");
});
test("existing team membership empty, loading, and failure stay distinct", () => {
  assert.equal(deriveTeamMembershipState({ loading: true, error: null, total: null }), "LOADING");
  assert.equal(deriveTeamMembershipState({ loading: false, error: "503", total: null }), "ERROR");
  assert.equal(deriveTeamMembershipState({ loading: false, error: null, total: null }), "ERROR");
  assert.equal(deriveTeamMembershipState({ loading: false, error: null, total: 0 }), "EMPTY");
  assert.equal(deriveTeamMembershipState({ loading: false, error: null, total: 2 }), "READY");
});
