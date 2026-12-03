import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { readFile } from "node:fs/promises";

const { PGlite } = await import("@electric-sql/pglite");
const { parseAnnouncementInput, parseEvaluationInput } = await import("../src/lib/leader-hub-validation.ts");
const db = new PGlite();
const root = new URL("../", import.meta.url);
const id = value => `00000000-0000-4000-8000-${String(value).padStart(12, "0")}`;
const leader = id(1);
const member = id(2);
const otherMember = id(3);
const agencyLeader = id(4);
const transferMember = id(5);
const superAdmin = id(6);
const accessTarget = id(7);
const team = id(10);
const otherTeam = id(11);
const manualAnnouncement = id(20);
const scheduledAnnouncement = id(21);
const otherTeamAnnouncement = id(22);
const memberAnnouncement = id(23);
const globalAnnouncement = id(24);
const agencyScheduledAnnouncement = id(26);
const emptyAudienceTeam = id(27);
const authorOnlyTeam = id(28);
let agencyAnnouncementId;

test("member directory missing-RPC fallback preserves team scope and empty results", async () => {
  const source = await readFile(new URL("../src/app/api/leader/members/route.ts", import.meta.url), "utf8");
  const component = await readFile(new URL("../src/components/leader-hub-workspace.tsx", import.meta.url), "utf8");
  const nextConfig = await readFile(new URL("../next.config.ts", import.meta.url), "utf8");

  assert.match(source, /if \(access\.scope === "agency"\)/);
  assert.match(source, /if \(access\.scope === "team"\)/);
  assert.match(source, /leader_team_leaders/);
  assert.match(source, /pagination: \{ page: input\.page, pageSize: input\.pageSize, total: 0 \}/);
  assert.doesNotMatch(source, /if \(access\.scope !== "agency"\)[\s\S]*member_directory_unavailable[\s\S]*503/);
  assert.match(component, /onRetry=\{\(\) => void members\.reload\(\)\}/);
  assert.doesNotMatch(nextConfig, /rewrites|redirects|\/api\/leader\/member/);
});

test("super admin member directory uses the production agency directory RPC", async () => {
  const source = await readFile(new URL("../src/app/api/leader/members/route.ts", import.meta.url), "utf8");
  const service = await readFile(new URL("../src/lib/leader-hub-service.ts", import.meta.url), "utf8");

  assert.match(source, /access\.role === "super_admin"/);
  assert.match(source, /getLeaderAgencyMemberDirectory/);
  assert.doesNotMatch(source, /getLeaderTeamManagementMembers/);
  assert.doesNotMatch(source, /get_leader_team_management_members/);
  assert.match(service, /get_leader_agency_member_directory/);
  assert.doesNotMatch(service, /get_leader_team_management_members/);
});

