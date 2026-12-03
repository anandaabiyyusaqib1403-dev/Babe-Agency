import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const swc = require("next/dist/build/swc");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { NextRequest, NextResponse } = require("next/server");
await swc.loadBindings();

async function loadModule(sourcePath, mocks) {
  const source = await readFile(new URL(sourcePath, import.meta.url), "utf8");
  const transformed = await swc.transform(source, {
    jsc: {
      parser: { syntax: "typescript", tsx: sourcePath.endsWith("tsx") },
      transform: { react: { runtime: "automatic" } },
      target: "es2022",
    },
    module: { type: "commonjs" },
  });
  const module = { exports: {} };
  new Function("require", "module", "exports", transformed.code)(
    name => (name in mocks ? mocks[name] : require(name)),
    module,
    module.exports,
  );
  return module.exports;
}

const teamA = "00000000-0000-4000-8000-000000000001";
const teamB = "00000000-0000-4000-8000-000000000002";
const leaderId = "00000000-0000-4000-8000-000000000010";
const memberA = "00000000-0000-4000-8000-000000000020";
const memberB = "00000000-0000-4000-8000-000000000021";

// Helper to mock supabase database queries
function createMockDatabase({
  assignments = [{ team_id: teamA }],
  settings = { id: "workspace-1", timezone: "Asia/Jakarta" },
  memberships = [{ member_id: memberA, team_id: teamA, leader_teams: { id: teamA, name: "Alpha", status: "active" } }],
  members = [
    { id: memberA, full_name: "Ahmad Member", is_active: true },
    { id: memberB, full_name: "Budi Member", is_active: true },
  ],
  tasks = [
    {
      id: "task-1",
      assigned_to: memberA,
      status: "done",
      created_at: "2026-11-01T02:00:00Z",
      completed_at: "2026-11-03T10:00:00Z",
      updated_at: "2026-11-03T10:00:00Z",
      title: "Design Banner",
      due_date: "2026-11-04",
    },
    {
      id: "task-2",
      assigned_to: memberA,
      status: "in_progress",
      created_at: "2026-11-02T02:00:00Z",
      completed_at: null,
      updated_at: "2026-11-05T08:00:00Z",
      title: "Review Copy",
      due_date: "2026-11-06",
    },
  ],
  rpcHandler = null,
} = {}) {
  return {
    rpc: async (name, args) => {
      if (rpcHandler) return rpcHandler(name, args);
      return { data: null, error: { code: "42883", message: "function does not exist" } };
    },
    from: table => {
      let selectedFields = "*";
      let filterEq = new Map();
      let filterIn = new Map();
      let filterIlike = new Map();
      let isEndedAtNull = false;

      const chain = {
        select: (fields = "*") => {
          selectedFields = fields;
          return chain;
        },
        eq: (col, val) => {
          filterEq.set(col, val);
          return chain;
        },
        in: (col, vals) => {
          filterIn.set(col, vals);
          return chain;
        },
        ilike: (col, pattern) => {
          filterIlike.set(col, pattern);
          return chain;
        },
        is: (col, val) => {
          if (col === "ended_at" && val === null) isEndedAtNull = true;
          return chain;
        },
        maybeSingle: async () => {
          if (table === "agency_settings") return { data: settings, error: null };
          return { data: null, error: null };
        },
        abortSignal: () => chain,
        then: resolve => {
          if (table === "leader_team_leaders") {
            const res = assignments.filter(r => !filterEq.has("member_id") || filterEq.get("member_id") === leaderId);
            return resolve({ data: res, error: null });
          }
          if (table === "agency_settings") {
            return resolve({ data: settings, error: null });
          }
          if (table === "leader_team_memberships") {
            let res = [...memberships];
            if (filterIn.has("team_id")) {
              const allowed = filterIn.get("team_id");
              res = res.filter(m => allowed.includes(m.team_id));
            }
            if (filterIn.has("member_id")) {
              const allowed = filterIn.get("member_id");
              res = res.filter(m => allowed.includes(m.member_id));
            }
            return resolve({ data: res, error: null });
          }
          if (table === "agency_members") {
            let res = [...members];
            if (filterEq.has("is_active")) {
              res = res.filter(m => m.is_active === filterEq.get("is_active"));
            }
            if (filterEq.has("id")) {
              res = res.filter(m => m.id === filterEq.get("id"));
            }
            if (filterIn.has("id")) {
              const allowed = filterIn.get("id");
              res = res.filter(m => allowed.includes(m.id));
            }
            if (filterIlike.has("full_name")) {
              const pat = filterIlike.get("full_name").replace(/%/g, "").toLowerCase();
              res = res.filter(m => m.full_name.toLowerCase().includes(pat));
            }
            return resolve({ data: res, error: null });
          }
          if (table === "work_tasks") {
            let res = [...tasks];
            if (filterIn.has("assigned_to")) {
              const allowed = filterIn.get("assigned_to");
              res = res.filter(t => allowed.includes(t.assigned_to));
            }
            if (filterEq.has("status")) {
              res = res.filter(t => t.status === filterEq.get("status"));
            }
            return resolve({ data: res, error: null });
          }
          return resolve({ data: [], error: null });
        },
      };
      return chain;
    },
  };
}

