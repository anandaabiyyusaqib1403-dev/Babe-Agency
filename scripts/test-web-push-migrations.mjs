import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const schemaPath = new URL("../supabase/migrations/20261111180000_web_push_standalone_schema.sql", import.meta.url);
const rpcPath = new URL("../supabase/migrations/20261111180100_web_push_rpc_security.sql", import.meta.url);
const settingsPath = new URL("../supabase/migrations/20261109010000_settings_preferences.sql", import.meta.url);
const webPushPath = new URL("../supabase/migrations/20261109221312_web_push_notifications.sql", import.meta.url);
const receiptsPath = new URL("../supabase/migrations/20261109221600_web_push_delivery_receipts.sql", import.meta.url);
const permissionsPath = new URL("../supabase/migrations/20261111100000_web_push_permissions.sql", import.meta.url);
const schemaSql = await readFile(schemaPath, "utf8");
const rpcSql = await readFile(rpcPath, "utf8");
const settingsSql = await readFile(settingsPath, "utf8");
const webPushSql = await readFile(webPushPath, "utf8");
const receiptsSql = await readFile(receiptsPath, "utf8");
const permissionsSql = await readFile(permissionsPath, "utf8");
const member = "00000000-0000-4000-8000-000000000001";
const inactiveMember = "00000000-0000-4000-8000-000000000002";

