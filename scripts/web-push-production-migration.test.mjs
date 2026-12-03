import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migrationPath = new URL("../supabase/migrations/20261120174850_web_push_production_hardening.sql", import.meta.url);
const migrationSql = await readFile(migrationPath, "utf8");

async function setup(beforeMigration = "") {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create table public.agency_members (
      id uuid primary key,
      is_active boolean not null default true
    );
    create function public.is_active_agency_member() returns boolean
    language sql stable security definer set search_path = '' as $$
      select exists (
        select 1 from public.agency_members m
        where m.id = (select auth.uid()) and m.is_active
      )
    $$;
    create function public.set_updated_at() returns trigger
    language plpgsql set search_path = '' as $$
    begin new.updated_at = now(); return new; end;
    $$;
    create table public.notification_preferences (
      member_id uuid primary key,
      push_enabled boolean not null default false,
      approval_updates boolean not null default true,
      task_assignment boolean not null default true,
      task_status_updates boolean not null default true,
      collaborator_updates boolean not null default true,
      deadline_reminders boolean not null default true,
      push_high_priority boolean not null default true,
      push_normal_priority boolean not null default true,
      push_low_priority boolean not null default false,
      category_invoice boolean not null default true,
      category_purchase_order boolean not null default true,
      category_sales boolean not null default true,
      category_inventory boolean not null default true,
      category_system boolean not null default true,
      category_announcements boolean not null default true
    );
    create table public.push_subscriptions (
      id uuid primary key default gen_random_uuid(),
      member_id uuid not null,
      endpoint text not null,
      p256dh text not null,
      auth text not null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    alter table public.push_subscriptions enable row level security;
    create table public.push_notification_queue (
      id uuid primary key default gen_random_uuid(),
      source_key text not null,
      member_id uuid not null,
      category text not null,
      priority text not null,
      title text not null,
      message text not null,
      destination_url text not null,
      status text not null default 'pending',
      attempt_count integer not null default 0,
      scheduled_at timestamptz not null default now(),
      delivered_at timestamptz,
      locked_until timestamptz,
      last_error text,
      created_at timestamptz not null default now(),
      delivered_subscription_ids uuid[] not null default '{}'::uuid[],
      image_path text,
      constraint push_notification_queue_destination_url_check
        check (left(destination_url, 1) = '/')
    );
    create table public.push_delivery_attempts (
      id uuid primary key default gen_random_uuid(),
      queue_id uuid not null,
      subscription_id uuid,
      attempt_number integer not null,
      result text not null,
      provider_status integer,
      error_code text,
      created_at timestamptz not null default now(),
      constraint push_delivery_attempts_attempt_number_check
        check (attempt_number between 1 and 5)
    );
    create function public.enqueue_web_push(
      text, uuid, text, text, text, text, text
    ) returns void language sql as $$ select null::void $$;
    create function public.claim_due_web_push(integer default 30)
      returns setof public.push_notification_queue
      language sql as $$ select * from public.push_notification_queue $$;
  `);
  if (beforeMigration) await db.exec(beforeMigration);
  return db;
}

test("production hardening migration installs against the existing schema shape", async () => {
  const db = await setup();
  await db.exec(migrationSql);

  const { rows: imageColumn } = await db.query(`
    select exists (
      select 1 from pg_attribute
      where attrelid='public.push_notification_queue'::regclass
        and attname='image_path' and not attisdropped
    ) as present
  `);
  assert.equal(imageColumn[0].present, true);

  const { rows: trigger } = await db.query(`
    select count(*)::int as count
    from pg_trigger
    where tgrelid='public.push_subscriptions'::regclass
      and tgname='push_subscriptions_set_updated_at'
      and not tgisinternal
  `);
  assert.equal(trigger[0].count, 1);

  const { rows: constraints } = await db.query(`
    select conname
    from pg_constraint
    where conrelid in (
      'public.push_notification_queue'::regclass,
      'public.push_delivery_attempts'::regclass
    )
  `);
  const names = new Set(constraints.map(row => row.conname));
  assert.equal(names.has("push_notification_queue_attempt_count_check"), true);
  assert.equal(names.has("push_notification_queue_destination_url_safe_check"), true);
  assert.equal(names.has("push_delivery_attempts_provider_status_check"), true);
  assert.equal(names.has("push_delivery_attempts_error_code_check"), true);

  const { rows: createdIndex } = await db.query(`
    select c.relkind, i.indrelid, am.amname, i.indisunique,
           i.indisvalid, i.indisready, i.indnatts, i.indnkeyatts,
           (select array_agg(a.attname order by key_column.ordinality)
              from unnest(i.indkey) with ordinality as key_column(attnum, ordinality)
              join pg_attribute a on a.attrelid=i.indrelid and a.attnum=key_column.attnum) as columns,
           pg_get_expr(i.indpred, i.indrelid) as predicate
    from pg_class c
    join pg_index i on i.indexrelid=c.oid
    join pg_am am on am.oid=c.relam
    where c.oid='public.push_queue_expired_lease_idx'::regclass
  `);
  assert.equal(createdIndex[0].relkind, "i");
  assert.equal(createdIndex[0].indrelid, await relationOid(db, "push_notification_queue"));
  assert.equal(createdIndex[0].amname, "btree");
  assert.equal(createdIndex[0].indisunique, false);
  assert.equal(createdIndex[0].indisvalid, true);
  assert.equal(createdIndex[0].indisready, true);
  assert.equal(createdIndex[0].indnatts, 2);
  assert.equal(createdIndex[0].indnkeyatts, 2);
  assert.deepEqual(createdIndex[0].columns, ["locked_until", "created_at"]);
  assert.equal(createdIndex[0].predicate, "(status = 'sending'::text)");

  const { rows: privileges } = await db.query(`
    select
      has_column_privilege('authenticated', 'public.push_subscriptions', 'member_id', 'UPDATE') as member_id_update,
      has_column_privilege('authenticated', 'public.push_subscriptions', 'endpoint', 'UPDATE') as endpoint_update,
      has_column_privilege('authenticated', 'public.push_subscriptions', 'p256dh', 'UPDATE') as p256dh_update,
      has_column_privilege('authenticated', 'public.push_subscriptions', 'auth', 'UPDATE') as auth_update,
      has_column_privilege('authenticated', 'public.push_subscriptions', 'id', 'UPDATE') as id_update,
      has_column_privilege('anon', 'public.push_subscriptions', 'endpoint', 'UPDATE') as anon_endpoint_update
  `);
  assert.deepEqual(privileges[0], {
    member_id_update: true,
    endpoint_update: true,
    p256dh_update: true,
    auth_update: true,
    id_update: false,
    anon_endpoint_update: false,
  });

  await db.close();
});

test("migration rejects a weakened existing destination URL constraint", async () => {
  const db = await setup(`
    alter table public.push_notification_queue
      drop constraint push_notification_queue_destination_url_check;
    alter table public.push_notification_queue
      add constraint push_notification_queue_destination_url_check
      check (left(destination_url, 1) <> 'x');
  `);
  await assert.rejects(db.exec(migrationSql), /web_push_destination_constraint_mismatch/);
  await db.close();
});

for (const [label, invalidUrl] of [
  ["backslash", `/unsafe${String.fromCharCode(92)}path`],
  ["tab", `/unsafe${String.fromCharCode(9)}path`],
  ["control character", `/unsafe${String.fromCharCode(1)}path`],
]) {
  test(`migration rejects existing queue data containing a ${label} in its destination`, async () => {
    const db = await setup();
    await db.query(`
      insert into public.push_notification_queue
        (source_key, member_id, category, priority, title, message, destination_url)
      values ('existing-invalid-url', gen_random_uuid(), 'system', 'normal', 'Title', 'Body', $1)
    `, [invalidUrl]);
    await assert.rejects(db.exec(migrationSql), /web_push_queue_data_fails_hardening_contract/);
    await db.close();
  });
}

test("destination URL constraint rejects backslash and control characters", async () => {
  const db = await setup();
  await db.exec(migrationSql);
  for (const [label, invalidUrl] of [
    ["backslash", `/unsafe${String.fromCharCode(92)}path`],
    ["tab", `/unsafe${String.fromCharCode(9)}path`],
    ["control character", `/unsafe${String.fromCharCode(1)}path`],
  ]) {
    await assert.rejects(
      db.query(`
        insert into public.push_notification_queue
          (source_key, member_id, category, priority, title, message, destination_url)
        values ($1, gen_random_uuid(), 'system', 'normal', 'Title', 'Body', $2)
      `, [`invalid-${label.replaceAll(" ", "-")}`, invalidUrl]),
      /push_notification_queue_destination_url_safe_check/,
    );
  }
  await db.close();
});

test("migration is idempotent and accepts the exact enabled UPDATE row trigger", async () => {
  const db = await setup(`
    create trigger push_subscriptions_set_updated_at
      before update on public.push_subscriptions
      for each row execute function public.set_updated_at();
  `);
  const { rows: before } = await db.query(`
    select oid, tgtype, tgenabled, tgfoid, tgattr::text, tgqual, tgnargs
    from pg_trigger
    where tgrelid='public.push_subscriptions'::regclass
      and tgname='push_subscriptions_set_updated_at'
      and not tgisinternal
  `);
  await db.exec(migrationSql);
  await db.exec(migrationSql);
  const { rows: after } = await db.query(`
    select oid, tgtype, tgenabled, tgfoid, tgattr::text, tgqual, tgnargs
    from pg_trigger
    where tgrelid='public.push_subscriptions'::regclass
      and tgname='push_subscriptions_set_updated_at'
      and not tgisinternal
  `);
  assert.equal(after.length, 1);
  assert.equal(after[0].oid, before[0].oid);
  assert.equal(after[0].tgtype, 19);
  assert.equal(after[0].tgenabled, "O");
  assert.equal(after[0].tgfoid, await functionOid(db, "public.set_updated_at()"));
  assert.equal(after[0].tgfoid, before[0].tgfoid);
  assert.equal(after[0].tgqual, null);
  assert.equal(after[0].tgnargs, 0);
  assert.ok(after[0].tgattr === "" || after[0].tgattr === "0");
  await db.close();
});

test("migration rejects an existing trigger with a different event", async () => {
  const db = await setup(`
    create trigger push_subscriptions_set_updated_at
      before insert on public.push_subscriptions
      for each row execute function public.set_updated_at();
  `);
  await assert.rejects(db.exec(migrationSql), /push_subscriptions_set_updated_at_definition_mismatch/);
  await db.close();
});

test("migration rejects an existing enqueue RPC with an incompatible return type", async () => {
  const db = await setup();
  await db.exec(`
    drop function public.enqueue_web_push(text, uuid, text, text, text, text, text);
    create function public.enqueue_web_push(text, uuid, text, text, text, text, text)
      returns text language sql as $$ select 'incompatible'::text $$;
  `);
  await assert.rejects(db.exec(migrationSql), /enqueue_web_push_return_type_mismatch/);
  await db.close();
});

test("migration reuses an equivalent expired-lease index under another name", async () => {
  const db = await setup(`
    create index existing_equivalent_lease_idx
      on public.push_notification_queue using btree (locked_until, created_at)
      where status = 'sending';
  `);
  await db.exec(migrationSql);
  const { rows } = await db.query(`
    select c.relname, i.indisvalid, i.indisready, i.indisunique,
           am.amname,
           (select array_agg(a.attname order by k.ordinality)
              from unnest(i.indkey) with ordinality as k(attnum, ordinality)
              join pg_attribute a on a.attrelid=i.indrelid and a.attnum=k.attnum) as columns,
           pg_get_expr(i.indpred, i.indrelid) as predicate
    from pg_index i
    join pg_class c on c.oid=i.indexrelid
    join pg_am am on am.oid=c.relam
    where i.indrelid='public.push_notification_queue'::regclass
      and c.relname='existing_equivalent_lease_idx'
  `);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].indisvalid, true);
  assert.equal(rows[0].indisready, true);
  assert.equal(rows[0].indisunique, false);
  assert.equal(rows[0].amname, "btree");
  assert.deepEqual(rows[0].columns, ["locked_until", "created_at"]);
  assert.match(rows[0].predicate, /status = 'sending'/);
  const { rows: named } = await db.query(`
    select to_regclass('public.push_queue_expired_lease_idx') as index_name
  `);
  assert.equal(named[0].index_name, null);
  await db.close();
});

test("migration rejects an expected index name occupied by a table", async () => {
  const db = await setup("create table public.push_queue_expired_lease_idx (id integer)");
  await assert.rejects(db.exec(migrationSql), /push_queue_expired_lease_idx_definition_mismatch/);
  await db.close();
});

test("migration rejects an expected index name with the wrong index definition", async () => {
  const db = await setup(`
    create index push_queue_expired_lease_idx
      on public.push_notification_queue using btree (created_at, locked_until)
      where status = 'sending';
  `);
  await assert.rejects(db.exec(migrationSql), /push_queue_expired_lease_idx_definition_mismatch/);
  await db.close();
});

test("migration preserves an exact own-subscription UPDATE policy", async () => {
  const db = await setup(`
    create policy push_subscriptions_own_update on public.push_subscriptions
      for update to authenticated
      using (member_id = (select auth.uid()) and (select public.is_active_agency_member()))
      with check (member_id = (select auth.uid()) and (select public.is_active_agency_member()));
  `);
  const { rows: before } = await db.query(`
    select oid from pg_policy
    where polrelid='public.push_subscriptions'::regclass
      and polname='push_subscriptions_own_update'
  `);
  await db.exec(migrationSql);
  const { rows: after } = await db.query(`
    select oid, polcmd, polroles, polpermissive, pg_get_expr(polqual, polrelid) as using_expr,
           pg_get_expr(polwithcheck, polrelid) as check_expr
    from pg_policy
    where polrelid='public.push_subscriptions'::regclass
      and polname='push_subscriptions_own_update'
  `);
  assert.equal(after.length, 1);
  assert.equal(after[0].oid, before[0].oid);
  assert.equal(after[0].polcmd, "w");
  assert.equal(after[0].polpermissive, true);
  assert.deepEqual(after[0].polroles, [await roleOid(db, "authenticated")]);
  assert.equal(after[0].using_expr, after[0].check_expr);
  assert.match(after[0].using_expr, /member_id/);
  assert.match(after[0].using_expr, /auth\.uid/);
  assert.match(after[0].using_expr, /is_active_agency_member/);
  await db.close();
});

test("migration rejects a broader same-name subscription UPDATE policy", async () => {
  const db = await setup(`
    create policy push_subscriptions_own_update on public.push_subscriptions
      for update to authenticated using (true) with check (true);
  `);
  await assert.rejects(db.exec(migrationSql), /push_subscriptions_own_update_policy_mismatch/);
  await db.close();
});

test("migration rejects a FOR ALL policy that also grants UPDATE", async () => {
  const db = await setup(`
    create policy push_subscriptions_all_access on public.push_subscriptions
      for all to authenticated using (true) with check (true);
  `);
  await assert.rejects(db.exec(migrationSql), /conflicting_push_subscriptions_update_policy_exists/);
  await db.close();
});

test("migration rejects the own-update policy when it is restrictive", async () => {
  const db = await setup(`
    create policy push_subscriptions_own_update on public.push_subscriptions
      as restrictive
      for update to authenticated
      using (member_id = (select auth.uid()) and (select public.is_active_agency_member()))
      with check (member_id = (select auth.uid()) and (select public.is_active_agency_member()));
  `);
  await assert.rejects(db.exec(migrationSql), /push_subscriptions_own_update_policy_mismatch/);
  await db.close();
});

for (const [label, invalidUrl] of [
  ["backslash", `/unsafe${String.fromCharCode(92)}path`],
  ["tab", `/unsafe${String.fromCharCode(9)}path`],
  ["control character", `/unsafe${String.fromCharCode(1)}path`],
]) {
  test(`enqueue RPC rejects a ${label} in the destination URL`, async () => {
    const db = await setup();
    await db.exec(migrationSql);
    await assert.rejects(
      db.query(
        "select public.enqueue_web_push($1, $2, 'system', 'normal', 'Title', 'Body', $3)",
        ["invalid-url", "00000000-0000-0000-0000-000000000001", invalidUrl],
      ),
      /invalid_push_notification_payload/,
    );
    await db.close();
  });
}

async function roleOid(db, role) {
  const { rows } = await db.query("select oid::integer as oid from pg_roles where rolname=$1", [role]);
  return rows[0].oid;
}

async function relationOid(db, relation) {
  const { rows } = await db.query("select $1::regclass::oid::integer as oid", [`public.${relation}`]);
  return rows[0].oid;
}

async function functionOid(db, signature) {
  const { rows } = await db.query("select to_regprocedure($1)::oid::integer as oid", [signature]);
  return rows[0].oid;
}

for (const [name, prelude, errorCode] of [
  [
    "source key",
    "alter table public.push_notification_queue add constraint push_notification_queue_source_key_check check (length(source_key) between 1 and 300 or true)",
    "push_notification_queue_source_key_check_definition_mismatch",
  ],
  [
    "safe destination",
    "alter table public.push_notification_queue add constraint push_notification_queue_destination_url_safe_check check ((length(destination_url) between 1 and 500 and left(destination_url, 1) = '/' and left(destination_url, 2) <> '//' and position(chr(10) in destination_url) = 0 and position(chr(13) in destination_url) = 0) or true)",
    "push_notification_queue_destination_url_safe_check_definition_mismatch",
  ],
  [
    "attempt count",
    "alter table public.push_notification_queue add constraint push_notification_queue_attempt_count_check check (attempt_count between 0 and 5 or true)",
    "push_notification_queue_attempt_count_check_definition_mismatch",
  ],
  [
    "provider status",
    "alter table public.push_delivery_attempts add constraint push_delivery_attempts_provider_status_check check (provider_status is null or provider_status between 100 and 599 or true)",
    "push_delivery_attempts_provider_status_check_definition_mismatch",
  ],
  [
    "error code",
    "alter table public.push_delivery_attempts add constraint push_delivery_attempts_error_code_check check (error_code is null or length(error_code) <= 120 or true)",
    "push_delivery_attempts_error_code_check_definition_mismatch",
  ],
]) {
  test(`migration rejects a weaker same-name ${name} constraint`, async () => {
    const db = await setup(prelude);
    await assert.rejects(db.exec(migrationSql), new RegExp(errorCode));
    await db.close();
  });
}