async function requestPerformanceRoute({
  access = "authorized",
  role = "super_admin",
  scope = "agency",
  userId = leaderId,
  url = "http://localhost/api/leader/performance?from=2026-11-01&to=2026-11-07",
  database = createMockDatabase(),
  rpcResult = null,
  rpcCalls = null,
  rpcErrorCalls = null,
  useRealRpcMapper = false,
} = {}) {
  const realLeaderApi = useRealRpcMapper
    ? await loadModule("../src/lib/leader-hub-api.ts", {
      "@/lib/leader-hub": {
        getLeaderHubAccess: async () => ({ status: "unauthenticated", context: null }),
        reportLeaderHubQueryError: (operation, error, context) => {
          rpcErrorCalls?.push({ operation, error, context });
        },
      },
    })
    : null;
  const route = await loadModule("../src/app/api/leader/performance/route.ts", {
    "@/lib/leader-hub-api": {
      isUuid: val => typeof val === "string" && /^[0-9a-f-]{36}$/i.test(val),
      authorizeLeaderHubRequest: async () => {
        if (access === "unauthenticated") {
          return { response: NextResponse.json({ error: "authentication_required" }, { status: 401 }) };
        }
        if (access === "forbidden") {
          return { response: NextResponse.json({ error: "leader_access_required" }, { status: 403 }) };
        }
        if (access === "unavailable") {
          return { response: NextResponse.json({ error: "leader_hub_unavailable" }, { status: 503 }) };
        }
        return {
          access: {
            status: "authorized",
            role,
            scope,
            context: {
              user: { id: userId },
              supabase: database,
            },
          },
        };
      },
      leaderHubRpcError: realLeaderApi?.leaderHubRpcError ?? ((operation, err) => {
        rpcErrorCalls?.push({ operation, error: err });
        const msg = err?.message ?? "";
        const known = ["agency_scope_required", "leader_team_access_required", "authentication_required", "leader_access_required"].includes(msg) ? msg : null;
        const code = known ?? (err?.code === "PGRST202" ? "leader_hub_operation_failed" : "leader_hub_operation_failed");
        const status = code === "authentication_required"
          ? 401
          : ["agency_scope_required", "leader_team_access_required", "leader_access_required"].includes(code)
            ? 403
            : 500;
        return NextResponse.json({ error: code }, { status });
      }),
    },
    "@/lib/leader-hub-service": {
      getLeaderTaskPerformance: async (_db, input) => {
        rpcCalls?.push(input);
        if (rpcResult) return rpcResult(input);
        return { data: null, error: { code: "42883", message: "function does not exist" } };
      },
    },
    "@/lib/leader-hub": {
      reportLeaderHubQueryError: () => {},
    },
  });

  const response = await route.GET(new NextRequest(url));
  const status = response.status;
  const body = await response.json();
  return { status, body };
}

// ----------------------------------------------------
// API and data mapping tests (1-12)
// ----------------------------------------------------

test("1. Authorized agency-scope metrics return agency-wide task aggregations", async () => {
  const { status, body } = await requestPerformanceRoute({
    access: "authorized",
    role: "leader",
    scope: "agency",
  });
  assert.equal(status, 200);
  assert.equal(body.data.available, true);
  assert.equal(body.data.summary.assignedTasks, 2);
  assert.equal(body.data.summary.completedTasks, 1);
  assert.equal(body.data.summary.inProgressTasks, 1);
  assert.equal(body.data.byMember.length, 2);
});

