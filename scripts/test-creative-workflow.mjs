import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const require = createRequire(process.env.WORKFLOW_QA_MODULE_ROOT ? resolve(process.env.WORKFLOW_QA_MODULE_ROOT, 'package.json') : import.meta.url);
const { PGlite } = require('@electric-sql/pglite');
export async function createWorkflowDatabase() {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage; create schema extensions;
    create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create function auth.role() returns text language sql stable as $$select current_user::text$$;
    create function public.rls_auto_enable() returns event_trigger language plpgsql as $$begin return; end$$;
    create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
    create table storage.buckets(id text primary key,name text,public boolean,allowed_mime_types text[]);
    grant usage on schema public,auth to authenticated,anon,service_role;
    grant execute on function auth.uid() to public;`);
  const files = (await readdir(resolve('supabase/migrations'))).filter(f => f.endsWith('.sql')).sort();
  for (const file of files) {
    const sql = (await readFile(resolve('supabase/migrations', file), 'utf8')).replace(/create extension if not exists pgcrypto with schema extensions;/i, '');
    try { await db.exec(sql); } catch (e) { throw new Error(`Migration ${file}: ${e.message}`, { cause: e }); }
  }
  return db;
}

export const memberId = '10000000-0000-4000-8000-000000000001';
export const secondId = '10000000-0000-4000-8000-000000000002';
export const clientId = '20000000-0000-4000-8000-000000000001';
export async function seedWorkflowDatabase(db) {
  await db.exec(`insert into auth.users(id,email) values('${memberId}','qa@example.test'),('${secondId}','reviewer@example.test');
    insert into public.agency_members(id,full_name,email,is_active,can_manage_members) values('${memberId}','Workflow QA','qa@example.test',true,true),('${secondId}','Second Reviewer','reviewer@example.test',true,false);
    insert into public.clients(id,client_name,brand_name,created_by) values('${clientId}','QA Studio','QA Studio','${memberId}');
    set request.jwt.claim.sub='${memberId}';`);
}

export async function runWorkflowChecks(db) {
  let passed = 0;
  const check = (name, condition) => { assert.ok(condition, name); console.log(`PASS ${name}`); passed++; };
  const scalar = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  async function rejects(name, sql, args = []) { let rejected = false; try { await db.query(sql, args); } catch { rejected = true; } check(name, rejected); }
  await db.exec(`set role authenticated; set request.jwt.claim.sub='${memberId}';`);
  const idea = await scalar(`insert into public.content_ideas(client_id,title,content_type,objective,concept,creative_reference,inspiration_link,platform,priority,created_by) values($1,'QA launch concept','Reels','Awareness','Behind the scenes','Natural light','https://example.test/reference','Instagram',3,$2) returning id`, [clientId, memberId]);
  const id = await scalar('select public.convert_content_idea($1)', [idea]);
  check('conversion is idempotent', id === await scalar('select public.convert_content_idea($1)', [idea]));
  check('converted brief inherits concept', await scalar('select concept from public.content_creative_briefs where content_id=$1', [id]) === 'Behind the scenes');
  check('one master content after repeated conversion', Number(await scalar('select count(*) from public.contents')) === 1);
  await db.query(`select public.save_content_production($1,'pre_production',$2,'2026-11-15',3::smallint,35::smallint,'Prepare shots',array[$2::uuid,$3::uuid])`, [id, memberId, secondId]);
  check('production status shared with planner', await scalar('select workflow_status from public.contents where id=$1', [id]) === 'pre_production');
  check('team membership persisted', Number(await scalar('select count(*) from public.content_team_members where content_id=$1', [id])) === 2);
  await rejects('unapproved content cannot be scheduled', `insert into public.content_schedules(content_id,client_id,platform,scheduled_at) values($1,$2,'Instagram',now())`, [id, clientId]);
  await rejects('client approval needs internal approval', `select public.submit_workflow_review($1,$2,'client')`, [id, memberId]);
  const review = await scalar(`select public.submit_workflow_review($1,$2,'internal')`, [id, memberId]);
  check('repeat submit returns pending approval', review === await scalar(`select public.submit_workflow_review($1,$2,'internal')`, [id, secondId]));
  await rejects('pending review prevents drag transition', `select public.save_content_production($1,'completed',null,null,2::smallint,100::smallint,'','{}')`, [id]);
  await db.query(`insert into public.content_review_feedback(approval_id,body,created_by) values($1,'Please check the opening',$2)`, [review, memberId]);
  await db.query(`select public.review_content_approval($1,'revision_requested','Change the opening scene')`, [review]);
  check('revision recorded and shared status updated', await scalar('select workflow_status from public.contents where id=$1', [id]) === 'revision');
  check('revision history retained', Number(await scalar('select count(*) from public.content_revisions where content_id=$1', [id])) === 1);
  await rejects('previous decision is immutable', `select public.review_content_approval($1,'approved','')`, [review]);
  const internal = await scalar(`select public.submit_workflow_review($1,$2,'internal')`, [id, memberId]);
  await db.query(`select public.review_content_approval($1,'approved','Internal approved')`, [internal]);
  check('internal approval advances to client review', await scalar('select workflow_status from public.contents where id=$1', [id]) === 'client_review');
  const client = await scalar(`select public.submit_workflow_review($1,$2,'client')`, [id, secondId]);
  await rejects('only assigned reviewer decides', `select public.review_content_approval($1,'approved','')`, [client]);
  await db.exec(`set request.jwt.claim.sub='${secondId}'`);
  await db.query(`select public.review_content_approval($1,'approved','Client approval recorded manually')`, [client]);
  check('client approval sets approved state', await scalar('select workflow_status from public.contents where id=$1', [id]) === 'approved');
  const schedule = await scalar(`insert into public.content_schedules(content_id,client_id,platform,scheduled_at) values($1,$2,'Instagram','2026-11-15T09:00:00+07:00') returning id`, [id, clientId]);
  await db.query(`insert into public.content_schedules(content_id,client_id,platform,scheduled_at) values($1,$2,'TikTok','2026-11-16T10:00:00+07:00')`, [id, clientId]);
  check('multiple schedules share one content', Number(await scalar('select count(*) from public.content_schedules where content_id=$1', [id])) === 2);
  await db.query(`update public.content_schedules set scheduled_at='2026-11-17T09:00:00+07:00',publication_status='rescheduled' where id=$1`, [schedule]);
  check('reschedule retains master content count', Number(await scalar('select count(*) from public.contents')) === 1);
  check('schedule edits retain immutable before and after values', Number(await scalar('select count(*) from public.content_schedule_history where content_schedule_id=$1', [schedule])) === 1
    && await scalar(`select (previous_values->>'scheduled_at')::timestamptz='2026-11-15T02:00:00Z'::timestamptz from public.content_schedule_history where content_schedule_id=$1`, [schedule]) === true);
  await db.query(`update public.content_schedules set publication_status='published',post_url='https://example.test/published' where id=$1`, [schedule]);
  check('publish synchronizes content workflow', await scalar('select workflow_status from public.contents where id=$1', [id]) === 'published');
  check('publish timestamp retained', !!await scalar('select published_at from public.content_schedules where id=$1', [schedule]));
  check('manual publication confirmation is also retained in history', Number(await scalar('select count(*) from public.content_schedule_history where content_schedule_id=$1', [schedule])) === 2);
  await rejects('schedule history cannot be forged by members', `insert into public.content_schedule_history(content_schedule_id,previous_values,current_values) values($1,'{}','{}')`, [schedule]);
  await rejects('published schedule cannot revert', `update public.content_schedules set publication_status='cancelled' where id=$1`, [schedule]);
  const duplicate = await scalar('select public.duplicate_workflow_content($1)', [id]);
  check('duplicate has new ID and resets production status', duplicate !== id && await scalar('select workflow_status from public.contents where id=$1', [duplicate]) === 'brief');
  check('duplicate has no schedules', Number(await scalar('select count(*) from public.content_schedules where content_id=$1', [duplicate])) === 0);
  check('all review rounds retained', Number(await scalar('select count(*) from public.content_approvals where content_id=$1', [id])) === 3);
  check('decision history retained', Number(await scalar('select count(*) from public.content_approval_history')) === 3);
  await rejects('feedback cannot be deleted', 'delete from public.content_review_feedback');
  await db.exec('reset role');
  const doc = await scalar(`insert into public.agency_documents(name,category_id,client_id,drive_file_id,mime_type,size_bytes,uploaded_by) values('QA Drive asset','clients',$1,'qa-drive-file','video/mp4',25000000,$2) returning id`, [clientId, memberId]);
  await db.exec(`set role authenticated; set request.jwt.claim.sub='${memberId}'`);
  await db.query(`insert into public.content_document_links(content_id,document_id,asset_category,created_by) values($1,$2,'videography',$3)`, [id, doc, memberId]);
  check('Drive asset linked by canonical Content ID', Number(await scalar('select count(*) from public.content_document_links where content_id=$1', [id])) === 1);
  await rejects('duplicate content/file relation rejected', `insert into public.content_document_links(content_id,document_id,asset_category,created_by) values($1,$2,'videography',$3)`, [id, doc, memberId]);
  await db.query('update public.content_document_links set archived_at=now() where content_id=$1', [id]);
  check('asset archive preserves Drive metadata', Number(await scalar('select count(*) from public.agency_documents where id=$1', [doc])) === 1);
  await db.exec(`reset role; update public.agency_members set is_active=false where id='${secondId}'; set role authenticated; set request.jwt.claim.sub='${secondId}';`);
  check('inactive membership cannot read ideas', Number(await scalar('select count(*) from public.content_ideas')) === 0);
  check('inactive membership cannot read schedule history', Number(await scalar('select count(*) from public.content_schedule_history')) === 0);
  await rejects('inactive membership cannot convert', 'select public.convert_content_idea($1)', [idea]);
  await db.exec(`reset role; set role anon;`);
  await rejects('anonymous access denied', 'select * from public.content_ideas');
  await db.exec('reset role');
  console.log(`${passed} workflow checks passed against isolated PostgreSQL (PGlite).`);
  return passed;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const db = await createWorkflowDatabase(); try { await seedWorkflowDatabase(db); await runWorkflowChecks(db); } finally { await db.close(); }
}