async function setup() {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    grant usage on schema auth to authenticated;
    grant execute on function auth.uid() to authenticated;
    create table public.agency_members (
      id uuid primary key,
      is_active boolean not null default true
    );
    create table public.agency_settings (id uuid primary key);
    create table public.agency_billing_profiles (member_id uuid);
    create table public.notifications (
      id uuid primary key default gen_random_uuid(),
      recipient_user_id uuid,
      notification_type text,
      reference_type text,
      title text,
      message text
    );
    create table public.work_task_notifications (
      id uuid primary key default gen_random_uuid(),
      recipient_id uuid,
      notification_type text,
      title text,
      message text
    );
    create function public.is_active_agency_member() returns boolean
    language sql stable security definer set search_path = '' as $$
      select exists (
        select 1 from public.agency_members m
        where m.id = (select auth.uid()) and m.is_active
      )
    $$;
    grant execute on function public.is_active_agency_member() to authenticated;
    create function public.set_updated_at() returns trigger
    language plpgsql set search_path = '' as $$
    begin new.updated_at = now(); return new; end;
    $$;
    insert into public.agency_members(id, is_active) values
      ('${member}', true), ('${inactiveMember}', false);
  `);
  await db.exec(settingsSql);
  await db.exec(webPushSql);
  await db.exec(receiptsSql);
  await db.exec(permissionsSql);
  await db.exec(schemaSql);
  await db.exec(rpcSql);
  return db;
}

async function withRole(db, role, memberId) {
  await db.exec("reset role");
  await db.exec(`set role ${role}`);
  if (memberId) {
    await db.exec(`set request.jwt.claim.sub = '${memberId}'`);
  }
}

test("incremental migrations install after the existing Web Push chain", async () => {
  const db = await setup();
  const { rows } = await db.query(`
    select to_regclass('public.push_subscriptions') is not null as subscriptions,
           to_regclass('public.push_notification_queue') is not null as queue,
           to_regclass('public.push_delivery_attempts') is not null as attempts,
           to_regclass('public.notifications') is null as no_notification_dependency,
           to_regclass('public.work_task_notifications') is null as no_planner_dependency
  `);
  assert.deepEqual(rows[0], {
    subscriptions: true,
    queue: true,
    attempts: true,
    no_notification_dependency: false,
    no_planner_dependency: false,
  });
  const { rows: triggers } = await db.query(`
    select count(*)::int as count from pg_trigger
    where not tgisinternal and tgrelid in (
      'public.push_subscriptions'::regclass,
      'public.notification_preferences'::regclass,
      'public.user_preferences'::regclass
    )
  `);
  assert.equal(triggers[0].count, 3);
  await db.close();
});

test("enqueue validates payload and recipient, and is idempotent by source key", async () => {
  const db = await setup();
  await db.exec(`
    insert into public.notification_preferences(member_id, push_enabled)
    values ('${member}', true);
  `);
  await withRole(db, "service_role");
  const enqueue = `select public.enqueue_web_push($1,$2,$3,$4,$5,$6,$7)`;
  const payload = ["same-key", member, "system", "normal", "Test", "Body", "/settings"];
  await db.query(enqueue, payload);
  await db.query(enqueue, payload);
  const { rows } = await db.query("select count(*)::int as count from public.push_notification_queue");
  assert.equal(rows[0].count, 1, JSON.stringify({
    queue: (await db.query("select * from public.push_notification_queue")).rows,
  }));
  await assert.rejects(
    db.query(enqueue, ["bad-url", member, "system", "normal", "Test", "Body", "//evil.example"]),
    /invalid_push_notification_payload/,
  );
  await assert.rejects(
    db.query(enqueue, ["inactive", inactiveMember, "system", "normal", "Test", "Body", "/settings"]),
    /active_push_recipient_required/,
  );
  await db.close();
});

test("disabled preferences skip enqueue without creating a queue row", async () => {
  const db = await setup();
  await db.exec(`
    insert into public.notification_preferences(member_id, push_enabled, category_system)
    values ('${member}', true, false);
  `);
  await withRole(db, "service_role");
  await db.query(
    "select public.enqueue_web_push($1,$2,$3,$4,$5,$6,$7)",
    ["disabled", member, "system", "normal", "Test", "Body", "/settings"],
  );
  const { rows } = await db.query("select count(*)::int as count from public.push_notification_queue");
  assert.equal(rows[0].count, 0);
  await db.close();
});

test("claim uses bounded batches, leases rows, and exhausts abandoned attempts", async () => {
  const db = await setup();
  await db.exec(`
    insert into public.notification_preferences(member_id, push_enabled)
    values ('${member}', true);
  `);
  await withRole(db, "service_role");
  for (const sourceKey of ["first", "second", "third"]) {
    await db.query(
      "select public.enqueue_web_push($1,$2,'system','normal','Test','Body','/settings')",
      [sourceKey, member],
    );
  }
  const firstClaim = await db.query("select id, attempt_count from public.claim_due_web_push(2)");
  assert.equal(firstClaim.rows.length, 2);
  assert.ok(firstClaim.rows.every(row => row.attempt_count === 1));
  const nextClaim = await db.query("select id from public.claim_due_web_push(1000)");
  assert.equal(nextClaim.rows.length, 1);
  const noDue = await db.query("select id from public.claim_due_web_push(30)");
  assert.equal(noDue.rows.length, 0);

  await db.exec(`
    update public.push_notification_queue
    set status='sending', attempt_count=5, locked_until=now()-interval '1 second'
    where id='${firstClaim.rows[0].id}';
  `);
  const afterExhaustion = await db.query("select id from public.claim_due_web_push(30)");
  assert.equal(afterExhaustion.rows.length, 0);
  const { rows: failedRows } = await db.query(
    "select status from public.push_notification_queue where id=$1",
    [firstClaim.rows[0].id],
  );
  assert.equal(failedRows[0].status, "failed");
  await db.close();
});

test("function ACLs and member RLS restrict queue access", async () => {
  const db = await setup();
  await db.exec(`
    insert into public.notification_preferences(member_id, push_enabled)
    values ('${member}', true);
  `);
  await withRole(db, "service_role");
  await db.query(
    "select public.enqueue_web_push($1,$2,'system','normal','Test','Body','/settings')",
    ["rls-row", member],
  );
  const { rows: grants } = await db.query(`
    select has_function_privilege('anon',
             'public.enqueue_web_push(text,uuid,text,text,text,text,text)','execute') as anon_enqueue,
           has_function_privilege('authenticated',
             'public.claim_due_web_push(integer)','execute') as authenticated_claim,
           has_function_privilege('service_role',
             'public.claim_due_web_push(integer)','execute') as service_claim
  `);
  assert.deepEqual(grants[0], {
    anon_enqueue: false,
    authenticated_claim: false,
    service_claim: true,
  });

  await withRole(db, "authenticated", member);
  const ownQueue = await db.query("select count(*)::int as count from public.push_notification_queue");
  assert.equal(ownQueue.rows[0].count, 1);
  await db.query(
    `insert into public.push_subscriptions(member_id, endpoint, p256dh, auth)
     values ($1, 'https://push.example.test/subscription/1', repeat('p', 65), repeat('a', 16))`,
    [member],
  );
  const ownSubscription = await db.query("select count(*)::int as count from public.push_subscriptions");
  assert.equal(ownSubscription.rows[0].count, 1);
  await assert.rejects(
    db.query(
      `insert into public.push_subscriptions(member_id, endpoint, p256dh, auth)
       values ($1, 'https://push.example.test/subscription/2', repeat('p', 65), repeat('a', 16))`,
      [inactiveMember],
    ),
    /row-level security policy/,
  );
  await assert.rejects(
    db.query("update public.push_notification_queue set status='failed'"),
    /permission denied/,
  );
  await withRole(db, "anon");
  await assert.rejects(
    db.query("select * from public.push_notification_queue"),
    /permission denied/,
  );
  await db.close();
});

test("incremental schema migration rejects missing Web Push prerequisites", async () => {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
    create table public.agency_members(id uuid primary key, is_active boolean not null);
    create function public.is_active_agency_member() returns boolean
      language sql as $$ select true $$;
    create function public.set_updated_at() returns trigger
      language plpgsql as $$ begin return new; end $$;
    create table public.push_subscriptions(id uuid);
  `);
  await assert.rejects(db.exec(schemaSql), /web_push_schema_prerequisite_missing/);
  const { rows } = await db.query("select to_regclass('public.push_notification_queue') is null as unchanged");
  assert.equal(rows[0].unchanged, true);
  await db.close();
});