test("2. Authorized team-scope metrics restrict data to assigned team", async () => {
  const db = createMockDatabase({
    assignments: [{ team_id: teamA }],
    memberships: [{ member_id: memberA, team_id: teamA, leader_teams: { id: teamA, name: "Alpha", status: "active" } }],
  });
  const { status, body } = await requestPerformanceRoute({
    access: "authorized",
    role: "leader",
    scope: "team",
    database: db,
  });
  assert.equal(status, 200);
  assert.equal(body.data.byMember.length, 1);
  assert.equal(body.data.byMember[0].member_id, memberA);
  assert.equal(body.data.summary.assignedTasks, 2);
});

test("3. Team leader assigned-team restrictions reject unassigned team access", async () => {
  const db = createMockDatabase({
    assignments: [{ team_id: teamA }],
  });
  const { status, body } = await requestPerformanceRoute({
    access: "authorized",
    role: "leader",
    scope: "team",
    url: `http://localhost/api/leader/performance?from=2026-11-01&to=2026-11-07&teamId=${teamB}`,
    database: db,
  });
  assert.equal(status, 403);
  assert.equal(body.error, "leader_team_access_required");
});

test("4. Team leader without an assigned team receives scoped no-assignment empty state", async () => {
  const db = createMockDatabase({
    assignments: [], // No teams assigned
  });
  const { status, body } = await requestPerformanceRoute({
    access: "authorized",
    role: "leader",
    scope: "team",
    database: db,
  });
  assert.equal(status, 200);
  assert.equal(body.data.scopedNoTeam, true);
  assert.equal(body.data.byMember.length, 0);
  assert.equal(body.data.completionsByDate.length, 0);
  assert.equal(body.data.summary.assignedTasks, 0);
});

test("5. Missing Leader Hub access returns 503 unavailable", async () => {
  const { status, body } = await requestPerformanceRoute({ access: "unavailable" });
  assert.equal(status, 503);
  assert.equal(body.error, "leader_hub_unavailable");
});

test("6. Task completion aggregation correctly aggregates by completion date", async () => {
  const { status, body } = await requestPerformanceRoute();
  assert.equal(status, 200);
  assert.deepEqual(body.data.completionsByDate, [
    { date: "2026-11-03", completedTasks: 1 },
  ]);
});

test("7. Correct completion timestamp is used, not created timestamp", async () => {
  const db = createMockDatabase({
    tasks: [
      {
        id: "task-created-in-range-completed-outside",
        assigned_to: memberA,
        status: "done",
        created_at: "2026-11-03T10:00:00Z",
        completed_at: "2026-11-15T10:00:00Z", // Outside range 2026-11-01 to 2026-11-07
        updated_at: "2026-11-15T10:00:00Z",
        title: "Late Finish",
        due_date: null,
      },
      {
        id: "task-created-before-completed-in-range",
        assigned_to: memberA,
        status: "done",
        created_at: "2026-10-15T10:00:00Z", // Created before
        completed_at: "2026-11-05T10:00:00Z", // Completed in range
        updated_at: "2026-11-05T10:00:00Z",
        title: "Early Created",
        due_date: null,
      },
    ],
  });
  const { status, body } = await requestPerformanceRoute({ database: db });
  assert.equal(status, 200);
  // Only the task completed in range is counted in completedTasks and completionsByDate
  assert.equal(body.data.summary.completedTasks, 1);
  assert.deepEqual(body.data.completionsByDate, [{ date: "2026-11-05", completedTasks: 1 }]);
});

test("8. Date range and timezone boundaries respect agency timezone", async () => {
  const db = createMockDatabase({
    settings: { id: "workspace-1", timezone: "Asia/Jakarta" }, // UTC+7
    tasks: [
      {
        id: "task-day-end",
        assigned_to: memberA,
        status: "done",
        created_at: "2026-11-01T10:00:00Z",
        completed_at: "2026-11-07T16:59:00Z", // 23:59:00 Jakarta -> on 2026-11-07
        updated_at: "2026-11-07T16:59:00Z",
        title: "Before Midnight",
        due_date: null,
      },
      {
        id: "task-next-day",
        assigned_to: memberA,
        status: "done",
        created_at: "2026-11-01T10:00:00Z",
        completed_at: "2026-11-07T17:00:00Z", // 00:00:00 Jakarta -> on 2026-11-08 (outside!)
        updated_at: "2026-11-07T17:00:00Z",
        title: "After Midnight",
        due_date: null,
      },
    ],
  });
  const { status, body } = await requestPerformanceRoute({
    url: "http://localhost/api/leader/performance?from=2026-11-07&to=2026-11-07",
    database: db,
  });
  assert.equal(status, 200);
  assert.deepEqual(body.data.completionsByDate, [{ date: "2026-11-07", completedTasks: 1 }]);
});

