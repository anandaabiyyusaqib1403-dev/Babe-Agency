import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolveLeaderOverviewCapabilities } from "../src/lib/leader-overview-model.ts";
const require = createRequire(import.meta.url);
const swc = require("next/dist/build/swc");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { NextRequest, NextResponse } = require("next/server");
await swc.loadBindings();

async function loadSource(path, mocks) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  const transformed = await swc.transform(source, { jsc: { parser: { syntax: "typescript", tsx: path.endsWith("tsx") }, transform: { react: { runtime: "automatic" } }, target: "es2022" }, module: { type: "commonjs" } });
  const module = { exports: {} };
  new Function("require", "module", "exports", transformed.code)(name => name in mocks ? mocks[name] : require(name), module, module.exports);
  return module.exports;
}

const page = await loadSource("../src/components/leader-hub-page.tsx", {
  "next/link": { __esModule: true, default: ({ children, ...props }) => React.createElement("a", props, children) },
  "next/navigation": { forbidden: () => { throw new Error("NEXT_FORBIDDEN"); } },
  "@/components/workspace-shell": { WorkspaceShell: ({ children }) => React.createElement("main", null, children) },
  "@/components/leader-hub-workspace": { LeaderHubWorkspace: ({ overviewCapabilities }) => React.createElement("output", null, JSON.stringify(overviewCapabilities)) },
  "@/components/leader-hub-access-actions": { LeaderHubRetryButton: () => React.createElement("button", null, "Coba verifikasi lagi") },
  "@/lib/leader-overview-model": { resolveLeaderOverviewCapabilities },
});
const renderAccess = access => renderToStaticMarkup(React.createElement(page.LeaderHubPage, { access, activePath: "/leader", title: "Leader Hub", children: null }));
test("the actual server shell denies unassigned Hub access before rendering dashboard controls", () => {
  assert.throws(() => renderAccess({ status: "forbidden", context: {} }), /NEXT_FORBIDDEN/);
  assert.match(renderAccess({ status: "unauthenticated", context: null }), /Masuk kembali/);
});
test("the actual server shell renders verification failure with retry, never team onboarding", () => {
  const markup = renderAccess({ status: "unavailable", reason: "access", context: null, referenceId: "test-reference" });
  assert.match(markup, /Coba verifikasi lagi/);
  assert.match(markup, /test-reference/);
  assert.doesNotMatch(markup, /Buat Tim Pertama/);
});
test("server boundary supplies the verified super admin/team capability combination", () => {
  const markup = renderAccess({ status: "authorized", role: "super_admin", scope: "team", canManage: true, context: { member: { full_name: "Test" }, user: {} } });
  assert.match(markup, /canViewAgencySummary&quot;:false/);
  assert.match(markup, /canListAgencyMemberDirectory&quot;:true/);
  assert.match(markup, /canCreateTeam&quot;:true/);
});

async function teamsRoute({ authorized = true, management = true, error = null, include = true, payload = { data: [{ id: "team-a", status: "active" }], total: 1 } } = {}) {
  const calls = [];
  const route = await loadSource("../src/app/api/leader/teams/route.ts", {
    "@/lib/leader-hub-api": {
      isRecord: value => typeof value === "object" && value !== null && !Array.isArray(value),
      authorizeLeaderHubRequest: async () => authorized ? { access: { context: { supabase: { rpc: async (name, args) => { calls.push({ name, args }); return { data: management, error }; } } } } } : { response: NextResponse.json({ error: "leader_access_required" }, { status: 403 }) },
      leaderHubRpcError: () => NextResponse.json({ error: "leader_hub_operation_failed" }, { status: 500 }),
    },
    "@/lib/leader-hub-service": { getLeaderTeamManagementDirectory: async () => ({ data: payload, error: null }) },
  });
  const response = await route.GET(new NextRequest(`http://localhost/api/leader/teams${include ? "?includeTeamCapabilities=1" : ""}`));
  return { status: response.status, body: await response.json(), calls };
}
test("team UI capabilities call the existing RPC with the exact authorized team ID", async () => {
  const result = await teamsRoute();
  assert.equal(result.status, 200);
  assert.deepEqual(result.calls, [{ name: "can_manage_leader_team", args: { p_team: "team-a" } }]);
  assert.deepEqual(result.body.data[0].capabilities, { teamId: "team-a", canView: true, canManage: true, canManageMemberships: true });
});
test("team RPC denial restricts management and a failed capability query remains an API error", async () => {
  assert.equal((await teamsRoute({ management: false })).body.data[0].capabilities.canManageMemberships, false);
  assert.equal((await teamsRoute({ error: { message: "unavailable" } })).status, 500);
});
test("unauthorized requests never resolve team capabilities and legacy consumers incur no new RPC", async () => {
  const denied = await teamsRoute({ authorized: false });
  assert.equal(denied.status, 403);
  assert.deepEqual(denied.calls, []);
  const legacy = await teamsRoute({ include: false });
  assert.deepEqual(legacy.calls, []);
  assert.equal(legacy.body.data[0].capabilities, undefined);
});


test("opt-in team responses require an actual empty array and total zero", async () => {
  const empty = await teamsRoute({ payload: { data: [], total: 0 } });
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.body.data, []);
  assert.equal(empty.body.pagination.total, 0);
  for (const payload of [null, { data: null, total: 0 }, { data: [], total: null }]) {
    assert.equal((await teamsRoute({ payload })).status, 500);
  }
});
