import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const swc = require("next/dist/build/swc");
const { NextRequest, NextResponse } = require("next/server");
await swc.loadBindings();

async function loadModule(sourcePath, mocks) {
  const source = await readFile(new URL(sourcePath, import.meta.url), "utf8");
  const transformed = await swc.transform(source, {
    jsc: { parser: { syntax: "typescript" }, target: "es2022" },
    module: { type: "commonjs" },
  });
  const module = { exports: {} };
  new Function("require", "module", "exports", transformed.code)(
    name => name in mocks ? mocks[name] : require(name),
    module,
    module.exports
  );
  return module.exports;
}

const loadPerformanceRoute = mocks => loadModule("../src/app/api/leader/performance/route.ts", mocks);

const validTeamId = "00000000-0000-4000-8000-000000000001";
const validMemberId = "00000000-0000-4000-8000-000000000002";

test("performance API query parameter validation", async () => {
  const route = await loadPerformanceRoute({
    "@/lib/leader-hub-api": {
      isUuid: value => typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value),
      authorizeLeaderHubRequest: async () => ({
        access: {
          scope: "agency",
          role: "super_admin",
          context: { user: { id: validMemberId }, supabase: {} },
        },
      }),
      leaderHubRpcError: (_op, err) => NextResponse.json({ error: err.message }, { status: 500 }),
    },
    "@/lib/leader-hub-service": {
      getLeaderTaskPerformance: async () => ({ data: { byMember: [], summary: {} }, error: null }),
    },
    "@/lib/leader-hub": {
      reportLeaderHubQueryError: () => {},
    },
  });

  // Invalid date format
  const res1 = await route.GET(new NextRequest("http://localhost/api/leader/performance?from=invalid&to=2026-11-20"));
  assert.equal(res1.status, 400);
  const data1 = await res1.json();
  assert.equal(data1.error, "invalid_query");

  // Date range start > end
  const res2 = await route.GET(new NextRequest("http://localhost/api/leader/performance?from=2026-11-25&to=2026-11-20"));
  assert.equal(res2.status, 400);
  const data2 = await res2.json();
  assert.equal(data2.error, "invalid_query");

  // Date range > 366 days
  const res3 = await route.GET(new NextRequest("http://localhost/api/leader/performance?from=2025-01-01&to=2026-03-01"));
  assert.equal(res3.status, 400);
  const data3 = await res3.json();
  assert.equal(data3.error, "invalid_performance_period");

  // Invalid sort
  const res4 = await route.GET(new NextRequest("http://localhost/api/leader/performance?from=2026-11-01&to=2026-11-20&sort=malicious"));
  assert.equal(res4.status, 400);
  const data4 = await res4.json();
  assert.equal(data4.error, "invalid_query");
});