test("9. Empty task completion result returns genuine empty completionsByDate array", async () => {
  const db = createMockDatabase({ tasks: [] });
  const { status, body } = await requestPerformanceRoute({ database: db });
  assert.equal(status, 200);
  assert.deepEqual(body.data.completionsByDate, []);
  assert.equal(body.data.summary.completedTasks, 0);
});

test("10. Empty operational activity result returns zeroed summary and active member list", async () => {
  const db = createMockDatabase({ tasks: [] });
  const { status, body } = await requestPerformanceRoute({ database: db });
  assert.equal(status, 200);
  assert.equal(body.data.hasActivity, false);
  assert.equal(body.data.summary.assignedTasks, 0);
  assert.equal(body.data.summary.completedTasks, 0);
  assert.equal(body.data.summary.inProgressTasks, 0);
  assert.equal(body.data.byMember.length, 2);
  assert.equal(body.data.byMember[0].assigned_tasks, 0);
});

test("11. Member DTO mapping provides complete contract fields", async () => {
  const { status, body } = await requestPerformanceRoute();
  assert.equal(status, 200);
  const row = body.data.byMember[0];
  assert.equal(typeof row.member_id, "string");
  assert.equal(typeof row.full_name, "string");
  assert.equal(Array.isArray(row.teams), true);
  assert.equal(typeof row.assigned_tasks, "number");
  assert.equal(typeof row.completed_tasks, "number");
  assert.equal(typeof row.in_progress_tasks, "number");
  assert.equal(typeof row.completion_rate === "number" || row.completion_rate === null, true);
  assert.equal(Array.isArray(row.recent_tasks), true);
});

test("12. Evaluation data remains separate and is not merged into operational metrics", async () => {
  const { status, body } = await requestPerformanceRoute();
  assert.equal(status, 200);
  assert.equal("evaluations" in body.data, false);
  assert.equal("evaluations" in body.summary, false);
});

// ----------------------------------------------------
// Failure behavior tests (13-22)
// ----------------------------------------------------

test("13. Authentication failure returns 401 authentication_required", async () => {
  const { status, body } = await requestPerformanceRoute({ access: "unauthenticated" });
  assert.equal(status, 401);
  assert.equal(body.error, "authentication_required");
});

test("14. Authorization failure returns 403 leader_access_required", async () => {
  const { status, body } = await requestPerformanceRoute({ access: "forbidden" });
  assert.equal(status, 403);
  assert.equal(body.error, "leader_access_required");
});

test("15. Missing RPC seamlessly falls back to authorized direct queries", async () => {
  // When getLeaderTaskPerformance returns 42883 (missing function), it falls back directly without 500
  const { status, body } = await requestPerformanceRoute({
    rpcResult: () => ({ data: null, error: { code: "42883", message: "function does not exist" } }),
  });
  assert.equal(status, 200);
  assert.equal(body.data.available, true);
  assert.equal(body.data.summary.assignedTasks, 2);
});

test("15b. PGRST202 missing RPC invokes direct fallback and returns HTTP 200 DTO", async () => {
  const rpcCalls = [];
  const { status, body } = await requestPerformanceRoute({
    rpcCalls,
    rpcResult: () => ({
      data: null,
      error: { code: "PGRST202", message: "Could not find the function public.get_leader_performance_dashboard" },
    }),
  });
  assert.equal(rpcCalls.length, 1);
  assert.equal(status, 200);
  assert.equal(body.data.source, "weekly_work_planner");
  assert.equal(body.data.available, true);
  assert.equal(body.data.summary.assignedTasks, 2);
  assert.equal(body.data.summary.completedTasks, 1);
  assert.equal(body.data.summary.inProgressTasks, 1);
  assert.equal(body.pagination.total, 2);
  assert.equal(body.data.byMember.length, 2);
});