test("team creation reports partial membership failures and retries safely", async () => {
  const source = await readFile(new URL("../src/app/api/leader/teams/route.ts", import.meta.url), "utf8");
  assert.match(source, /createLeaderTeam\(/);
  assert.match(source, /setLeaderTeamMembership\(/);
  assert.doesNotMatch(source, /createLeaderTeamWithMembers/);
  assert.match(source, /failedMemberIds|membershipFailures|membership_failures|failed_memberships/i);
  assert.match(source, /createdTeamId|teamId|created\.data/i);
});

test("announcement media and destination input only accepts safe linked CTA data", () => {
  const base = { title: "Info", content: "Body", category: "general", priority: "normal", target: { scope: "all" } };
  const safe = parseAnnouncementInput({ ...base, destinationUrl: "/documents/guide", ctaLabel: "Buka Dokumen", imagePath: `${id(1)}/${id(30)}.webp` });
  assert.equal(safe?.destinationUrl, "/documents/guide");
  assert.equal(safe?.ctaLabel, "Buka Dokumen");
  assert.equal(safe?.imagePath, `${id(1)}/${id(30)}.webp`);
  assert.equal(parseAnnouncementInput({ ...base, destinationUrl: "javascript:alert(1)", ctaLabel: "Buka" }), null);
  assert.equal(parseAnnouncementInput({ ...base, destinationUrl: "//evil.example/path", ctaLabel: "Buka" }), null);
  assert.equal(parseAnnouncementInput({ ...base, destinationUrl: "http://example.com", ctaLabel: "Buka" }), null);
  assert.equal(parseAnnouncementInput({ ...base, destinationUrl: "https://user:pass@example.com", ctaLabel: "Buka" }), null);
  assert.equal(parseAnnouncementInput({ ...base, destinationUrl: "https://example.com", ctaLabel: "" }), null);
  assert.equal(parseAnnouncementInput({ ...base, imagePath: "../secret.jpg" }), null);
});

async function asRole(role, userId = null) {
  await db.exec("reset role");
  await db.exec(`set role ${role}`);
  await db.exec(
    userId
      ? `set request.jwt.claim.sub = '${userId}'`
      : "set request.jwt.claim.sub = ''",
  );
}

before(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    grant usage on schema auth to authenticated;
    grant execute on function auth.uid() to authenticated;

    create table public.agency_members(
      id uuid primary key default gen_random_uuid(),
      full_name text not null,
      role text not null default 'member',
      is_active boolean not null default true,
      joined_at timestamptz not null default now()
    );
    create table public.agency_settings(
      id uuid primary key,
      is_singleton boolean not null default true,
      timezone text not null default 'Asia/Jakarta'
    );
    create table public.leader_access(
      member_id uuid primary key references public.agency_members(id),
      access_role text not null,
      granted_by uuid,
      granted_at timestamptz not null default now()
    );
    create function public.is_leader_hub_super_admin()
    returns boolean language sql stable security definer set search_path = '' as $$
      select exists(select 1 from public.leader_access access
        where access.member_id = (select auth.uid()) and access.access_role = 'super_admin')
    $$;
    create function public.is_leader_hub_user()
    returns boolean language sql stable security definer set search_path = '' as $$
      select exists(select 1 from public.agency_members member
        join public.leader_access access on access.member_id = member.id
        where member.id = (select auth.uid()) and member.is_active)
    $$;
    create table public.leader_teams(
      id uuid primary key default gen_random_uuid(),
      name text not null default '',
      description text not null default '',
      status text not null default 'active',
      created_by uuid references public.agency_members(id),
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create table public.leader_team_leaders(
      team_id uuid not null references public.leader_teams(id),
      member_id uuid not null references public.agency_members(id),
      assigned_by uuid,
      primary key(team_id, member_id)
    );
    create table public.leader_team_memberships(
      id uuid primary key default gen_random_uuid(),
      team_id uuid not null references public.leader_teams(id),
      member_id uuid not null references public.agency_members(id),
      position text not null default '',
      department text not null default '',
      responsibilities text not null default '',
      status text not null default 'active',
      joined_at timestamptz not null default now(),
      ended_at timestamptz,
      created_by uuid not null references public.agency_members(id),
      updated_at timestamptz not null default now()
    );
    create unique index leader_team_membership_active_unique
      on public.leader_team_memberships(team_id, member_id) where ended_at is null;
    create table public.leader_team_member_history(
      id uuid primary key default gen_random_uuid(),
      team_id uuid not null,
      member_id uuid not null,
      action_type text not null,
      old_values jsonb,
      new_values jsonb,
      changed_by uuid not null,
      created_at timestamptz not null default now()
    );
    create table public.announcements(
      id uuid primary key default gen_random_uuid(),
      title text not null,
      content text not null,
      priority text not null default 'normal',
      category text not null default 'general',
      author_id uuid not null references public.agency_members(id),
      publication_status text not null default 'draft',
      scheduled_at timestamptz,
      published_at timestamptz,
      expires_at timestamptz,
      target jsonb not null default '{"scope":"all"}'::jsonb,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create table public.announcement_recipients(
      id uuid primary key default gen_random_uuid(),
      announcement_id uuid not null references public.announcements(id),
      user_id uuid not null references public.agency_members(id),
      delivery_status text not null default 'pending',
      read_at timestamptz,
      created_at timestamptz not null default now(),
      unique(announcement_id, user_id)
    );
    create table public.announcement_delivery_logs(
      id uuid primary key default gen_random_uuid(),
      announcement_id uuid not null,
      recipient_id uuid,
      channel text not null,
      delivery_status text not null,
      attempt_count integer not null default 0,
      error_code text,
      attempted_at timestamptz,
      delivered_at timestamptz,
      created_at timestamptz not null default now()
    );
    create table public.leader_audit_logs(
      id uuid primary key default gen_random_uuid(),
      actor_id uuid,
      action text not null,
      resource_type text not null,
      resource_id uuid,
      team_id uuid,
      old_values jsonb,
      new_values jsonb,
      metadata jsonb not null default '{}'::jsonb,
      created_at timestamptz not null default now()
    );
    alter table public.leader_audit_logs enable row level security;
    grant select on public.leader_audit_logs to authenticated;
    create table public.leader_evaluations(
      id uuid primary key default gen_random_uuid(),
      team_id uuid not null,
      member_id uuid not null,
      evaluator_id uuid not null,
      period_start date not null,
      period_end date not null,
      ratings jsonb not null default '{}'::jsonb,
      observations text not null default '',
      strengths text not null default '',
      improvement_areas text not null default '',
      recommendations text not null default '',
      status text not null default 'draft',
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create table public.work_tasks(
      id uuid primary key default gen_random_uuid(),
      workspace_id uuid not null references public.agency_settings(id),
      assigned_to uuid not null references public.agency_members(id),
      title text not null default 'Fixture task',
      due_date date not null default date '2026-11-30',
      status text not null,
      created_at timestamptz not null default now(),
      completed_at timestamptz,
      updated_at timestamptz not null default now()
    );
    create table public.push_notification_queue(
      id uuid primary key default gen_random_uuid(),
      source_key text not null unique,
      member_id uuid not null,
      category text not null,
      priority text not null,
      title text not null,
      message text not null,
      destination_url text not null,
      status text not null default 'pending',
      scheduled_at timestamptz not null default now(),
      attempt_count integer not null default 0,
      locked_until timestamptz,
      delivered_at timestamptz,
      delivered_subscription_ids uuid[] not null default '{}',
      last_error text
    );
    create table public.notification_preferences(
      member_id uuid primary key,
      push_enabled boolean not null default true,
      category_announcements boolean not null default true,
      push_high_priority boolean not null default true,
      push_normal_priority boolean not null default true
    );
    create function public.enqueue_web_push(
      p_source_key text, p_member_id uuid, p_category text, p_priority text,
      p_title text, p_message text, p_destination_url text
    ) returns void language plpgsql security definer set search_path = '' as $$
    begin
      if exists(
        select 1 from public.notification_preferences preference
        where preference.member_id = p_member_id
          and preference.push_enabled
          and preference.category_announcements
          and case p_priority
            when 'high' then preference.push_high_priority
            else preference.push_normal_priority
          end
      ) then
        insert into public.push_notification_queue(
          source_key, member_id, category, priority, title, message, destination_url
        ) values (
          p_source_key, p_member_id, p_category, p_priority, p_title, p_message, p_destination_url
        ) on conflict(source_key) do nothing;
      end if;
    end;
    $$;
    grant execute on function public.enqueue_web_push(text,uuid,text,text,text,text,text)
      to service_role;

    alter table public.announcements enable row level security;
    alter table public.announcement_recipients enable row level security;
    alter table public.announcement_delivery_logs enable row level security;
    alter table public.leader_team_memberships enable row level security;
    grant select on public.announcements, public.announcement_recipients,
      public.announcement_delivery_logs to authenticated;
    grant select on public.leader_team_memberships to authenticated;
    create policy announcements_leader_read on public.announcements
      for select to authenticated using (true);
    create policy announcements_recipient_read on public.announcements
      for select to authenticated using (true);
    create policy announcement_recipients_read on public.announcement_recipients
      for select to authenticated using (true);
    create policy announcement_delivery_read on public.announcement_delivery_logs
      for select to authenticated using (true);
  `);

  await db.exec(`
    alter table public.agency_members enable row level security;
    grant select on public.agency_members to authenticated;
    create policy agency_members_self_read on public.agency_members
      for select to authenticated using (id = (select auth.uid()));
    alter table public.leader_teams enable row level security;
    grant select on public.leader_teams to authenticated;

    insert into public.agency_members(id, full_name) values
      ('${leader}', 'Leader fixture'),
      ('${member}', 'Team member fixture'),
      ('${otherMember}', 'Other team member fixture'),
      ('${agencyLeader}', 'Agency scope Leader fixture'),
      ('${transferMember}', 'Transfer member fixture'),
      ('${superAdmin}', 'Super Admin fixture'),
      ('${accessTarget}', 'Access target fixture');
    insert into public.agency_settings(id) values ('${id(30)}');
    insert into public.work_tasks(id, workspace_id, assigned_to, status, created_at, completed_at) values
      ('${id(31)}', '${id(30)}', '${member}', 'done', '2026-11-02 10:00:00+00', '2026-11-03 10:00:00+00'),
      ('${id(32)}', '${id(30)}', '${member}', 'in_progress', '2026-11-04 10:00:00+00', null);
    insert into public.leader_access(member_id, access_role)
      values ('${leader}', 'leader'), ('${agencyLeader}', 'leader'), ('${superAdmin}', 'super_admin');
    insert into public.leader_teams(id, name) values ('${team}', 'Alpha team'), ('${otherTeam}', 'Beta team');
    insert into public.leader_team_leaders(team_id, member_id)
      values ('${team}', '${leader}');
    insert into public.leader_team_memberships(
      team_id, member_id, created_by
    ) values ('${team}', '${member}', '${leader}'),
             ('${otherTeam}', '${otherMember}', '${leader}'),
             ('${team}', '${transferMember}', '${leader}');
    insert into public.leader_audit_logs(actor_id, action, resource_type, resource_id, team_id)
    values ('${agencyLeader}', 'unrelated_team_update', 'team', '${id(90)}', '${otherTeam}');
    insert into public.notification_preferences(member_id)
      values ('${member}'), ('${otherMember}');
    insert into public.announcements(
      id, title, content, author_id, publication_status, target
    ) values
      ('${otherTeamAnnouncement}', 'Other team', 'Private to other team',
       '${leader}', 'published', jsonb_build_object('scope','teams','team_ids',jsonb_build_array('${otherTeam}'))),
      ('${memberAnnouncement}', 'Direct member', 'For the other member',
       '${leader}', 'published', jsonb_build_object('scope','members','member_ids',jsonb_build_array('${otherMember}'))),
      ('${globalAnnouncement}', 'Workspace update', 'For active members',
       '${leader}', 'published', jsonb_build_object('scope','all'));
    insert into public.announcement_recipients(announcement_id, user_id)
      values ('${memberAnnouncement}', '${otherMember}');
  `);

  const migration = await readFile(
    new URL("supabase/migrations/20261111180200_leader_hub_security_remediation.sql", root),
    "utf8",
  );
  await db.exec(migration);
  const scopeColumn = await db.query(`
    select column_default, is_nullable
    from information_schema.columns
    where table_schema = 'public' and table_name = 'leader_access' and column_name = 'access_scope'
  `);
  assert.equal(scopeColumn.rows[0].column_default, "'team'::text");
  assert.equal(scopeColumn.rows[0].is_nullable, "NO");
  const assignedScopes = await db.query(`select distinct access_scope from public.leader_access`);
  assert.deepEqual(assignedScopes.rows.map((row) => row.access_scope), ["team"]);
  const scopedDefinitions = await db.query(`
    select pg_get_functiondef('public.can_read_leader_announcement(uuid)'::regprocedure) as announcement_read,
           pg_get_functiondef('public.publish_leader_announcement(uuid)'::regprocedure) as manual_publish,
           pg_get_functiondef('public.publish_due_leader_announcements(integer)'::regprocedure) as worker_publish,
           to_regprocedure('public.can_read_leader_announcement_recipient(uuid,uuid)') is not null as recipient_helper
  `);
  assert.match(scopedDefinitions.rows[0].announcement_read, /access_scope = 'agency'/);
  assert.match(scopedDefinitions.rows[0].manual_publish, /is_agency_scoped_leader/);
  assert.match(scopedDefinitions.rows[0].worker_publish, /author_scope/);
  assert.equal(scopedDefinitions.rows[0].recipient_helper, true);

  const scopeMigration = await readFile(
    new URL("supabase/migrations/20261111150000_leader_hub_agency_scope.sql", root),
    "utf8",
  );
  await db.exec(scopeMigration);

  const teamWorkflowMigration = await readFile(
    new URL("supabase/migrations/20261111160000_leader_team_atomic_workflows.sql", root),
    "utf8",
  );
  await db.exec(teamWorkflowMigration);
  const performanceMigration = await readFile(
    new URL("supabase/migrations/20261111170000_leader_performance_dashboard.sql", root),
    "utf8",
  );
  await db.exec(performanceMigration);
  const announcementRecipientGuardMigration = await readFile(
    new URL("supabase/migrations/20261122180000_leader_announcement_recipient_guard.sql", root),
    "utf8",
  );
  await db.exec(announcementRecipientGuardMigration);
  await db.exec(`create policy leader_teams_read on public.leader_teams
    for select to authenticated using (public.can_access_leader_team(id))`);
  await db.exec(`create policy leader_team_members_read on public.leader_team_memberships
    for select to authenticated using (
      public.can_access_leader_team(team_id) or member_id = (select auth.uid())
    )`);
  await db.exec(`update public.leader_access set access_scope = 'agency' where member_id = '${agencyLeader}'`);
});

after(async () => {
  await db.close();
});

test("announcement hotfix restores the missing publication RPC dependencies", async () => {
  const migration = await readFile(
    new URL("supabase/migrations/20261202130000_restore_leader_announcement_publish.sql", root),
    "utf8",
  );

  await db.exec(`
    drop trigger if exists push_queue_sync_leader_announcement_delivery
      on public.push_notification_queue;
    drop function if exists public.sync_leader_announcement_delivery_log();
    drop index if exists public.announcement_delivery_logs_recipient_channel_unique;
    drop index if exists public.announcement_delivery_logs_push_queue_unique;
    alter table public.announcement_delivery_logs drop column if exists push_queue_id;
    drop function if exists public.publish_leader_announcement_internal(uuid, uuid, boolean);
  `);
  await db.exec(migration);

  const restored = await db.query(`
    select
      to_regprocedure('public.publish_leader_announcement_internal(uuid,uuid,boolean)') is not null as publish_rpc,
      to_regclass('public.announcement_delivery_logs_recipient_channel_unique') is not null as recipient_index,
      to_regclass('public.announcement_delivery_logs_push_queue_unique') is not null as queue_index,
      exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'announcement_delivery_logs'
          and column_name = 'push_queue_id' and data_type = 'uuid'
      ) as push_queue_column,
      exists (
        select 1 from pg_trigger
        where tgrelid = 'public.push_notification_queue'::regclass
          and tgname = 'push_queue_sync_leader_announcement_delivery'
          and not tgisinternal
      ) as delivery_sync_trigger,
      has_function_privilege(
        'authenticated',
        'public.publish_leader_announcement_internal(uuid,uuid,boolean)',
        'EXECUTE'
      ) as authenticated_can_call_internal
  `);

  assert.deepEqual(restored.rows[0], {
    publish_rpc: true,
    recipient_index: true,
    queue_index: true,
    push_queue_column: true,
    delivery_sync_trigger: true,
    authenticated_can_call_internal: false,
  });
});

test("Leader can manage assigned team membership but not another team's", async () => {
  await asRole("authenticated", leader);
  await db.exec(`
    select public.save_leader_team_membership(
      '${team}', '${member}', 'Designer', 'Creative', 'Design work', 'active'
    );
  `);
  const visibleAudit = await db.query("select action, team_id from public.leader_audit_logs");
  assert.deepEqual(visibleAudit.rows, [{ action: "team_membership_saved", team_id: team }]);
  await asRole("postgres");
  const saved = await db.query(
    `select count(*)::int as count from public.leader_team_memberships
     where team_id = '${team}' and member_id = '${member}' and ended_at is null`,
  );
  assert.equal(saved.rows[0].count, 1);
  await asRole("authenticated", leader);
  await db.query(`select public.save_leader_team_membership('${team}', '${accessTarget}', '', '', '', 'active')`);
  const removable = await db.query(`select id from public.leader_team_memberships where team_id='${team}' and member_id='${accessTarget}' and ended_at is null`);
  await db.query(`select public.remove_leader_team_membership('${team}', '${removable.rows[0].id}')`);
  await asRole("postgres");
  const preservedAgencyMember = await db.query(`
    select member.id is not null as agency_member_preserved,
      membership.ended_at is not null as membership_ended,
      exists(select 1 from public.leader_team_member_history history where history.member_id='${accessTarget}' and history.team_id='${team}' and history.action_type='removed') as history_recorded
    from public.agency_members member
    join public.leader_team_memberships membership on membership.member_id=member.id
    where member.id='${accessTarget}' and membership.id='${removable.rows[0].id}'
  `);
  assert.deepEqual(preservedAgencyMember.rows[0], { agency_member_preserved: true, membership_ended: true, history_recorded: true });
  await asRole("authenticated", leader);
  await assert.rejects(
    db.exec(`
      select public.save_leader_team_membership(
        '${otherTeam}', '${member}', 'Designer', 'Creative', 'Design work', 'active'
      );
    `),
    error => error.code === "P0001",
  );
});

test("agency-scoped Leader sees the active member directory and every actual team", async () => {
  await asRole("authenticated", agencyLeader);
  const directory = await db.query(`
    select public.get_leader_agency_member_directory('', 100, 0) as result
  `);
  assert.deepEqual(
    directory.rows[0].result.data.map(row => row.id).sort(),
    [leader, member, otherMember, agencyLeader, transferMember, superAdmin, accessTarget].sort(),
  );
  assert.deepEqual(
    Object.keys(directory.rows[0].result.data[0]).sort(),
    ["full_name", "id", "is_active", "job_title", "joined_at"],
  );
  const scope = await db.query(`
    select public.can_access_leader_team('${team}') as first_team,
      public.can_access_leader_team('${otherTeam}') as second_team,
      public.is_agency_scoped_leader() as agency_scope
  `);
  assert.deepEqual(scope.rows[0], { first_team: true, second_team: true, agency_scope: true });
  const teams = await db.query("select id from public.leader_teams order by id");
  assert.deepEqual(teams.rows.map(row => row.id), [team, otherTeam].sort());
  const announcements = await db.query("select id from public.announcements order by id");
  assert.equal(announcements.rows.length, 3);

  await asRole("authenticated", leader);
  const ordinaryLeaderMembers = await db.query("select id from public.agency_members order by id");
  assert.deepEqual(ordinaryLeaderMembers.rows.map(row => row.id), [leader]);
  await assert.rejects(
    db.query("select public.get_leader_agency_member_directory('', 25, 0)"),
    error => error.code === "P0001",
  );
  const otherTeamAccess = await db.query(
    `select public.can_access_leader_team('${otherTeam}') as allowed`,
  );
  assert.equal(otherTeamAccess.rows[0].allowed, false);
});

test("Super Admin can set explicit Leader scope without self-grant or removing the last admin", async () => {
  await asRole("authenticated", superAdmin);
  await db.query(`select public.set_leader_hub_access('${accessTarget}', 'leader', 'agency')`);
  const accessList = await db.query("select public.get_leader_hub_access_list() as result");
  const target = accessList.rows[0].result.find(row => row.memberId === accessTarget);
  assert.deepEqual({ accessRole: target.accessRole, accessScope: target.accessScope }, {
    accessRole: "leader",
    accessScope: "agency",
  });
  await assert.rejects(
    db.query(`select public.set_leader_hub_access('${superAdmin}', 'leader', 'agency')`),
    error => error.code === "P0001",
  );
  await asRole("authenticated", leader);
  await assert.rejects(
    db.query(`select public.set_leader_hub_access('${accessTarget}', 'leader', 'agency')`),
    error => error.code === "P0001",
  );
});

test("agency-scoped Leader can create teams and transfer memberships transactionally", async () => {
  await asRole("authenticated", agencyLeader);
  const created = await db.query(`
    select public.create_leader_team('New agency team', 'Created in the isolated test') as id
  `);
  const newTeam = created.rows[0].id;
  const transfer = await db.query(`
    select public.transfer_leader_team_membership(
      '${team}',
      (select id from public.leader_team_memberships where team_id = '${team}' and member_id = '${transferMember}'),
      '${newTeam}'
    ) as id
  `);
  await asRole("postgres");
  const state = await db.query(`
    select
      (select ended_at is not null from public.leader_team_memberships
       where team_id = '${team}' and member_id = '${transferMember}' and ended_at is not null limit 1) as old_ended,
      (select count(*)::int from public.leader_team_memberships
       where id = '${transfer.rows[0].id}' and team_id = '${newTeam}' and member_id = '${transferMember}' and ended_at is null) as new_active,
      (select count(*)::int from public.leader_team_member_history
       where member_id = '${transferMember}' and team_id in ('${team}', '${newTeam}')) as history_count
  `);
  assert.deepEqual(state.rows[0], { old_ended: true, new_active: 1, history_count: 2 });
  await asRole("authenticated", agencyLeader);
  await db.query(`select public.deactivate_leader_team('${newTeam}')`);
  await asRole("postgres");
  const deactivated = await db.query(`
    select team.status, membership.ended_at is null as membership_preserved
    from public.leader_teams team
    join public.leader_team_memberships membership on membership.team_id=team.id
    where team.id='${newTeam}' and membership.member_id='${transferMember}'
  `);
  assert.deepEqual(deactivated.rows[0], { status: "inactive", membership_preserved: true });
  await asRole("authenticated", agencyLeader);
  const inactiveRoster = await db.query(`select public.get_leader_team_members('${newTeam}', 100, 0) as result`);
  assert.equal(inactiveRoster.rows[0].result.data[0].member_id, transferMember);
  await asRole("authenticated", leader);
  await assert.rejects(db.query(`select public.get_leader_team_members('${newTeam}', 100, 0)`), error => error.code === "P0001");
  await asRole("authenticated", agencyLeader);
  await db.query(`select public.update_leader_team('${newTeam}', 'New agency team', 'Created in the isolated test', 'active')`);
});

test("agency-scoped Leader can draft and publish an agency announcement through the existing push queue", async () => {
  await asRole("authenticated", agencyLeader);
  const draft = await db.query(`
    select public.create_leader_announcement_draft(
      'Agency update', 'Agency-wide announcement body', 'important', 'high',
      jsonb_build_object('scope', 'all'), null
    ) as id
  `);
  assert.ok(draft.rows[0].id);
  agencyAnnouncementId = draft.rows[0].id;
  const edited = await db.query(`
    select public.update_leader_announcement_draft(
      '${agencyAnnouncementId}', 'Agency update revised', 'Agency-wide announcement body',
      'important', 'high', jsonb_build_object('scope', 'all'), null
    )
  `);
  assert.equal(edited.rows.length, 1);
  const published = await db.query(
    `select public.publish_leader_announcement('${agencyAnnouncementId}') as result`,
  );
  assert.equal(published.rows[0].result.status, "published");
  assert.equal(published.rows[0].result.recipients, 6);

  await asRole("postgres");
  const delivery = await db.query(`
    select
      (select count(*)::int from public.announcement_recipients where announcement_id = '${agencyAnnouncementId}') as recipients,
      (select count(*)::int from public.announcement_delivery_logs where announcement_id = '${agencyAnnouncementId}' and channel = 'in_app') as in_app,
      (select count(*)::int from public.announcement_delivery_logs where announcement_id = '${agencyAnnouncementId}' and channel = 'web_push') as push_logs,
      (select count(*)::int from public.push_notification_queue where source_key like 'announcement:${agencyAnnouncementId}:%') as queue_rows
  `);
  assert.deepEqual(delivery.rows[0], { recipients: 6, in_app: 6, push_logs: 6, queue_rows: 2 });

  await asRole("authenticated", leader);
  await assert.rejects(
    db.query(`select public.create_leader_announcement_draft(
      'Forbidden', 'No agency access', 'general', 'normal', jsonb_build_object('scope', 'all'), null
    )`),
    error => error.code === "P0001",
  );
});

test("agency overview aggregates actual teams, unique active members, and unassigned members", async () => {
  await asRole("authenticated", agencyLeader);
  const overview = await db.query("select public.get_leader_hub_overview(10) as result");
  assert.deepEqual(
    {
      activeTeams: overview.rows[0].result.activeTeams,
      inactiveTeams: overview.rows[0].result.inactiveTeams,
      activeMembers: overview.rows[0].result.activeMembers,
      membersWithoutTeam: overview.rows[0].result.membersWithoutTeam,
      publishedAnnouncements: overview.rows[0].result.publishedAnnouncements,
      scheduledAnnouncements: overview.rows[0].result.scheduledAnnouncements,
      evaluations: overview.rows[0].result.evaluations,
    },
    {
      activeTeams: 3,
      inactiveTeams: 0,
      activeMembers: 7,
      membersWithoutTeam: 4,
      publishedAnnouncements: 4,
      scheduledAnnouncements: 0,
      evaluations: 0,
    },
  );
});

test("team directory filters by leader and sorts by distinct active membership counts", async () => {
  await asRole("authenticated", agencyLeader);
  await db.query(`select public.create_leader_team_with_members(
    'Directory sort', '', null, array['${member}'::uuid, '${otherMember}'::uuid]
  )`);
  const sorted = await db.query(`
    select public.get_leader_team_management_directory('', null, 'members', 10, 0) as result
  `);
  assert.deepEqual(
    sorted.rows[0].result.data.slice(0, 2).map(row => [row.name, row.membershipCount]),
    [["Directory sort", 2], ["Alpha team", 1]],
  );
  const byLeader = await db.query(`
    select public.get_leader_team_management_directory('Leader fixture', null, 'name_asc', 10, 0) as result
  `);
  assert.deepEqual(byLeader.rows[0].result.data.map(row => row.id), [team]);
  const memberDirectory = await db.query(`
    select public.get_leader_team_management_members('', 'active', 'all', null, 100, 0) as result
  `);
  const leaderEligibility = new Map(memberDirectory.rows[0].result.data.map(row => [row.id, row.leaderEligible]));
  assert.equal(leaderEligibility.get(leader), true);
  assert.equal(leaderEligibility.get(member), false);
});

test("atomic team creation assigns active leaders and members with history and rejects unsafe input", async () => {
  await asRole("authenticated");
  await assert.rejects(db.query(`
    select public.create_leader_team_with_members('Unauthenticated', '', null, array[]::uuid[])
  `), error => error.message.includes("authentication_required"));
  await asRole("authenticated", agencyLeader);
  const created = await db.query(`
    select public.create_leader_team_with_members(
      'Strategy', 'Agency planning', '${leader}', array['${member}'::uuid, '${transferMember}'::uuid, '${member}'::uuid]
    ) as id
  `);
  const createdTeam = created.rows[0].id;
  await asRole("postgres");
  const data = await db.query(`
    select
      (select count(*)::int from public.leader_team_memberships where team_id='${createdTeam}' and status='active' and ended_at is null) as members,
      (select count(*)::int from public.leader_team_member_history where team_id='${createdTeam}' and action_type='added') as history,
      (select count(*)::int from public.leader_team_leaders where team_id='${createdTeam}' and member_id='${leader}') as leaders,
      (select count(*)::int from public.leader_audit_logs where team_id='${createdTeam}' and action='team_created') as audits
  `);
  assert.deepEqual(data.rows[0], { members: 3, history: 3, leaders: 1, audits: 1 });

  const teamCount = await db.query("select count(*)::int as count from public.leader_teams");
  await asRole("authenticated", agencyLeader);
  await assert.rejects(db.query(`
    select public.create_leader_team_with_members('Invalid leader', '', '${member}', array[]::uuid[])
  `), error => error.message.includes("active_leader_required"));
  await assert.rejects(db.query(`
    select public.set_leader_team_leader('${otherTeam}', '${leader}', true)
  `), error => error.message.includes("active_leader_required"));
  await db.query(`
    select public.save_leader_team_membership('${otherTeam}', '${leader}', '', '', '', 'active')
  `);
  await db.query(`select public.set_leader_team_leader('${otherTeam}', '${leader}', true)`);
  await db.query(`select public.set_leader_team_leader('${otherTeam}', '${leader}', false)`);
  await db.query(`
    select public.remove_leader_team_membership(
      '${otherTeam}',
      (select id from public.leader_team_memberships where team_id='${otherTeam}' and member_id='${leader}' and ended_at is null)
    )
  `);
  await asRole("authenticated", leader);
  await assert.rejects(db.query(`
    select public.create_leader_team_with_members('Forbidden', '', null, array[]::uuid[])
  `), error => error.code === "P0001");
  await asRole("authenticated", agencyLeader);
  await assert.rejects(db.query(`
    select public.create_leader_team_with_members('strategy', '', null, array[]::uuid[])
  `), error => error.code === "23505");
  await asRole("postgres");
  const after = await db.query("select count(*)::int as count from public.leader_teams");
  assert.equal(after.rows[0].count, teamCount.rows[0].count);
});

test("evaluation writes stay inside team scope and preserve an audit history", async () => {
  await asRole("authenticated", agencyLeader);
  const created = await db.query(`
    select public.create_leader_evaluation(
      '${team}', '${member}', date '2026-11-01', date '2026-11-07',
      '{"quality":4,"timeliness":3}'::jsonb, 'Observed delivery', 'Reliable follow-through',
      'Improve handoff notes', 'Review the next period', 'draft'
    ) as id
  `);
  const evaluationId = created.rows[0].id;
  await db.query(`
    select public.update_leader_evaluation(
      '${evaluationId}', date '2026-11-01', date '2026-11-07',
      '{"quality":4,"timeliness":3}'::jsonb, 'Observed delivery', 'Reliable follow-through',
      'Improve handoff notes', 'Review the next period', 'finalized'
    )
  `);
  await asRole("postgres");
  const evaluation = await db.query(`
    select evaluator_id, status, ratings from public.leader_evaluations where id = '${evaluationId}'
  `);
  assert.deepEqual(evaluation.rows[0], {
    evaluator_id: agencyLeader,
    status: "finalized",
    ratings: { quality: 4, timeliness: 3 },
  });
  const history = await db.query(`
    select count(*)::int as count from public.leader_audit_logs
    where resource_type = 'evaluation' and resource_id = '${evaluationId}'
  `);
  assert.equal(history.rows[0].count, 2);

  await asRole("authenticated", agencyLeader);
  const overview = await db.query("select public.get_leader_hub_overview(10) as result");
  assert.equal(overview.rows[0].result.evaluations, 1);

  await asRole("authenticated", leader);
  await assert.rejects(db.query(`
    select public.create_leader_evaluation(
      '${otherTeam}', '${otherMember}', date '2026-11-01', date '2026-11-07',
      '{}'::jsonb, '', '', '', '', 'draft'
    )
  `), error => error.code === "P0001");
});

test("evaluation validation rejects an end date before the start date", () => {
  const input = {
    teamId: team,
    memberId: member,
    periodStart: "2026-11-10",
    periodEnd: "2026-11-09",
    ratings: {},
    observations: "Catatan",
    strengths: "Kekuatan",
    improvementAreas: "Pengembangan",
    recommendations: "Tindak lanjut",
    status: "draft",
  };
  assert.equal(parseEvaluationInput(input), null);
  assert.notEqual(parseEvaluationInput({ ...input, periodEnd: "2026-11-10" }), null);
});

test("performance reports use actual weekly planner tasks and preserve unavailable state", async () => {
  await asRole("authenticated", agencyLeader);
  const performance = await db.query(`
    select public.get_leader_task_performance(date '2026-11-01', date '2026-11-07', '${member}') as result
  `);
  assert.equal(performance.rows[0].result.available, true);
  assert.equal(performance.rows[0].result.source, "weekly_work_planner");
  assert.deepEqual(performance.rows[0].result.byMember[0], {
    member_id: member,
    full_name: "Team member fixture",
    assigned_tasks: 2,
    completed_tasks: 1,
    current_open_tasks: 1,
  });
  assert.deepEqual(performance.rows[0].result.completionsByDate, [
    { date: "2026-11-03", completedTasks: 1 },
  ]);

  const unavailable = await db.query(`
    select public.get_leader_task_performance(date '2025-01-01', date '2025-01-07', '${otherMember}') as result
  `);
  assert.equal(unavailable.rows[0].result.available, false);
  assert.deepEqual(unavailable.rows[0].result.byMember, []);

  await asRole("authenticated", leader);
  await assert.rejects(db.query(`
    select public.get_leader_task_performance(date '2026-11-01', date '2026-11-07', null)
  `), error => error.code === "P0001");
});

test("performance dashboard filters tasks by agency scope, team, member, status, and local dates", async () => {
  await asRole("authenticated", agencyLeader);
  const result = await db.query(`
    select public.get_leader_performance_dashboard(
      date '2026-11-01', date '2026-11-07', '${member}', '${team}', null, '', 'name_asc', 25, 0
    ) as result
  `);
  const dashboard = result.rows[0].result;
  assert.deepEqual(dashboard.summary, { assignedTasks: 2, completedTasks: 1, inProgressTasks: 1 });
  assert.equal(dashboard.pagination.total, 1);
  assert.equal(dashboard.byMember[0].full_name, "Team member fixture");
  assert.equal(dashboard.byMember[0].teams.includes("Alpha team"), true);
  assert.equal(dashboard.byMember[0].assigned_tasks, 2);
  assert.equal(dashboard.byMember[0].completed_tasks, 1);
  assert.equal(dashboard.byMember[0].in_progress_tasks, 1);
  assert.equal(dashboard.byMember[0].completion_rate, 50);
  assert.equal(typeof dashboard.byMember[0].last_activity_at, "string");
  assert.equal(dashboard.byMember[0].member_id, member);
  assert.deepEqual(dashboard.completionsByDate, [{ date: "2026-11-03", completedTasks: 1 }]);
  assert.equal(dashboard.byMember[0].recent_tasks.length, 2);
  const performanceUi = await readFile(new URL("src/components/leader-hub-workspace.tsx", root), "utf8");
  assert.match(performanceUi, /<strong>\{String\(row\.full_name/);
  assert.doesNotMatch(performanceUi, /<td>\{String\(row\.member_id/);

  const onlyProgress = await db.query(`
    select public.get_leader_performance_dashboard(
      date '2026-11-01', date '2026-11-07', '${member}', '${team}', 'in_progress', '', 'name_asc', 25, 0
    ) as result
  `);
  assert.deepEqual(onlyProgress.rows[0].result.summary, { assignedTasks: 1, completedTasks: 0, inProgressTasks: 1 });

  const noTasksInRange = await db.query(`
    select public.get_leader_performance_dashboard(
      date '2025-01-01', date '2025-01-07', '${member}', '${team}', null, '', 'name_asc', 25, 0
    ) as result
  `);
  assert.equal(noTasksInRange.rows[0].result.summary.assignedTasks, 0);
  assert.equal(noTasksInRange.rows[0].result.byMember.length, 1);

  await asRole("postgres");
  await db.exec(`insert into public.work_tasks(id, workspace_id, assigned_to, status, created_at, completed_at) values
    ('${id(36)}', '${id(30)}', '${member}', 'done', '2026-11-01 10:00:00+00', '2026-11-07 16:59:00+00'),
    ('${id(37)}', '${id(30)}', '${member}', 'done', '2026-11-01 10:00:00+00', '2026-11-07 17:00:00+00')`);
  await asRole("authenticated", agencyLeader);
  const localBoundary = await db.query(`
    select public.get_leader_performance_dashboard(
      date '2026-11-07', date '2026-11-07', '${member}', '${team}', null, '', 'name_asc', 25, 0
    ) as result
  `);
  assert.deepEqual(localBoundary.rows[0].result.completionsByDate, [{ date: "2026-11-07", completedTasks: 1 }]);

  await asRole("authenticated");
  await assert.rejects(db.query(`
    select public.get_leader_performance_dashboard(
      date '2026-11-01', date '2026-11-07', null, null, null, '', 'name_asc', 25, 0
    )
  `), error => error.code === "P0001");
  await asRole("authenticated", leader);
  await assert.rejects(db.query(`
    select public.get_leader_performance_dashboard(
      date '2026-11-01', date '2026-11-07', null, null, null, '', 'name_asc', 25, 0
    )
  `), error => error.code === "P0001");
});

test("Team Member only sees announcements allowed by scope", async () => {
  await asRole("authenticated", member);
  const visible = await db.query("select id from public.announcements order by id");
  assert.deepEqual(visible.rows.map(row => row.id), [globalAnnouncement, agencyAnnouncementId].sort());
  await asRole("authenticated", otherMember);
  const ownVisible = await db.query("select id from public.announcements order by id");
  assert.deepEqual(
    ownVisible.rows.map(row => row.id),
    [globalAnnouncement, otherTeamAnnouncement, memberAnnouncement, agencyAnnouncementId].sort(),
  );
  await asRole("authenticated", member);
  const recipientRows = await db.query(`
    select announcement_id, user_id from public.announcement_recipients order by announcement_id
  `);
  assert.deepEqual(recipientRows.rows, [{ announcement_id: agencyAnnouncementId, user_id: member }]);
  const ownDelivery = await db.query(`
    select public.get_leader_announcement_delivery('${agencyAnnouncementId}', 25, 0) as result
  `);
  assert.equal(ownDelivery.rows[0].result.total, 2);
  assert.ok(ownDelivery.rows[0].result.data.every(row => row.user_id === member));
  await asRole("postgres");
  const grants = await db.query(`
    select
      has_table_privilege('authenticated', 'public.announcement_recipients', 'INSERT')
      or has_table_privilege('authenticated', 'public.announcement_recipients', 'UPDATE')
      or has_table_privilege('authenticated', 'public.announcement_recipients', 'DELETE')
      or has_table_privilege('authenticated', 'public.leader_team_memberships', 'INSERT')
      or has_table_privilege('authenticated', 'public.leader_team_memberships', 'UPDATE')
      or has_table_privilege('authenticated', 'public.leader_team_memberships', 'DELETE') as has_direct_write
  `);
  assert.equal(grants.rows[0].has_direct_write, false);
});

test("Leader can publish only to an assigned team and its member can read it", async () => {
  await asRole("postgres");
  await db.exec(`
    insert into public.announcements(
      id, title, content, author_id, publication_status, target
    ) values (
      '${manualAnnouncement}', 'Team update', 'A team-only update',
      '${leader}', 'draft',
      jsonb_build_object('scope','teams','team_ids',jsonb_build_array('${team}'))
    );
  `);
  await asRole("authenticated", leader);
  const published = await db.query(
    `select public.publish_leader_announcement('${manualAnnouncement}') as result`,
  );
  assert.equal(published.rows[0].result.status, "published");
  await asRole("authenticated", member);
  const visible = await db.query(
    `select id from public.announcements where id = '${manualAnnouncement}'`,
  );
  assert.equal(visible.rows.length, 1);
  const recipients = await db.query(
    `select user_id from public.announcement_recipients
     where announcement_id = '${manualAnnouncement}'`,
  );
  assert.deepEqual(recipients.rows.map(row => row.user_id), [member]);
});

test("team-scoped Leader publishes a two-member draft through the internal RPC", async () => {
  const announcementId = id(85);
  const testTeam = id(86);
  const recipients = [id(87), id(88)];
  await asRole("postgres");
  await db.exec(`
    insert into public.agency_members(id, full_name)
    values ${recipients.map((recipient, index) => `('${recipient}', 'Team audience member ${index + 1}')`).join(",")};
    insert into public.leader_teams(id, name)
    values ('${testTeam}', 'Publication regression team');
    insert into public.leader_team_leaders(team_id, member_id)
    values ('${testTeam}', '${leader}');
    insert into public.leader_team_memberships(team_id, member_id, created_by)
    values ${recipients.map(recipient => `('${testTeam}', '${recipient}', '${leader}')`).join(",")};
    insert into public.notification_preferences(member_id)
    values ${recipients.map(recipient => `('${recipient}')`).join(",")};
    insert into public.announcements(
      id, title, content, author_id, publication_status, target
    ) values (
      '${announcementId}', 'Team audience update', 'A two-member team announcement',
      '${leader}', 'draft',
      jsonb_build_object('scope', 'teams', 'team_ids', jsonb_build_array('${testTeam}'))
    );
  `);
  await asRole("authenticated", leader);

  const published = await db.query(
    `select public.publish_leader_announcement('${announcementId}') as result`,
  );
  assert.deepEqual(published.rows[0].result, {
    status: "published",
    announcement_id: announcementId,
    recipients: 2,
  });
  const retry = await db.query(
    `select public.publish_leader_announcement('${announcementId}') as result`,
  );
  assert.deepEqual(retry.rows[0].result, {
    status: "already_published",
    announcement_id: announcementId,
  });

  await asRole("postgres");
  const delivery = await db.query(`
    select announcement.publication_status,
      (select count(*)::int from public.announcement_recipients recipient
       where recipient.announcement_id = announcement.id) as recipients,
      (select count(*)::int from public.announcement_delivery_logs log
       where log.announcement_id = announcement.id and log.channel = 'in_app') as in_app,
      (select count(*)::int from public.announcement_delivery_logs log
       where log.announcement_id = announcement.id and log.channel = 'web_push') as web_push,
      (select count(*)::int from public.push_notification_queue queue
       where queue.source_key like 'announcement:${announcementId}:%') as queued
    from public.announcements announcement where announcement.id = '${announcementId}'
  `);
  assert.deepEqual(delivery.rows[0], {
    publication_status: "published",
    recipients: 2,
    in_app: 2,
    web_push: 2,
    queued: 2,
  });
  await db.exec(`
    update public.agency_members
    set is_active = false
    where id in (${recipients.map(recipient => `'${recipient}'`).join(",")});
    update public.leader_teams set status = 'inactive' where id = '${testTeam}';
  `);
});

test("agency Leader publishes a two-member draft once and records both delivery channels", async () => {
  const announcementId = id(29);
  await asRole("postgres");
  await db.exec(`
    insert into public.announcements(
      id, title, content, author_id, publication_status, target
    ) values (
      '${announcementId}', 'Two-member update', 'A targeted announcement',
      '${agencyLeader}', 'draft',
      jsonb_build_object('scope', 'members', 'member_ids', jsonb_build_array('${member}', '${otherMember}'))
    );
  `);
  await asRole("authenticated", agencyLeader);

  const published = await db.query(
    `select public.publish_leader_announcement('${announcementId}') as result`,
  );
  assert.deepEqual(published.rows[0].result, {
    status: "published",
    announcement_id: announcementId,
    recipients: 2,
  });
  const retry = await db.query(
    `select public.publish_leader_announcement('${announcementId}') as result`,
  );
  assert.deepEqual(retry.rows[0].result, {
    status: "already_published",
    announcement_id: announcementId,
  });

  await asRole("postgres");
  const delivery = await db.query(`
    select announcement.publication_status,
      (select count(*)::int from public.announcement_recipients recipient
       where recipient.announcement_id = announcement.id) as recipients,
      (select count(*)::int from public.announcement_delivery_logs log
       where log.announcement_id = announcement.id and log.channel = 'in_app') as in_app,
      (select count(*)::int from public.announcement_delivery_logs log
       where log.announcement_id = announcement.id and log.channel = 'web_push') as web_push,
      (select count(*)::int from public.push_notification_queue queue
       where queue.source_key like 'announcement:${announcementId}:%') as queued,
      (select count(*)::int from public.leader_audit_logs log
       where log.resource_id = announcement.id and log.action = 'announcement_published') as audit_entries
    from public.announcements announcement where announcement.id = '${announcementId}'
  `);
  assert.deepEqual(delivery.rows[0], {
    publication_status: "published",
    recipients: 2,
    in_app: 2,
    web_push: 2,
    queued: 2,
    audit_entries: 1,
  });
});

test("agency Leader publishes to a larger audience and enqueues each recipient once", async () => {
  const announcementId = id(84);
  const recipients = [id(80), id(81), id(82), id(83)];
  await asRole("postgres");
  await db.exec(`
    insert into public.agency_members(id, full_name)
    values ${recipients.map((recipient, index) => `('${recipient}', 'Audience member ${index + 1}')`).join(",")};
    insert into public.notification_preferences(member_id)
    values ${recipients.map(recipient => `('${recipient}')`).join(",")};
    insert into public.announcements(
      id, title, content, author_id, publication_status, target
    ) values (
      '${announcementId}', 'Larger audience update', 'A targeted announcement',
      '${agencyLeader}', 'draft',
      jsonb_build_object('scope', 'members', 'member_ids', '${JSON.stringify(recipients)}'::jsonb)
    );
  `);
  await asRole("authenticated", agencyLeader);

  const published = await db.query(
    `select public.publish_leader_announcement('${announcementId}') as result`,
  );
  assert.deepEqual(published.rows[0].result, {
    status: "published",
    announcement_id: announcementId,
    recipients: recipients.length,
  });

  await asRole("postgres");
  const delivery = await db.query(`
    select
      (select count(*)::int from public.announcement_recipients
       where announcement_id = '${announcementId}') as recipients,
      (select count(*)::int from public.announcement_delivery_logs
       where announcement_id = '${announcementId}' and channel = 'in_app') as in_app,
      (select count(*)::int from public.announcement_delivery_logs
       where announcement_id = '${announcementId}' and channel = 'web_push') as web_push,
      (select count(*)::int from public.push_notification_queue
       where source_key like 'announcement:${announcementId}:%') as queued
  `);
  assert.deepEqual(delivery.rows[0], {
    recipients: recipients.length,
    in_app: recipients.length,
    web_push: recipients.length,
    queued: recipients.length,
  });
  await db.exec(`
    update public.agency_members
    set is_active = false
    where id in (${recipients.map(recipient => `'${recipient}'`).join(",")});
  `);
});

test("members without Leader Hub access cannot publish a draft", async () => {
  const announcementId = id(33);
  await asRole("postgres");
  await db.exec(`
    insert into public.announcements(
      id, title, content, author_id, publication_status, target
    ) values (
      '${announcementId}', 'Restricted draft', 'Only a Leader can publish this',
      '${agencyLeader}', 'draft',
      jsonb_build_object('scope', 'members', 'member_ids', jsonb_build_array('${otherMember}'))
    );
  `);
  await asRole("authenticated", member);
  await assert.rejects(
    db.query(`select public.publish_leader_announcement('${announcementId}')`),
    error => error.message.includes("leader_hub_access_required"),
  );

  await asRole("postgres");
  const state = await db.query(`
    select announcement.publication_status,
      (select count(*)::int from public.announcement_recipients recipient
       where recipient.announcement_id = announcement.id) as recipients
    from public.announcements announcement where announcement.id = '${announcementId}'
  `);
  assert.deepEqual(state.rows[0], { publication_status: "draft", recipients: 0 });
});

test("Only the active recipient can mark a published announcement as read", async () => {
  await asRole("authenticated", member);
  const marked = await db.query(
    `select public.mark_leader_announcement_read('${manualAnnouncement}') as read_at`,
  );
  assert.ok(marked.rows[0].read_at);
  await asRole("authenticated", otherMember);
  await assert.rejects(
    db.exec(`select public.mark_leader_announcement_read('${manualAnnouncement}')`),
    error => error.code === "P0001",
  );
});

test("Service worker publishes a due announcement once using the existing push queue", async () => {
  await asRole("postgres");
  await db.exec(`
    insert into public.announcements(
      id, title, content, author_id, publication_status, scheduled_at, target
    ) values (
      '${scheduledAnnouncement}', 'Scheduled update', 'Due team update',
      '${leader}', 'scheduled', now() - interval '1 minute',
      jsonb_build_object('scope','teams','team_ids',jsonb_build_array('${team}'))
    );
  `);
  await asRole("service_role");
  const first = await db.query("select public.publish_due_leader_announcements(50) as count");
  const second = await db.query("select public.publish_due_leader_announcements(50) as count");
  assert.equal(first.rows[0].count, 1);
  assert.equal(second.rows[0].count, 0);
  await asRole("postgres");
  const state = await db.query(`
    select announcement.publication_status,
      (select count(*)::int from public.announcement_recipients recipient
       where recipient.announcement_id = announcement.id) as recipients,
      (select count(*)::int from public.announcement_delivery_logs log
       where log.announcement_id = announcement.id and log.channel = 'in_app') as in_app_logs,
      (select count(*)::int from public.push_notification_queue queue
       where queue.source_key = 'announcement:' || announcement.id::text || ':' || '${member}') as push_rows,
      (select count(*)::int from public.announcement_delivery_logs log
       where log.announcement_id = announcement.id and log.channel = 'web_push') as push_logs,
      (select count(*)::int from public.announcement_delivery_logs log
       where log.announcement_id = announcement.id and log.channel = 'web_push'
         and log.push_queue_id is not null) as linked_push_logs
    from public.announcements announcement
    where announcement.id = '${scheduledAnnouncement}'
  `);
  assert.deepEqual(state.rows[0], {
    publication_status: "published",
    recipients: 1,
    in_app_logs: 1,
    push_rows: 1,
    push_logs: 1,
    linked_push_logs: 1,
  });
  await db.exec(`
    update public.push_notification_queue
    set status = 'delivered'
    where source_key = 'announcement:${scheduledAnnouncement}:${member}';
  `);
  const deliveryLog = await db.query(`
    select delivery_status from public.announcement_delivery_logs
    where announcement_id = '${scheduledAnnouncement}' and channel = 'web_push'
  `);
  assert.equal(deliveryLog.rows[0].delivery_status, "delivered");
  const rls = await db.query(`
    select bool_and(relrowsecurity) as enabled
    from pg_class
    where oid in (
      'public.announcements'::regclass,
      'public.announcement_recipients'::regclass,
      'public.announcement_delivery_logs'::regclass
    )
  `);
  assert.equal(rls.rows[0].enabled, true);
});

test("scheduled worker can publish an agency-scoped Leader announcement without impersonation", async () => {
  await asRole("postgres");
  await db.exec(`
    insert into public.announcements(
      id, title, content, author_id, publication_status, scheduled_at, target
    ) values (
      '${agencyScheduledAnnouncement}', 'Scheduled agency update', 'Agency scheduled body',
      '${agencyLeader}', 'scheduled', now() - interval '1 minute', jsonb_build_object('scope', 'all')
    );
  `);
  await asRole("service_role");
  const processed = await db.query("select public.publish_due_leader_announcements(50) as count");
  await asRole("postgres");
  const workerErrors = await db.query(`
    select metadata from public.leader_audit_logs
    where resource_id = '${agencyScheduledAnnouncement}' and action = 'scheduled_announcement_publish_failed'
  `);
  assert.equal(processed.rows[0].count, 1, JSON.stringify(workerErrors.rows));
  const state = await db.query(`
    select announcement.publication_status,
      (select count(*)::int from public.announcement_recipients recipient
       where recipient.announcement_id = announcement.id) as recipients,
      (select count(*)::int from public.leader_audit_logs log
       where log.resource_id = announcement.id and log.action = 'announcement_published'
         and log.actor_id is null) as system_attributed
    from public.announcements announcement where announcement.id = '${agencyScheduledAnnouncement}'
  `);
  assert.deepEqual(state.rows[0], { publication_status: "published", recipients: 6, system_attributed: 1 });
});

test("announcements without active recipients cannot be scheduled or published", async () => {
  await asRole("postgres");
  await db.query(`
    insert into public.leader_teams(id, name, status)
    values ('${emptyAudienceTeam}', 'Empty audience team', 'active')
  `);
  await asRole("authenticated", agencyLeader);

  const target = `jsonb_build_object('scope', 'teams', 'team_ids', jsonb_build_array('${emptyAudienceTeam}'))`;
  const scheduledDraft = await db.query(`
    select public.create_leader_announcement_draft(
      'Empty scheduled audience', 'No active recipients', 'general', 'normal', ${target}, null
    ) as id
  `);
  const scheduledId = scheduledDraft.rows[0].id;
  await assert.rejects(
    db.query(`select public.schedule_leader_announcement('${scheduledId}', now() + interval '1 day')`),
    error => error.message.includes("announcement_no_active_recipients"),
  );

  const publishDraft = await db.query(`
    select public.create_leader_announcement_draft(
      'Empty publish audience', 'No active recipients', 'general', 'normal', ${target}, null
    ) as id
  `);
  const publishId = publishDraft.rows[0].id;
  await assert.rejects(
    db.query(`select public.publish_leader_announcement('${publishId}')`),
    error => error.message.includes("announcement_no_active_recipients"),
  );

  await asRole("postgres");
  const states = await db.query(`
    select announcement.publication_status,
      count(recipient.id)::int as recipients
    from public.announcements announcement
    left join public.announcement_recipients recipient
      on recipient.announcement_id = announcement.id
    where announcement.id in ('${scheduledId}', '${publishId}')
    group by announcement.id, announcement.publication_status
    order by announcement.id
  `);
  assert.deepEqual(states.rows, [
    { publication_status: "draft", recipients: 0 },
    { publication_status: "draft", recipients: 0 },
  ]);
});

test("the author alone does not count as an active announcement recipient", async () => {
  await asRole("postgres");
  await db.query(`
    insert into public.leader_teams(id, name, status)
    values ('${authorOnlyTeam}', 'Author only audience team', 'active')
  `);
  await db.query(`
    insert into public.leader_team_memberships(team_id, member_id, created_by)
    values ('${authorOnlyTeam}', '${agencyLeader}', '${agencyLeader}')
  `);
  await asRole("authenticated", agencyLeader);

  const targets = [
    `jsonb_build_object('scope', 'teams', 'team_ids', jsonb_build_array('${authorOnlyTeam}'))`,
    `jsonb_build_object('scope', 'members', 'member_ids', jsonb_build_array('${agencyLeader}'))`,
  ];
  for (const [index, target] of targets.entries()) {
    const draft = await db.query(`
      select public.create_leader_announcement_draft(
        'Author only target ${index}', 'The author is not a recipient',
        'general', 'normal', ${target}, null
      ) as id
    `);
    await assert.rejects(
      db.query(`select public.schedule_leader_announcement('${draft.rows[0].id}', now() + interval '1 day')`),
      error => error.message.includes("announcement_no_active_recipients"),
    );
    const publishDraft = await db.query(`
      select public.create_leader_announcement_draft(
        'Author only publish target ${index}', 'The author is not a recipient',
        'general', 'normal', ${target}, null
      ) as id
    `);
    await assert.rejects(
      db.query(`select public.publish_leader_announcement('${publishDraft.rows[0].id}')`),
      error => error.message.includes("announcement_no_active_recipients"),
    );
  }
});