test("team-scoped leader without assigned teams receives safe empty state", async () => {
  const database = {
    from: table => {
      if (table === "leader_team_leaders") {
        return {
          select: () => ({
            eq: () => ({
              abortSignal: () => Promise.resolve({ data: [], error: null }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    },
  };

  const route = await loadPerformanceRoute({
    "@/lib/leader-hub-api": {
      isUuid: value => typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value),
      authorizeLeaderHubRequest: async () => ({
        access: {
          scope: "team",
          role: "leader",
          context: { user: { id: validMemberId }, supabase: database },
        },
      }),
      leaderHubRpcError: (_op, err) => NextResponse.json({ error: err.message }, { status: 500 }),
    },
    "@/lib/leader-hub-service": {
      getLeaderTaskPerformance: async () => {
        throw new Error("RPC should not be called when leader has no assigned teams");
      },
    },
    "@/lib/leader-hub": {
      reportLeaderHubQueryError: () => {},
    },
  });

  const res = await route.GET(new NextRequest("http://localhost/api/leader/performance?from=2026-11-01&to=2026-11-20"));
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.data.scopedNoTeam, true);
  assert.equal(json.data.byMember.length, 0);
  assert.equal(json.pagination.total, 0);
  assert.deepEqual(json.summary, { assignedTasks: 0, completedTasks: 0, inProgressTasks: 0 });
});

test("team-scoped leader requesting unauthorized team receives 403", async () => {
  const database = {
    from: table => {
      if (table === "leader_team_leaders") {
        return {
          select: () => ({
            eq: () => ({
              abortSignal: () => Promise.resolve({ data: [{ team_id: validTeamId }], error: null }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    },
  };

  const otherTeamId = "00000000-0000-4000-8000-000000000099";

  const route = await loadPerformanceRoute({
    "@/lib/leader-hub-api": {
      isUuid: value => typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value),
      authorizeLeaderHubRequest: async () => ({
        access: {
          scope: "team",
          role: "leader",
          context: { user: { id: validMemberId }, supabase: database },
        },
      }),
      leaderHubRpcError: (_op, err) => NextResponse.json({ error: err.message }, { status: 500 }),
    },
    "@/lib/leader-hub-service": {
      getLeaderTaskPerformance: async () => ({ data: null, error: null }),
    },
    "@/lib/leader-hub": {
      reportLeaderHubQueryError: () => {},
    },
  });

  const res = await route.GET(new NextRequest(`http://localhost/api/leader/performance?from=2026-11-01&to=2026-11-20&teamId=${otherTeamId}`));
  assert.equal(res.status, 403);
  const json = await res.json();
  assert.equal(json.error, "leader_team_access_required");
});

test("agency-scoped leader receives RPC performance metrics", async () => {
  const mockDashboard = {
    available: true,
    hasActivity: true,
    summary: { assignedTasks: 12, completedTasks: 8, inProgressTasks: 3 },
    completionsByDate: [
      { date: "2026-11-02", completedTasks: 3 },
      { date: "2026-11-05", completedTasks: 5 },
    ],
    byMember: [
      {
        member_id: validMemberId,
        full_name: "Budi Santoso",
        teams: ["Alpha Team"],
        assigned_tasks: 6,
        completed_tasks: 4,
        in_progress_tasks: 2,
        completion_rate: 66.7,
        last_activity_at: "2026-11-05T10:00:00Z",
      },
    ],
    pagination: { total: 1 },
  };

  const route = await loadPerformanceRoute({
    "@/lib/leader-hub-api": {
      isUuid: value => typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value),
      authorizeLeaderHubRequest: async () => ({
        access: {
          scope: "agency",
          role: "super_admin",
          context: { user: { id: validMemberId }, supabase: {} },
        },
      }),
      leaderHubRpcError: (_op, err) => NextResponse.json({ error: err.message }, { status: 500 }),
    },
    "@/lib/leader-hub-service": {
      getLeaderTaskPerformance: async () => ({ data: mockDashboard, error: null }),
    },
    "@/lib/leader-hub": {
      reportLeaderHubQueryError: () => {},
    },
  });

  const res = await route.GET(new NextRequest("http://localhost/api/leader/performance?from=2026-11-01&to=2026-11-20"));
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.data.available, true);
  assert.equal(json.data.completionsByDate.length, 2);
  assert.equal(json.data.byMember[0].full_name, "Budi Santoso");
  assert.deepEqual(json.summary, { assignedTasks: 12, completedTasks: 8, inProgressTasks: 3 });
});

test("missing RPC function triggers direct fallback or reports 503 performance_service_unavailable", async () => {
  const database = {
    from: table => {
      // Simulate missing table or error in direct query fallback
      return {
        select: () => ({
          eq: () => ({
            abortSignal: () => ({
              maybeSingle: () => Promise.resolve({ data: null, error: { code: "42P01", message: "relation agency_settings does not exist" } }),
            }),
          }),
        }),
      };
    },
  };

  const route = await loadPerformanceRoute({
    "@/lib/leader-hub-api": {
      isUuid: value => typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value),
      authorizeLeaderHubRequest: async () => ({
        access: {
          scope: "agency",
          role: "super_admin",
          context: { user: { id: validMemberId }, supabase: database },
        },
      }),
      leaderHubRpcError: (_op, err) => {
        const detail = err || {};
        if (detail.code === "42P01" || detail.code === "42883" || detail.code === "PGRST202") {
          return NextResponse.json({ error: "performance_service_unavailable" }, { status: 503 });
        }
        return NextResponse.json({ error: "leader_hub_operation_failed" }, { status: 500 });
      },
    },
    "@/lib/leader-hub-service": {
      getLeaderTaskPerformance: async () => ({
        data: null,
        error: { code: "42883", message: "function public.get_leader_performance_dashboard does not exist" },
      }),
    },
    "@/lib/leader-hub": {
      reportLeaderHubQueryError: () => {},
    },
  });

  const res = await route.GET(new NextRequest("http://localhost/api/leader/performance?from=2026-11-01&to=2026-11-20"));
  assert.equal(res.status, 503);
  const json = await res.json();
  assert.equal(json.error, "performance_service_unavailable");
});
