import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import test from "node:test";

const require = createRequire(resolve(process.cwd(), "package.json"));
const { PGlite } = require("@electric-sql/pglite");
const memberId = "10000000-0000-4000-8000-000000000001";
const secondId = "10000000-0000-4000-8000-000000000002";
const clientId = "20000000-0000-4000-8000-000000000001";
const migrationPath = resolve("supabase/migrations/20261116100000_client_package_assignment_rpc.sql");

async function createDatabase() {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
    create table public.agency_members(id uuid primary key,is_active boolean not null);
    create table public.clients(id uuid primary key,deleted_at timestamptz);
    create table public.packages(
      id uuid primary key, package_name text not null, description text not null,
      base_price numeric(14,2) not null, status text not null, created_by uuid not null
    );
    create table public.package_content_quotas(
      package_id uuid not null, content_type text not null, quota integer not null,
      primary key(package_id,content_type)
    );
    create table public.client_packages(
      id uuid primary key default gen_random_uuid(), client_id uuid not null,
      package_id uuid, start_date date not null, end_date date,
      package_name_snapshot text not null, package_description_snapshot text not null,
      package_price_snapshot numeric(14,2) not null, status text not null,
      created_by uuid not null, check(end_date is null or end_date >= start_date)
    );
    create table public.client_package_quotas(
      id uuid primary key default gen_random_uuid(), client_package_id uuid not null,
      content_type text not null, quota integer not null,
      unique(client_package_id,content_type)
    );
    create function public.is_active_agency_member() returns boolean language sql stable security definer set search_path=''
    as $$ select exists(select 1 from public.agency_members where id=(select auth.uid()) and is_active) $$;
    grant usage on schema public,auth to authenticated,anon;
    grant execute on function auth.uid() to public;
    grant execute on function public.is_active_agency_member() to authenticated;
    grant select,insert,update,delete on all tables in schema public to authenticated;
    do $setup$
    declare table_name text;
    begin
      foreach table_name in array array['clients','packages','package_content_quotas','client_packages','client_package_quotas'] loop
        execute format('alter table public.%I enable row level security',table_name);
        execute format('create policy %I on public.%I for all to authenticated using ((select public.is_active_agency_member())) with check ((select public.is_active_agency_member()))',table_name||'_active_members_all',table_name);
      end loop;
    end
    $setup$;
  `);
  const migration = await readFile(migrationPath, "utf8");
  await db.exec(migration);
  await db.exec(`
    insert into public.agency_members(id,is_active) values ('${memberId}',true),('${secondId}',true);
    insert into public.clients(id) values ('${clientId}');
    insert into public.clients(id) values ('20000000-0000-4000-8000-000000000002');
    insert into public.clients(id) values ('20000000-0000-4000-8000-000000000003');
    insert into public.packages(id,package_name,description,base_price,status,created_by)
    values
      ('30000000-0000-4000-8000-000000000001','Social Starter','Four Reels and four Carousels',500000,'active','${memberId}'),
      ('30000000-0000-4000-8000-000000000002','Social Plus','Eight Reels',800000,'active','${memberId}');
    insert into public.package_content_quotas(package_id,content_type,quota)
    values
      ('30000000-0000-4000-8000-000000000001','Reels',4),
      ('30000000-0000-4000-8000-000000000001','Carousel',4),
      ('30000000-0000-4000-8000-000000000002','Reels',8);
    set role authenticated;
    set request.jwt.claim.sub='${memberId}';
  `);
  return db;
}

test("client package assignments snapshot catalog data and copy quotas atomically", async () => {
  const db = await createDatabase();
  try {
    const secondClientId = "20000000-0000-4000-8000-000000000002";
    const packageId = "30000000-0000-4000-8000-000000000001";
    const otherPackageId = "30000000-0000-4000-8000-000000000002";

    const { rows: [assignment] } = await db.query(
      "select public.assign_client_package($1::uuid,$2::uuid,$3::date,$4::date) as id",
      [clientId, packageId, "2026-11-16", "2027-02-16"],
    );
    assert.ok(assignment.id);

    const snapshot = await db.query(
      "select package_name_snapshot,package_description_snapshot,package_price_snapshot,status,start_date,end_date,created_by from public.client_packages where id=$1",
      [assignment.id],
    );
    assert.deepEqual({
      ...snapshot.rows[0],
      start_date: snapshot.rows[0].start_date.toISOString().slice(0, 10),
      end_date: snapshot.rows[0].end_date.toISOString().slice(0, 10),
    }, {
      package_name_snapshot: "Social Starter",
      package_description_snapshot: "Four Reels and four Carousels",
      package_price_snapshot: "500000.00",
      status: "active",
      start_date: "2026-11-16",
      end_date: "2027-02-16",
      created_by: memberId,
    });

    const copiedQuotas = await db.query(
      "select content_type,quota from public.client_package_quotas where client_package_id=$1 order by content_type",
      [assignment.id],
    );
    assert.deepEqual(copiedQuotas.rows, [
      { content_type: "Carousel", quota: 4 },
      { content_type: "Reels", quota: 4 },
    ]);

    await db.query(
      "update public.client_package_quotas set quota=2 where client_package_id=$1 and content_type='Reels'",
      [assignment.id],
    );
    assert.equal(
      (await db.query("select quota from public.package_content_quotas where package_id=$1 and content_type='Reels'", [packageId])).rows[0].quota,
      4,
      "changing an assignment quota does not change the catalog quota",
    );

    await assert.rejects(
      db.query("select public.assign_client_package($1::uuid,$2::uuid,$3::date,$4::date)", [clientId, otherPackageId, "2026-11-20", null]),
      /active|assignment/i,
    );
    const { rows: [otherAssignment] } = await db.query(
      "select public.assign_client_package($1::uuid,$2::uuid,$3::date,$4::date) as id",
      [secondClientId, otherPackageId, "2026-11-16", null],
    );
    assert.equal(
      (await db.query("select package_name_snapshot,package_price_snapshot from public.client_packages where id=$1", [otherAssignment.id])).rows[0].package_name_snapshot,
      "Social Plus",
      "a different catalog package can be assigned to a different client",
    );
    assert.equal(
      (await db.query("select package_price_snapshot from public.client_packages where id=$1", [otherAssignment.id])).rows[0].package_price_snapshot,
      "800000.00",
    );
    await assert.rejects(
      db.query("select public.assign_client_package($1::uuid,$2::uuid,$3::date,$4::date)", ["20000000-0000-4000-8000-000000000003", packageId, "2027-02-17", "2027-02-16"]),
      /date|period|end/i,
    );
    assert.equal(
      (await db.query("select count(*)::int as count from public.client_packages where client_id='20000000-0000-4000-8000-000000000003'")).rows[0].count,
      0,
    );

    await db.exec(`
      reset role;
      create function public.reject_package_quota() returns trigger language plpgsql as $$
      begin raise exception 'quota storage rejected'; end $$;
      create trigger reject_package_quota before insert on public.client_package_quotas
      for each row execute function public.reject_package_quota();
      set role authenticated;
    `);
    await assert.rejects(
      db.query("select public.assign_client_package($1::uuid,$2::uuid,$3::date,$4::date)", ["20000000-0000-4000-8000-000000000003", packageId, "2026-11-16", null]),
      /quota storage rejected/,
    );
    assert.equal(
      (await db.query("select count(*)::int as count from public.client_packages where client_id='20000000-0000-4000-8000-000000000003'")).rows[0].count,
      0,
      "failed quota copying rolls back the assignment",
    );
    await db.exec("reset role");
  } finally {
    await db.close();
  }
});

test("inactive agency members cannot create client package assignments", async () => {
  const db = await createDatabase();
  try {
    const packageId = "30000000-0000-4000-8000-000000000001";
    await db.exec(`
      reset role;
      update public.agency_members set is_active=false where id='${memberId}';
      set role authenticated;
      set request.jwt.claim.sub='${memberId}';
    `);
    await assert.rejects(
      db.query("select public.assign_client_package($1::uuid,$2::uuid,$3::date,$4::date)", [clientId, packageId, "2026-11-16", null]),
    );
  } finally {
    await db.close();
  }
});
