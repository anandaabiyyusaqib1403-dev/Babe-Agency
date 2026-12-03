import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import test from "node:test";

const require = createRequire(resolve(process.cwd(), "package.json"));
const { PGlite } = require("@electric-sql/pglite");
const memberId = "10000000-0000-4000-8000-000000000001";
const migrationPath = resolve(
  "supabase/migrations/20261201223000_repair_workspace_package_save_rpc.sql",
);

async function createDatabase() {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create table public.agency_members(id uuid primary key, is_active boolean not null);
    create table public.packages(
      id uuid primary key default gen_random_uuid(),
      package_name text not null unique,
      description text not null default '',
      base_price numeric(14,2) not null check(base_price >= 0),
      status text not null default 'active',
      created_by uuid not null references public.agency_members(id)
    );
    create table public.package_content_quotas(
      package_id uuid not null references public.packages(id),
      content_type text not null,
      quota integer not null check(quota >= 0),
      primary key(package_id, content_type)
    );
    create function public.is_active_agency_member()
      returns boolean language sql stable security definer set search_path = ''
    as $$
      select exists(
        select 1 from public.agency_members
        where id = (select auth.uid()) and is_active
      )
    $$;
    create function public.save_workspace_package(
      p_package_id uuid,
      p_package_name text,
      p_description text,
      p_base_price numeric,
      p_created_by uuid,
      p_quotas jsonb
    ) returns uuid language sql as $$ select null::uuid $$;
    grant usage on schema public, auth to authenticated, anon;
    grant execute on function auth.uid() to public;
    grant execute on function public.is_active_agency_member() to authenticated;
    grant select, insert, update on public.packages, public.package_content_quotas to authenticated;
    alter table public.packages enable row level security;
    alter table public.package_content_quotas enable row level security;
    create policy packages_active_members_all on public.packages
      for all to authenticated
      using ((select public.is_active_agency_member()))
      with check ((select public.is_active_agency_member()));
    create policy package_content_quotas_active_members_all on public.package_content_quotas
      for all to authenticated
      using ((select public.is_active_agency_member()))
      with check ((select public.is_active_agency_member()));
    insert into public.agency_members(id, is_active) values ('${memberId}', true);
  `);
  return db;
}

test("workspace package save RPC supports the named arguments used by the action", async () => {
  const db = await createDatabase();
  try {
    await assert.rejects(db.query(`
      select public.save_workspace_package(
        p_package_id => null,
        p_package_name => 'Social Starter',
        p_description => 'Starter package',
        p_base_price => 500000,
        p_quotas => '[]'::jsonb
      )
    `));

    await db.exec(await readFile(migrationPath, "utf8"));
    await db.exec(`
      set role authenticated;
      set request.jwt.claim.sub = '${memberId}';
    `);

    const saved = await db.query(`
      select public.save_workspace_package(
        p_package_id => null,
        p_package_name => 'Social Starter',
        p_description => 'Starter package',
        p_base_price => 500000,
        p_quotas => '[{"content_type":"Reels","quota":4},{"content_type":"Carousel","quota":2}]'::jsonb
      ) as id
    `);
    assert.ok(saved.rows[0].id);

    const quotas = await db.query(
      "select content_type, quota from public.package_content_quotas where package_id = $1 order by content_type",
      [saved.rows[0].id],
    );
    assert.deepEqual(quotas.rows, [
      { content_type: "Carousel", quota: 2 },
      { content_type: "Reels", quota: 4 },
    ]);

    const updated = await db.query(`
      select public.save_workspace_package(
        p_package_id => $1,
        p_package_name => 'Social Starter Plus',
        p_description => 'Updated package',
        p_base_price => 650000,
        p_quotas => '[{"content_type":"Reels","quota":6}]'::jsonb
      ) as id
    `, [saved.rows[0].id]);
    assert.equal(updated.rows[0].id, saved.rows[0].id);

    const updatedQuotas = await db.query(
      "select content_type, quota from public.package_content_quotas where package_id = $1 order by content_type",
      [saved.rows[0].id],
    );
    assert.deepEqual(updatedQuotas.rows, [
      { content_type: "Carousel", quota: 0 },
      { content_type: "Reels", quota: 6 },
    ]);
  } finally {
    await db.close();
  }
});
