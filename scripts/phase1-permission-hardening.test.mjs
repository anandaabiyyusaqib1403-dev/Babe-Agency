import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migrationPath = new URL("../supabase/migrations/20261114191600_phase1_permission_hardening.sql", import.meta.url);
const ownerMigrationPath = new URL("../supabase/migrations/20261110000000_workspace_access_managers.sql", import.meta.url);
const assertionsPath = new URL("../supabase/tests/phase1_permission_hardening.sql", import.meta.url);
const migrationsDirectory = new URL("../supabase/migrations/", import.meta.url);

function extractFunction(sql, name) {
  const start = sql.indexOf(`create or replace function public.${name}(`);
  assert.notEqual(start, -1, `Missing function ${name}`);
  const bodyStart = sql.indexOf("as $$", start);
  assert.notEqual(bodyStart, -1, `Missing function body for ${name}`);
  const end = sql.indexOf("$$;", bodyStart + 5);
  assert.notEqual(end, -1, `Missing function terminator for ${name}`);
  return sql.slice(start, end + 3);
}

test("permission and membership regression SQL passes in isolated PostgreSQL", async () => {
  const [migration, ownerMigration, assertions, migrationFiles] = await Promise.all([
    readFile(migrationPath, "utf8"),
    readFile(ownerMigrationPath, "utf8"),
    readFile(assertionsPath, "utf8"),
    readdir(migrationsDirectory),
  ]);
  const allMigrations = (await Promise.all(
    migrationFiles.filter((file) => file.endsWith(".sql")).map((file) => readFile(new URL(file, migrationsDirectory), "utf8")),
  )).join("\n");
  const deleteTargets = migration.match(/foreach table_name in array array\[\s*'agency_members'([\s\S]*?)\]\s*loop\s*if to_regclass\('public\.' \|\| table_name\) is not null then/);
  assert.ok(deleteTargets, "Missing guarded operational DELETE revocation list");
  const protectedTables = [...deleteTargets[0].matchAll(/'([a-z0-9_]+)'/g)].map((match) => match[1]);
  assert.equal(new Set(protectedTables).size, protectedTables.length, "Duplicate table in DELETE revocation list");
  const database = new PGlite();

  try {
    await database.exec(`
      create role authenticated;
      create role anon;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      create table public.agency_members (
        id uuid primary key,
        role text not null,
        is_active boolean not null,
        can_manage_members boolean not null default false
      );
      create table public.agency_settings (
        is_singleton boolean primary key,
        access_manager_member_id uuid
      );
      create function public.is_active_agency_member() returns boolean language sql stable as $$
        select exists (
          select 1 from public.agency_members
          where id = (select auth.uid()) and is_active
        )
      $$;
      create table public.workspace_operational_permission_grants (
        id uuid primary key default gen_random_uuid(),
        member_id uuid not null,
        capability text not null,
        granted_by uuid not null,
        granted_at timestamptz not null default now(),
        grant_reason text not null,
        revoked_at timestamptz,
        revoked_by uuid,
        revoke_reason text
      );
      create unique index workspace_operational_permission_grants_active_uidx
        on public.workspace_operational_permission_grants(member_id, capability)
        where revoked_at is null;
      create table public.workspace_operation_audit_events (
        id uuid primary key default gen_random_uuid(),
        actor_id uuid not null,
        action text not null,
        entity_type text not null,
        entity_id uuid not null,
        occurred_at timestamptz not null default now(),
        reason text not null,
        details jsonb not null default '{}'::jsonb
      );
      create table public.social_reports (
        id uuid primary key,
        client_id uuid not null,
        latest_version integer not null
      );
      create table public.performances (
        id uuid primary key,
        client_id uuid not null,
        content_schedule_id uuid not null
      );
      create table public.content_schedules (
        id uuid primary key,
        client_id uuid not null,
        publication_status text not null,
        published_at timestamptz,
        platform text not null
      );
      create table public.social_report_items (
        id uuid primary key default gen_random_uuid(),
        social_report_id uuid not null,
        client_id uuid not null,
        performance_id uuid not null,
        content_schedule_id uuid not null
      );
      insert into public.agency_members(id, role, is_active, can_manage_members) values
        ('10000000-0000-0000-0000-000000000001', 'owner', true, true),
        ('20000000-0000-0000-0000-000000000001', 'admin', true, true),
        ('20000000-0000-0000-0000-000000000002', 'admin', true, true),
        ('20000000-0000-0000-0000-000000000003', 'admin', false, true),
        ('30000000-0000-0000-0000-000000000001', 'member', true, false);
      insert into public.agency_settings(is_singleton, access_manager_member_id)
        values (true, '20000000-0000-0000-0000-000000000001');
      insert into public.workspace_operational_permission_grants(
        member_id, capability, granted_by, grant_reason
      ) values
        ('20000000-0000-0000-0000-000000000002', 'operational.archive.manage',
         '10000000-0000-0000-0000-000000000001', 'Approved grant'),
        ('20000000-0000-0000-0000-000000000003', 'operational.archive.manage',
         '10000000-0000-0000-0000-000000000001', 'Inactive account test'),
        ('30000000-0000-0000-0000-000000000001', 'operational.archive.manage',
         '10000000-0000-0000-0000-000000000001', 'Wrong role test');
    `);

    await database.exec(extractFunction(ownerMigration, "can_manage_agency_members"));
    for (const name of [
      "has_workspace_operational_permission",
      "can_manage_operational_archives",
      "grant_workspace_operational_permission",
      "revoke_workspace_operational_permission",
      "enforce_agency_member_role",
      "guard_workspace_admin_role_assignment",
      "replace_social_report_items",
      "audit_workspace_sensitive_change",
    ]) {
      await database.exec(extractFunction(migration, name));
    }

    await database.exec(`
      create trigger agency_members_admin_role_assignment_guard
        before insert or update on public.agency_members
        for each row execute function public.guard_workspace_admin_role_assignment();
      create trigger agency_members_role_guard_insert
        before insert on public.agency_members
        for each row execute function public.enforce_agency_member_role();
      create trigger agency_members_role_guard_update
        before update of role, can_manage_members, is_active on public.agency_members
        for each row execute function public.enforce_agency_member_role();
      create trigger agency_members_role_guard_delete
        before delete on public.agency_members
        for each row execute function public.enforce_agency_member_role();
      create trigger workspace_operational_permission_grants_audit
        after insert or update on public.workspace_operational_permission_grants
        for each row execute function public.audit_workspace_sensitive_change();
    `);

    await database.exec(assertions);
    for (const table of protectedTables) {
      await database.exec(`
        create table if not exists public."${table}" (id uuid);
        grant delete on public."${table}" to public, anon, authenticated;
      `);
    }
    await database.exec(`
      do $$
      declare table_name text;
      begin
        foreach table_name in array array[${protectedTables.map((table) => `'${table}'`).join(",")}] loop
          if to_regclass('public.' || table_name) is not null then
            execute format('revoke delete on table public.%I from public, anon, authenticated', table_name);
          end if;
        end loop;
      end;
      $$;
    `);
    for (const actor of ["Member", "Admin", "Owner", "non-member", "unauthenticated"]) {
      const role = actor === "unauthenticated" ? "anon" : "authenticated";
      const { rows } = await database.query(
        "select table_name, has_table_privilege($1, 'public.' || table_name, 'DELETE') as allowed from unnest($2::text[]) as target(table_name)",
        [role, protectedTables],
      );
      assert.deepEqual(rows.filter((row) => row.allowed), [], `${actor} retains direct DELETE`);
    }
    const financePermissionHelper = extractFunction(migration, "has_workspace_finance_permission");
    assert.match(financePermissionHelper, /if to_regclass\('public\.finance_permission_grants'\) is null then[\s\S]*?execute\s+'select exists/);
    assert.doesNotMatch(allMigrations, /create table(?: if not exists)? public\.(?:finance_permission_grants|finance_report_export_logs)\b/i);
    assert.match(migration, /if to_regclass\('public\.' \|\| table_name\) is not null then[\s\S]*?revoke delete on table public\./);
    assert.match(migration, /'finance_report_export_logs'/);
    assert.doesNotMatch(ownerMigration + migration, /single_active_workspace_owner_required|workspace_access_manager_migration_requires_owner_reconciliation/);
    for (const table of ["clients", "content_team_members", "social_report_items", "work_task_collaborators", "invoice_items", "invoice_payments"]) {
      assert.ok(protectedTables.includes(table), `Missing DELETE revocation for ${table}`);
    }
    assert.match(migration, /alter function public\.save_content_production\([\s\S]*?security definer/);
    assert.match(migration, /alter function public\.replace_work_task_collaborators\([\s\S]*?security definer/);
    assert.match(migration, /alter function public\.set_work_task_assignee\([\s\S]*?security definer/);
    assert.match(migration, /alter function public\.save_scheduled_work_task\([\s\S]*?security definer/);
    assert.match(migration, /create or replace function public\.replace_social_report_items\([\s\S]*?security definer[\s\S]*?latest_version = 0/);
  } finally {
    await database.close();
  }
});
