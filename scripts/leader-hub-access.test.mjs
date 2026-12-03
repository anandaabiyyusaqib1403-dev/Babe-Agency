import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { isExpiredAuthSession, isMissingLeaderAccessSchema, resolveLeaderRoleVerification, resolveWorkspaceVerificationState } from "../src/lib/workspace-access-check.ts";

async function createLeaderAccessAssignmentDatabase(includeActiveAnanda = true) {
  const db = new PGlite();
  await db.exec(`
    create schema auth;
    create table auth.users(id uuid primary key, email text unique not null);
    create table public.agency_members(
      id uuid primary key,
      full_name text not null,
      is_active boolean not null
    );
    create table public.leader_access(
      member_id uuid primary key references public.agency_members(id),
      access_role text not null check (access_role in ('super_admin', 'leader')),
      granted_by uuid references public.agency_members(id),
      granted_at timestamptz not null default now()
    );
    insert into auth.users values
      ('00000000-0000-4000-8000-000000000001', 'imamgunawan@guru.smk.belajar.id'),
      ('00000000-0000-4000-8000-000000000002', 'anandaabiyyusaqib1403@gmail.com'),
      ('00000000-0000-4000-8000-000000000003', 'other@example.com');
    insert into public.agency_members values
      ('00000000-0000-4000-8000-000000000001', 'Imam Gunawan', true),
      ('00000000-0000-4000-8000-000000000002', 'Ananda Abiyyu Saqib', ${includeActiveAnanda}),
      ('00000000-0000-4000-8000-000000000003', 'Other active member', true);
  `);
  return db;
}

test("distinguishes expired sessions from authentication service failures", () => {
  assert.equal(isExpiredAuthSession({ name: "AuthSessionMissingError" }), true);
  assert.equal(isExpiredAuthSession({ code: "session_expired" }), true);
  assert.equal(isExpiredAuthSession({ name: "AuthRetryableFetchError" }), false);
  assert.equal(isExpiredAuthSession(null), false);
});

test("classifies authentication and membership outcomes separately", () => {
  const base = { configured: true, userId: "member-1", authError: null, memberFound: true, memberActive: true, membershipError: false };
  assert.deepEqual(resolveWorkspaceVerificationState({ ...base, memberFound: false, memberActive: false }), { status: "member_not_found" });
  assert.deepEqual(resolveWorkspaceVerificationState({ ...base, memberActive: false }), { status: "member_inactive" });
  assert.deepEqual(resolveWorkspaceVerificationState({ ...base, membershipError: true }), { status: "unavailable", stage: "membership" });
  assert.deepEqual(resolveWorkspaceVerificationState({ ...base, authError: { name: "AuthRetryableFetchError" } }), { status: "unavailable", stage: "authentication" });
  assert.deepEqual(resolveWorkspaceVerificationState({ ...base, authError: { code: "session_not_found" } }), { status: "unauthenticated" });
  assert.deepEqual(resolveWorkspaceVerificationState({ ...base, configured: false }), { status: "unconfigured" });
  assert.deepEqual(resolveWorkspaceVerificationState(base), { status: "ready" });
  assert.deepEqual(resolveLeaderRoleVerification("leader", false), { status: "authorized", role: "leader" });
  assert.deepEqual(resolveLeaderRoleVerification("super_admin", false), { status: "authorized", role: "super_admin" });
  assert.deepEqual(resolveLeaderRoleVerification(null, false), { status: "forbidden" });
  assert.deepEqual(resolveLeaderRoleVerification(null, true), { status: "unavailable" });
});

test("all Leader Hub pages use the shared server-side access verifier", async () => {
  const pages = [
    "../src/app/leader/page.tsx",
    "../src/app/leader/team/page.tsx",
    "../src/app/leader/performance/page.tsx",
    "../src/app/leader/announcements/page.tsx",
    "../src/app/leader/announcements/history/page.tsx",
  ];
  for (const page of pages) {
    const source = await readFile(new URL(page, import.meta.url), "utf8");
    assert.match(source, /getLeaderHubAccess\(\)/);
    assert.match(source, /access\.status !== "authorized"/);
  }
  const accessSource = await readFile(new URL("../src/lib/leader-hub.ts", import.meta.url), "utf8");
  assert.match(accessSource, /\.from\("leader_access"\)[\s\S]*?\.select\("\*"\)[\s\S]*?\.eq\("member_id", context\.user\.id\)/);
  assert.doesNotMatch(accessSource, /rpc\("is_leader_hub_user"\)/);
});

