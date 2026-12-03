import assert from "node:assert/strict";
import test from "node:test";
import {
  resolveLeaderPerformanceScope,
  deriveLeaderPerformanceState,
  calculateCompletionRate,
  formatCompletionRate,
  deriveTrendEmptyState,
  deriveActivityEmptyState,
  deriveEvaluationEmptyState,
} from "../src/lib/leader-performance-model.ts";

const teamsFixture = [
  { id: "team-1", name: "Creative Studio", status: "active" },
  { id: "team-2", name: "Media Performance", status: "active" },
  { id: "team-3", name: "Archived Squad", status: "inactive" },
];

test("scope resolution: agency scope permits 'all' or specific team", () => {
  const resultAll = resolveLeaderPerformanceScope({
    scope: "agency",
    teams: teamsFixture,
    teamsLoaded: true,
    requestedTeamId: "all",
  });
  assert.equal(resultAll.effectiveTeamId, "all");
  assert.equal(resultAll.noAssignedTeams, false);
  assert.deepEqual(resultAll.allowedTeamIds, ["team-1", "team-2"]);

  const resultSpecific = resolveLeaderPerformanceScope({
    scope: "agency",
    teams: teamsFixture,
    teamsLoaded: true,
    requestedTeamId: "team-2",
  });
  assert.equal(resultSpecific.effectiveTeamId, "team-2");

  const resultInvalid = resolveLeaderPerformanceScope({
    scope: "agency",
    teams: teamsFixture,
    teamsLoaded: true,
    requestedTeamId: "unknown-team",
  });
  assert.equal(resultInvalid.effectiveTeamId, "all");
});

test("scope resolution: team scope restricts to assigned teams and rejects 'all'", () => {
  const resultDefault = resolveLeaderPerformanceScope({
    scope: "team",
    teams: teamsFixture,
    teamsLoaded: true,
    requestedTeamId: "all",
  });
  assert.equal(resultDefault.effectiveTeamId, "team-1");
  assert.equal(resultDefault.noAssignedTeams, false);

  const resultValidRequested = resolveLeaderPerformanceScope({
    scope: "team",
    teams: teamsFixture,
    teamsLoaded: true,
    requestedTeamId: "team-2",
  });
  assert.equal(resultValidRequested.effectiveTeamId, "team-2");

  const resultNoTeams = resolveLeaderPerformanceScope({
    scope: "team",
    teams: [],
    teamsLoaded: true,
  });
  assert.equal(resultNoTeams.noAssignedTeams, true);
  assert.equal(resultNoTeams.effectiveTeamId, "");
});

test("state derivation: precedence of access, team assignment, and data loading/errors", () => {
  assert.equal(
    deriveLeaderPerformanceState({
      access: "loading",
      teamsLoading: false,
      teamsError: null,
      noAssignedTeams: false,
      performanceLoading: false,
      performanceError: null,
    }).state,
    "ACCESS_LOADING"
  );

  assert.equal(
    deriveLeaderPerformanceState({
      access: "denied",
      teamsLoading: false,
      teamsError: null,
      noAssignedTeams: false,
      performanceLoading: false,
      performanceError: null,
    }).state,
    "ACCESS_DENIED"
  );

  assert.equal(
    deriveLeaderPerformanceState({
      access: "authorized",
      teamsLoading: false,
      teamsError: null,
      noAssignedTeams: true,
      performanceLoading: false,
      performanceError: null,
    }).state,
    "NO_ASSIGNED_TEAMS"
  );

  assert.equal(
    deriveLeaderPerformanceState({
      access: "authorized",
      teamsLoading: false,
      teamsError: null,
      noAssignedTeams: false,
      performanceLoading: true,
      performanceError: null,
    }).state,
    "DATA_LOADING"
  );

  assert.equal(
    deriveLeaderPerformanceState({
      access: "authorized",
      teamsLoading: false,
      teamsError: null,
      noAssignedTeams: false,
      performanceLoading: false,
      performanceError: "Service unavailable",
    }).state,
    "DATA_ERROR"
  );

  assert.equal(
    deriveLeaderPerformanceState({
      access: "authorized",
      teamsLoading: false,
      teamsError: null,
      noAssignedTeams: false,
      performanceLoading: false,
      performanceError: null,
    }).state,
    "READY"
  );
});

test("completion rate calculation and formatting", () => {
  assert.equal(calculateCompletionRate(10, 5), 50.0);
  assert.equal(calculateCompletionRate(3, 1), 33.3);
  assert.equal(calculateCompletionRate(0, 0), null);
  assert.equal(calculateCompletionRate(-1, 2), null);
  assert.equal(calculateCompletionRate(null, null), null);

  assert.equal(formatCompletionRate(50), "50,0%");
  assert.equal(formatCompletionRate(33.3), "33,3%");
  assert.equal(formatCompletionRate(null), "-");
  assert.equal(formatCompletionRate(undefined), "-");
});

test("empty state discriminators preserve genuine empty vs loading/error", () => {
  // Trend
  assert.equal(deriveTrendEmptyState({ loading: true, error: null, completionsCount: 0 }), "NONE");
  assert.equal(deriveTrendEmptyState({ loading: false, error: "err", completionsCount: 0 }), "NONE");
  assert.equal(deriveTrendEmptyState({ loading: false, error: null, completionsCount: 0 }), "EMPTY_TREND");
  assert.equal(deriveTrendEmptyState({ loading: false, error: null, completionsCount: 5 }), "NONE");

  // Member activity
  assert.equal(deriveActivityEmptyState({ loading: false, error: null, rowsCount: 0, search: "" }), "EMPTY_OPERATIONAL");
  assert.equal(deriveActivityEmptyState({ loading: false, error: null, rowsCount: 0, search: "Andi" }), "NO_SEARCH_RESULTS");
  assert.equal(deriveActivityEmptyState({ loading: false, error: null, rowsCount: 3, search: "Andi" }), "NONE");

  // Evaluations
  assert.equal(deriveEvaluationEmptyState({ loading: false, error: null, itemsCount: 0, totalRecords: 0 }), "EMPTY_EVALUATIONS");
  assert.equal(deriveEvaluationEmptyState({ loading: false, error: null, itemsCount: 0, totalRecords: 4 }), "NO_FILTER_RESULTS");
  assert.equal(deriveEvaluationEmptyState({ loading: false, error: null, itemsCount: 2, totalRecords: 2 }), "NONE");
});