test("15c. RPC authorization failure does not enter direct fallback", async () => {
  let directQueryAttempted = false;
  const rpcCalls = [];
  const rpcErrorCalls = [];
  const database = {
    rpc: async () => ({ data: null, error: { message: "leader_access_required" } }),
    from: () => {
      directQueryAttempted = true;
      throw new Error("direct fallback should not run after RPC authorization failure");
    },
  };
  const { status, body } = await requestPerformanceRoute({
    database,
    rpcCalls,
    rpcErrorCalls,
    useRealRpcMapper: true,
    rpcResult: () => ({
      data: null,
      error: { code: "42501", message: "leader_access_required" },
    }),
  });
  assert.equal(rpcCalls.length, 1);
  assert.equal(directQueryAttempted, false);
  assert.equal(status, 403);
  assert.equal(body.error, "leader_access_required");
  assert.equal(rpcErrorCalls.length, 1);
  assert.equal(rpcErrorCalls[0].operation, "leader task performance");
});

test("15d. Fallback dependency failure is mapped to direct-query operation stage", async () => {
  const rpcErrorCalls = [];
  const database = {
    from: () => ({
      select: () => ({
        eq: () => ({
          abortSignal: () => ({
            maybeSingle: async () => ({
              data: null,
              error: { code: "42P01", message: "relation agency_settings does not exist" },
            }),
          }),
        }),
      }),
    }),
  };
  const { status, body } = await requestPerformanceRoute({
    database,
    rpcErrorCalls,
    useRealRpcMapper: true,
    rpcResult: () => ({
      data: null,
      error: { code: "PGRST202", message: "Could not find the function public.get_leader_performance_dashboard" },
    }),
  });
  assert.equal(status, 500);
  assert.equal(body.error, "leader_hub_operation_failed");
  assert.equal(rpcErrorCalls.length, 1);
  assert.equal(rpcErrorCalls[0].operation, "leader task performance direct query");
  assert.equal(rpcErrorCalls[0].error.code, "42P01");
});

test("16. Genuine database dependency failure returns 500 error", async () => {
  const db = {
    rpc: async () => ({ data: null, error: { code: "42883", message: "function does not exist" } }),
    from: () => ({
      select: () => ({
        eq: () => ({
          abortSignal: () => ({
            maybeSingle: async () => ({ data: null, error: { message: "database connection lost" } }),
          }),
        }),
      }),
    }),
  };
  const { status, body } = await requestPerformanceRoute({ database: db });
  assert.equal(status, 500);
  assert.equal(body.error, "leader_hub_operation_failed");
});

test("17. Invalid date range returns 400 invalid_query or invalid_performance_period", async () => {
  const { status: s1 } = await requestPerformanceRoute({ url: "http://localhost/api/leader/performance?from=bad-date&to=2026-11-07" });
  assert.equal(s1, 400);

  const { status: s2 } = await requestPerformanceRoute({ url: "http://localhost/api/leader/performance?from=2026-11-10&to=2026-11-01" });
  assert.equal(s2, 400);
});

test("18. Malformed query parameters return 400 invalid_query", async () => {
  const { status: s1 } = await requestPerformanceRoute({ url: "http://localhost/api/leader/performance?from=2026-11-01&to=2026-11-07&sort=invalid_sort" });
  assert.equal(s1, 400);

  const { status: s2 } = await requestPerformanceRoute({ url: "http://localhost/api/leader/performance?from=2026-11-01&to=2026-11-07&page=0" });
  assert.equal(s2, 400);
});

test("19. Request timeout or aborted query is handled gracefully", async () => {
  const db = {
    rpc: async () => ({ data: null, error: { code: "42883", message: "function does not exist" } }),
    from: () => ({
      select: () => ({
        eq: () => ({
          abortSignal: () => ({
            maybeSingle: async () => ({ data: null, error: { name: "AbortError", message: "The operation was aborted" } }),
          }),
        }),
      }),
    }),
  };
  const { status } = await requestPerformanceRoute({ database: db });
  assert.equal(status, 500);
});

test("20. RPC success uses the existing database function result", async () => {
  const rpcDashboard = {
    available: true,
    hasActivity: true,
    summary: { assignedTasks: 10, completedTasks: 8, inProgressTasks: 2 },
    pagination: { total: 1, limit: 25, offset: 0 },
    completionsByDate: [{ date: "2026-11-02", completedTasks: 8 }],
    byMember: [{ member_id: memberA, full_name: "RPC Member", teams: ["Alpha"], assigned_tasks: 10, completed_tasks: 8, in_progress_tasks: 2, completion_rate: 80, last_activity_at: null, recent_tasks: [] }],
  };
  const { status, body } = await requestPerformanceRoute({
    rpcResult: () => ({ data: rpcDashboard, error: null }),
  });
  assert.equal(status, 200);
  assert.equal(body.data.summary.assignedTasks, 10);
  assert.equal(body.data.byMember[0].full_name, "RPC Member");
});