test("team-scoped overview shows an access state instead of empty agency-wide metrics", async () => {
  const source = await readFile(new URL("../src/components/leader-hub-workspace.tsx", import.meta.url), "utf8");
  const overviewStart = source.indexOf("export function LeaderOverviewExperience");
  const overviewEnd = source.indexOf("const LEADER_HUB_ROUTES", overviewStart);
  const overview = source.slice(overviewStart, overviewEnd);

  assert.match(overview, /deriveLeaderOverviewState\(/);
  assert.match(overview, /hub\.overviewCapabilities\.canViewAgencySummary \?/);
  assert.match(overview, /total: directory\.pagination\?\.total \?\? null/);
  assert.match(overview, /canCreateTeam=\{view\.capabilities\.canCreateTeam\}/);
  assert.doesNotMatch(overview, /hub\.role|isAdmin|isLeader/);

});

test("sidebar state provider survives workspace route transitions", async () => {
  const [providers, workspaceShell] = await Promise.all([
    readFile(new URL("../src/components/app-providers.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/components/workspace-shell.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(providers, /<AppShellStateProvider>/);
  assert.doesNotMatch(workspaceShell, /AppShellStateProvider/);
});

test("performance reset restores its initial rolling range and respects API pagination totals", async () => {
  const source = await readFile(new URL("../src/components/leader-hub-workspace.tsx", import.meta.url), "utf8");
  const performanceStart = source.indexOf("export function LeaderPerformanceExperience");
  const performanceEnd = source.indexOf("function extractPerformance", performanceStart);
  const performance = source.slice(performanceStart, performanceEnd);

  assert.match(performance, /const resetFilters = \(\) => \{ setRange\("custom"\); setFrom\(defaultPeriod\.from\); setTo\(defaultPeriod\.to\);/);
  assert.match(performance, /disabled=\{typeof performance\.pagination\?\.total === "number" \? page \* 25 >= performance\.pagination\.total : result\.rows\.length < 25\}/);
});

test("distinguishes missing Leader Hub schema from other access failures", () => {
  assert.equal(isMissingLeaderAccessSchema({
    code: "42P01",
    message: 'relation "public.leader_access" does not exist',
  }), true);
  assert.equal(isMissingLeaderAccessSchema({
    code: "PGRST205",
    message: "Could not find the table 'public.leader_access' in the schema cache",
  }), true);
  assert.equal(isMissingLeaderAccessSchema({
    code: "42703",
    message: 'column leader_access.access_scope does not exist',
  }), true);
  assert.equal(isMissingLeaderAccessSchema({
    code: "42703",
    message: 'column access_scope does not exist',
  }), true);
  assert.equal(isMissingLeaderAccessSchema({
    code: "42703",
    message: 'column unrelated_column does not exist',
  }), false);
  assert.equal(isMissingLeaderAccessSchema({
    code: "42P01",
    message: 'relation "public.agency_members" does not exist',
  }), false);
  assert.equal(isMissingLeaderAccessSchema({ code: "42501", message: "permission denied" }), false);
  assert.equal(isMissingLeaderAccessSchema(null), false);
});

test("Leader Hub access migration removes recursive policy evaluation without weakening RLS", async () => {
  const migration = await readFile(new URL("../supabase/migrations/20261111130000_leader_access_rls_fix.sql", import.meta.url), "utf8");
  assert.match(migration, /to_regclass\('public\.leader_access'\) is null/i);
  assert.match(migration, /Apply and verify 20261111090000_leader_hub\.sql before 20261111130000_leader_access_rls_fix\.sql/i);
  assert.match(migration, /security definer/i);
  assert.match(migration, /revoke all on function public\.is_leader_hub_super_admin\(\) from public, anon/i);
  assert.match(migration, /grant execute on function public\.is_leader_hub_super_admin\(\) to authenticated/i);
  assert.match(migration, /drop policy if exists leader_access_read/i);
  const policy = migration.match(/create policy leader_access_read[\s\S]*?;/i)?.[0] ?? "";
  assert.ok(policy);
  assert.doesNotMatch(policy, /from public\.leader_access/i);
});

test("Leader Hub schema migration creates the access table before its policy", async () => {
  const migration = await readFile(new URL("../supabase/migrations/20261111090000_leader_hub.sql", import.meta.url), "utf8");
  assert.match(migration, /to_regclass\('public\.agency_members'\) is null/i);
  assert.match(migration, /Apply and verify 20261104155743_workspace_foundation\.sql[\s\S]*before 20261111090000_leader_hub\.sql/i);
  const prerequisiteCheck = migration.indexOf("to_regclass('public.agency_members')");
  const tableCreation = migration.indexOf("create table if not exists public.leader_access");
  const policyCreation = migration.indexOf("create policy leader_access_read");
  assert.notEqual(prerequisiteCheck, -1);
  assert.notEqual(tableCreation, -1);
  assert.notEqual(policyCreation, -1);
  assert.ok(prerequisiteCheck < tableCreation);
  assert.ok(tableCreation < policyCreation);
});

test("approved Leader Hub access assignment is limited to the two named active accounts", async () => {
  const assignment = await readFile(new URL("../docs/database/approved-leader-hub-access-assignment.sql", import.meta.url), "utf8");
  assert.match(assignment, /begin;[\s\S]*commit;/i);
  assert.match(assignment, /imamgunawan@guru\.smk\.belajar\.id[\s\S]*leader/i);
  assert.match(assignment, /anandaabiyyusaqib1403@gmail\.com[\s\S]*super_admin/i);
  assert.match(assignment, /m\.full_name = target\.full_name[\s\S]*m\.is_active/i);
  assert.match(assignment, /matched_members <> 2/i);
  assert.match(assignment, /verified_members <> 2/i);
  assert.match(assignment, /insert into public\.leader_access/i);
  assert.doesNotMatch(assignment, /update public\.agency_members/i);

  const db = await createLeaderAccessAssignmentDatabase();
  try {
    await db.exec(assignment);
    const { rows } = await db.query(`
      select m.full_name, a.access_role
      from public.leader_access a
      join public.agency_members m on m.id = a.member_id
      order by m.full_name
    `);
    assert.deepEqual(rows, [
      { full_name: "Ananda Abiyyu Saqib", access_role: "super_admin" },
      { full_name: "Imam Gunawan", access_role: "leader" },
    ]);
  } finally {
    await db.close();
  }
});

test("approved Leader Hub access assignment aborts if a target is inactive", async () => {
  const assignment = await readFile(new URL("../docs/database/approved-leader-hub-access-assignment.sql", import.meta.url), "utf8");
  const db = await createLeaderAccessAssignmentDatabase(false);
  try {
    await assert.rejects(db.exec(assignment), /Expected exactly two matching active target accounts/);
    await db.exec("rollback");
    const { rows } = await db.query("select count(*)::int as count from public.leader_access");
    assert.equal(rows[0].count, 0);
  } finally {
    await db.close();
  }
});
