import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const { PGlite } = await import(process.env.PORTFOLIO_PGLITE_MODULE ?? '../../.portfolio-qa/tooling/node_modules/@electric-sql/pglite/dist/index.js');
const db = new PGlite();
const root = new URL('../../', import.meta.url);
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
let checks = 0;
async function rejects(sql, code) {
  await assert.rejects(db.exec(sql), e => e.code === code);
  checks++;
}
try {
  // Dependency fixture matches only the existing columns this migration uses.
  // No production database or external service is contacted.
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
    grant usage on schema auth to authenticated;
    grant execute on function auth.uid() to authenticated;
  `);
  const foundation = await readFile(new URL('supabase/migrations/20261104155743_workspace_foundation.sql',root),'utf8');
  // PGlite supplies gen_random_uuid natively; pgcrypto installation is platform-specific.
  await db.exec(foundation.replace('create extension if not exists pgcrypto with schema extensions;',''));
  await db.exec(`
    create table public.clients(
      id uuid primary key,client_name text,brand_name text not null,contact_person text,email text,phone text,
      industry text,status text default 'active',created_at timestamptz default now(),updated_at timestamptz default now(),deleted_at timestamptz
    );
    create table public.contents(id uuid primary key,client_id uuid references public.clients(id),updated_at timestamptz default now(),deleted_at timestamptz,unique(id,client_id));
    create table public.client_briefs(client_id uuid unique references public.clients(id),brand_description text default 'Existing brief');
    create table public.agency_documents(
      id uuid primary key,client_id uuid references public.clients(id),drive_file_id text unique,mime_type text not null,
      size_bytes bigint check(size_bytes between 0 and 4194304),archived_at timestamptz
    );
    insert into auth.users(id) values('${id(1)}'),('${id(2)}');
    insert into public.agency_members(id,full_name,is_active) values('${id(1)}','Active fixture',true),('${id(2)}','Inactive fixture',false);
    insert into public.clients(id,brand_name) values('${id(10)}','Client A fixture'),('${id(20)}','Client B fixture');
    insert into public.contents(id,client_id) values('${id(11)}','${id(10)}'),('${id(21)}','${id(20)}');
    insert into public.client_briefs(client_id) values('${id(10)}');
    insert into public.agency_documents(id,client_id,drive_file_id,mime_type,size_bytes) values
      ('${id(12)}','${id(10)}','image_a','image/jpeg',100),
      ('${id(13)}','${id(10)}','video_a','video/mp4',100),
      ('${id(22)}','${id(20)}','image_b','image/png',100);
    do $$ declare t text; begin
      foreach t in array array['clients','contents','client_briefs','agency_documents'] loop
        execute format('alter table public.%I enable row level security',t);
        execute format('grant select,insert,update,delete on public.%I to authenticated',t);
        execute format('create policy active_members on public.%I for all to authenticated using ((select public.is_active_agency_member())) with check ((select public.is_active_agency_member()))',t);
      end loop;
    end $$;
  `);
  await db.exec(await readFile(new URL('supabase/migrations/20261108090000_client_portfolio.sql',root),'utf8'));
  checks++;
  await db.exec(await readFile(new URL('supabase/tests/client_portfolio_invariants.sql',root),'utf8'));
  checks++;
  await db.exec(`set role authenticated; set request.jwt.claim.sub='${id(1)}';`);
  await db.exec(`insert into public.client_portfolio_projects(id,client_id,name) values('${id(30)}','${id(10)}','Project fixture');`);
  await db.exec(`insert into public.client_portfolio_items(id,client_id,project_id,content_id,title,category,publication_status,document_ids) values('${id(40)}','${id(10)}','${id(30)}','${id(11)}','Work fixture','Photography','published',array['${id(12)}']::uuid[]);`);
  const count=await db.query(`select published_count,description from public.client_portfolio_directory where id='${id(10)}'`);
  assert.equal(Number(count.rows[0].published_count),1);
  assert.equal(count.rows[0].description,'Existing brief');checks+=2;
  await rejects(`insert into public.client_portfolio_items(client_id,content_id,title,category) values('${id(10)}','${id(21)}','Invalid content fixture','Photography')`,'23503');
  await rejects(`insert into public.client_portfolio_items(client_id,project_id,title,category) values('${id(20)}','${id(30)}','Invalid project fixture','Campaign')`,'23503');
  await rejects(`insert into public.client_portfolio_items(client_id,title,category,document_ids) values('${id(10)}','Invalid media fixture','Photography',array['${id(22)}']::uuid[])`,'P0001');
  await rejects(`insert into public.client_portfolio_items(client_id,title,category,document_ids) values('${id(10)}','Missing media fixture','Photography',array['${id(99)}']::uuid[])`,'P0001');
  await rejects(`insert into public.client_portfolio_profiles(client_id,logo_document_id) values('${id(10)}','${id(13)}')`,'P0001');
  await db.exec(`insert into public.client_portfolio_profiles(client_id,logo_document_id,cover_document_id) values('${id(10)}','${id(12)}','${id(12)}');`);
  await rejects(`update public.agency_documents set client_id='${id(20)}' where id='${id(12)}'`,'P0001');
  await rejects(`delete from public.agency_documents where id='${id(12)}'`,'P0001');
  await rejects(`insert into public.client_portfolio_projects(client_id,name,starts_on,ends_on) values('${id(10)}','Bad dates fixture','2026-11-08','2026-11-01')`,'23514');
  await rejects(`update public.client_portfolio_items set category='unknown' where id='${id(40)}'`,'23514');
  await db.exec(`update public.client_portfolio_items set archived_at=now() where id='${id(40)}'`);
  assert.equal(Number((await db.query(`select published_count from public.client_portfolio_directory where id='${id(10)}'`)).rows[0].published_count),0);checks++;
  await db.exec(`update public.agency_documents set archived_at=now() where id='${id(12)}'`);
  assert.equal((await db.query(`select cover_document_id from public.client_portfolio_directory where id='${id(10)}'`)).rows[0].cover_document_id,null);checks++;
  await db.exec(`update public.client_portfolio_items set archived_at=null where id='${id(40)}'`);
  assert.equal((await db.query(`select archived_at from public.client_portfolio_items where id='${id(40)}'`)).rows[0].archived_at,null);checks++;
  await db.exec(`update public.agency_documents set size_bytes=104857600 where id='${id(13)}'`);checks++;
  await db.exec(`set request.jwt.claim.sub='${id(2)}'`);
  assert.equal((await db.query('select * from public.client_portfolio_items')).rows.length,0);checks++;
  assert.equal((await db.query('select * from public.client_portfolio_directory')).rows.length,0);checks++;
  await rejects(`insert into public.client_portfolio_projects(client_id,name) values('${id(10)}','Inactive fixture')`,'42501');
  await db.exec('reset role; set role anon;');
  await rejects('select * from public.client_portfolio_items','42501');
  await rejects('select * from public.client_portfolio_directory','42501');
  console.log(`PASS: ${checks} isolated PostgreSQL checks (migration, catalog assertions, client relations, media ownership, archive/restore, real counts, RLS).`);
} finally { await db.close(); }