test("21. Period change updates start and end boundaries properly", async () => {
  const db = createMockDatabase({
    tasks: [
      {
        id: "t1",
        assigned_to: memberA,
        status: "done",
        created_at: "2026-11-02T10:00:00Z",
        completed_at: "2026-11-02T12:00:00Z",
        updated_at: "2026-11-02T12:00:00Z",
        title: "T1",
        due_date: null,
      },
    ],
  });
  const { body: r1 } = await requestPerformanceRoute({ url: "http://localhost/api/leader/performance?from=2026-11-01&to=2026-11-03", database: db });
  assert.equal(r1.data.summary.completedTasks, 1);

  const { body: r2 } = await requestPerformanceRoute({ url: "http://localhost/api/leader/performance?from=2026-11-04&to=2026-11-10", database: db });
  assert.equal(r2.data.summary.completedTasks, 0);
});

test("22. Super Admin with team scope is restricted to team capabilities", async () => {
  const db = createMockDatabase({
    assignments: [{ team_id: teamA }],
    memberships: [{ member_id: memberA, team_id: teamA, leader_teams: { id: teamA, name: "Alpha", status: "active" } }],
  });
  const { status, body } = await requestPerformanceRoute({
    access: "authorized",
    role: "super_admin",
    scope: "team",
    database: db,
  });
  assert.equal(status, 200);
  assert.equal(body.data.byMember.length, 1);
  assert.equal(body.data.byMember[0].member_id, memberA);
});

// ----------------------------------------------------
// UI behavior tests (23-31)
// ----------------------------------------------------

test("23-31. UI source code contract verification", async () => {
  const uiSource = await readFile(new URL("../src/components/leader-hub-workspace.tsx", import.meta.url), "utf8");
  const performanceStart = uiSource.indexOf("export function LeaderPerformanceExperience");
  const performanceEnd = uiSource.indexOf("function extractPerformance", performanceStart);
  const performanceCode = uiSource.slice(performanceStart, performanceEnd);

  // 23. Loading skeleton support
  assert.match(performanceCode, /loading=\{performance\.loading\}/);

  // 24. Successful empty state headlines per specification
  assert.match(performanceCode, /Belum ada aktivitas penyelesaian/);
  assert.match(performanceCode, /Aktivitas tugas yang selesai pada periode ini akan ditampilkan di sini\./);
  assert.match(performanceCode, /Belum ada aktivitas operasional/);
  assert.match(performanceCode, /Aktivitas anggota pada cakupan tim dan periode ini akan muncul setelah terdapat data pekerjaan\./);

  // 25. Calm inline error component and no duplicated large alert panels
  assert.match(performanceCode, /leader-hub-performance-error|leader-hub-inline-error/);
  assert.match(performanceCode, /Coba lagi/);

  // 26. Retry button behavior with reload function
  assert.match(performanceCode, /performance\.reload\(\)/);

  // 27. Period filter updates and resetFilters
  assert.match(performanceCode, /const resetFilters = \(\) => \{/);
  assert.match(performanceCode, /setRange\("last_30_days"\);/);
  assert.match(performanceCode, /setFrom\(defaultPeriod\.from\);/);
  assert.match(performanceCode, /setTo\(defaultPeriod\.to\);/);

  // 28. Member search and sorting
  assert.match(performanceCode, /setSearch\(event\.target\.value\)/);
  assert.match(performanceCode, /setSort\(event\.target\.value\)/);

  // 29. Pagination controls
  assert.match(performanceCode, /disabled=\{typeof performance\.pagination\?\.total === "number" \? page \* 25 >= performance\.pagination\.total : result\.rows\.length < 25\}/);

  // 30. Evaluation empty state preserved
  assert.match(performanceCode, /Belum ada evaluasi tercatat/);

  // 31. Evaluation capability gating preserved
  assert.match(performanceCode, /action=\{hub\.canManage \? <Button variant="primary"/);
});
