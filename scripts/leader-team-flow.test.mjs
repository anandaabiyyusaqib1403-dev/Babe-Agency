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
  new Function("require", "module", "exports", transformed.code)(name => name in mocks ? mocks[name] : require(name), module, module.exports);
  return module.exports;
}

const loadRoute = mocks => loadModule("../src/app/api/leader/teams/route.ts", mocks);

const teamId = "00000000-0000-4000-8000-000000000001";
const leaderId = "00000000-0000-4000-8000-000000000002";
const memberId = "00000000-0000-4000-8000-000000000003";

async function createTeamRoute({ canManage = true, memberFailures = [], leaderFailure = false } = {}) {
  const calls = [];
  const database = {
    from: () => ({
      select: () => ({
        ilike: () => ({ limit: async () => ({ data: [], error: null }) }),
      }),
    }),
  };
  const route = await loadRoute({
    "@/lib/leader-hub-api": {
      isRecord: value => typeof value === "object" && value !== null && !Array.isArray(value),
      isUuid: value => typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value),
      authorizeLeaderHubRequest: async () => ({ access: { context: { supabase: database }, canManage } }),
      leaderHubRpcError: (_operation, error) => NextResponse.json({ error: error.message }, { status: 500 }),
    },
    "@/lib/leader-hub-service": {
      createLeaderTeam: async (_database, input) => { calls.push(["create", input]); return { data: teamId, error: null }; },
      setLeaderTeamMembership: async (_database, input) => {
        calls.push(["membership", input.memberId]);
        return memberFailures.includes(input.memberId) ? { data: null, error: { message: "membership_save_failed" } } : { data: "membership-id", error: null };
      },
      setLeaderTeamLeader: async (_database, _team, member) => {
        calls.push(["leader", member]);
        return leaderFailure ? { data: null, error: { message: "leader_save_failed" } } : { data: true, error: null };
      },
    },
  });
  const response = await route.POST(new NextRequest("http://localhost/api/leader/teams", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Studio", description: "Creative", leaderId, initialMemberIds: [memberId] }),
  }));
  return { response, body: await response.json(), calls };
}

test("team creation saves the selected leader as a member before assigning leadership", async () => {
  const result = await createTeamRoute();
  assert.equal(result.response.status, 201);
  assert.deepEqual(result.calls.map(([kind]) => kind), ["create", "membership", "membership", "leader"]);
  assert.deepEqual(result.calls.filter(([kind]) => kind === "membership").map(([, id]) => id), [memberId, leaderId]);
  assert.equal(result.body.data.complete, true);
});

test("partial membership failures are reported, and failed leader membership is not assigned", async () => {
  const result = await createTeamRoute({ memberFailures: [leaderId] });
  assert.equal(result.response.status, 201);
  assert.equal(result.calls.some(([kind]) => kind === "leader"), false);
  assert.deepEqual(result.body.data.membershipFailures, [leaderId]);
  assert.equal(result.body.data.leaderFailure, true);
  assert.equal(result.body.data.complete, false);
});

test("team creation remains capability-gated before any write RPC", async () => {
  const result = await createTeamRoute({ canManage: false });
  assert.equal(result.response.status, 403);
  assert.deepEqual(result.calls, []);
});

test("membership retry uses the existing idempotent save RPC contract", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20261111180200_leader_hub_security_remediation.sql", import.meta.url), "utf8");
  const start = sql.indexOf("create or replace function public.save_leader_team_membership");
  const body = sql.slice(start, sql.indexOf("revoke all on function public.save_leader_team_membership", start));
  assert.match(body, /where membership\.team_id = p_team and membership\.member_id = p_member and membership\.ended_at is null/);
  assert.match(body, /if row_id is null then[\s\S]*insert into public\.leader_team_memberships[\s\S]*else[\s\S]*update public\.leader_team_memberships/);
});

async function memberDirectoryRoute({ access, scope = "agency", role = "super_admin", directoryResult, teamAssignments = [] }) {
  const calls = [];
  const database = {
    from: () => ({
      select: () => ({
        in: () => ({
          is: () => ({ order: () => ({ abortSignal: async () => ({ data: [], error: null }) }) }),
          eq: () => ({ abortSignal: async () => ({ data: teamAssignments, error: null }) }),
        }),
        eq: () => ({ abortSignal: async () => ({ data: teamAssignments, error: null }) }),
      }),
    }),
  };
  const route = await loadModule("../src/app/api/leader/members/route.ts", {
    "@/lib/leader-hub": {
      getLeaderHubAccess: async () => access === "authorized" ? { status: "authorized", role, scope, context: { user: { id: leaderId }, supabase: database } } : { status: access },
      reportLeaderHubQueryError: () => {},
    },
    "@/lib/leader-hub-service": {
      getLeaderAgencyMemberDirectory: async (_database, input) => { calls.push(input); return directoryResult; },
    },
  });
  const response = await route.GET(new NextRequest("http://localhost/api/leader/members?page=2&pageSize=1&search=Sari"));
  return { response, body: await response.json(), calls };
}

test("authorized member directory forwards search and pagination and preserves backend total", async () => {
  const result = await memberDirectoryRoute({ access: "authorized", directoryResult: { data: { data: [{ id: memberId, full_name: "Sari", is_active: true, joined_at: "2026-01-01", job_title: "Designer" }], total: 3 }, error: null } });
  assert.equal(result.response.status, 200);
  assert.deepEqual(result.calls, [{ search: "Sari", limit: 1, offset: 1 }]);
  assert.equal(result.body.pagination.total, 3);
  assert.equal(result.body.data[0].fullName, "Sari");
});

test("team leader with no assigned team receives a successful empty scoped directory", async () => {
  const result = await memberDirectoryRoute({ access: "authorized", scope: "team", role: "leader", teamAssignments: [], directoryResult: { data: null, error: null } });
  assert.equal(result.response.status, 200);
  assert.deepEqual(result.body.data, []);
  assert.equal(result.body.pagination.total, 0);
  assert.deepEqual(result.calls, []);
});

test("directory dependency and authorization failures remain HTTP errors", async () => {
  const failed = await memberDirectoryRoute({ access: "authorized", directoryResult: { data: null, error: { message: "dependency unavailable" } } });
  assert.equal(failed.response.status, 503);
  const denied = await memberDirectoryRoute({ access: "forbidden", directoryResult: { data: null, error: null } });
  assert.equal(denied.response.status, 403);
  assert.deepEqual(denied.calls, []);
});
