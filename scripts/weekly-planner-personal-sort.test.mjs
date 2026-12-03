import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import {
  WEEKLY_PLANNER_BUCKETS,
  activeUndoActionsAt,
  bucketForTaskStatus,
  moveTaskInBucket,
  orderBucketTasks,
  orderTasksByBucket,
  resetBucketOrder,
} from "../src/lib/weekly-planner-personal-sort.ts";

test("sorting is represented by five status buckets and excludes cancelled tasks", () => {
  assert.deepEqual(WEEKLY_PLANNER_BUCKETS, [
    "open",
    "in_progress",
    "in_review",
    "revision",
    "completed",
  ]);
  assert.equal(bucketForTaskStatus("todo"), "open");
  assert.equal(bucketForTaskStatus("in_progress"), "in_progress");
  assert.equal(bucketForTaskStatus("review"), "in_review");
  assert.equal(bucketForTaskStatus("revision"), "revision");
  assert.equal(bucketForTaskStatus("done"), "completed");
  assert.equal(bucketForTaskStatus("cancelled"), null);
});

test("ordering applies to a whole bucket before auxiliary filters select visible tasks", () => {
  const tasks = [
    { id: "new", visible: true },
    { id: "hidden", visible: false },
    { id: "old", visible: true },
  ];
  const ordered = orderBucketTasks(tasks, ["old", "hidden"]);
  assert.deepEqual(ordered.map((task) => task.id), ["new", "old", "hidden"]);
  assert.deepEqual(ordered.filter((task) => task.visible).map((task) => task.id), ["new", "old"]);
});

test("newly placed tasks are ordered newest first, ahead of saved bucket positions", () => {
  const tasks = [
    { id: "older-new-task", createdAt: "2026-01-02T00:00:00Z" },
    { id: "saved-task", createdAt: "2025-12-01T00:00:00Z" },
    { id: "newest-task", createdAt: "2026-01-03T00:00:00Z" },
  ];
  assert.deepEqual(orderBucketTasks(tasks, ["saved-task"]).map((task) => task.id), [
    "newest-task",
    "older-new-task",
    "saved-task",
  ]);
});

test("sorting one status bucket preserves other bucket positions and cancelled placement", () => {
  const tasks = [
    { id: "open-first", status: "todo" },
    { id: "progress-first", status: "in_progress" },
    { id: "open-second", status: "todo" },
    { id: "cancelled", status: "cancelled" },
    { id: "progress-second", status: "in_progress" },
  ];
  const orders = {
    open: ["open-second", "open-first"],
    in_progress: ["progress-second", "progress-first"],
    in_review: [],
    revision: [],
    completed: [],
  };
  assert.deepEqual(orderTasksByBucket(tasks, orders).map((task) => task.id), [
    "open-second",
    "progress-second",
    "open-first",
    "cancelled",
    "progress-first",
  ]);
});

test("Move controls and drag-and-drop share the same bounded ordering operation", () => {
  const original = ["task-a", "task-b", "task-c"];
  assert.deepEqual(moveTaskInBucket(original, "task-c", 0), ["task-c", "task-a", "task-b"]);
  assert.deepEqual(moveTaskInBucket(original, "task-a", 1), ["task-b", "task-a", "task-c"]);
  assert.throws(() => moveTaskInBucket(original, "missing", 0), /not in the bucket/);
  assert.throws(() => moveTaskInBucket(original, "task-a", 8), /outside the bucket/);
});

test("expired Undo actions are removed independently of unexpired actions", () => {
  const active = activeUndoActionsAt([
    { id: "expired", expires_at: "2026-01-01T00:00:09.000Z" },
    { id: "active", expires_at: "2026-01-01T00:00:11.000Z" },
  ], Date.parse("2026-01-01T00:00:10.000Z"));
  assert.deepEqual(active.map((action) => action.id), ["active"]);
});

test("reset current bucket leaves every other bucket order unchanged", () => {
  const orders = {
    open: ["task-a"],
    in_progress: ["task-b"],
    in_review: [],
    revision: ["task-c"],
    completed: [],
  };
  assert.deepEqual(resetBucketOrder(orders, "open"), {
    ...orders,
    open: null,
  });
});

test("route uses the three server-side sorting RPCs and does not mutate sort tables directly", async () => {
  const route = await readFile(new URL("../src/app/api/weekly-planner/route.ts", import.meta.url), "utf8");
  assert.match(route, /save_weekly_planner_personal_sort/);
  assert.match(route, /reset_weekly_planner_personal_sort/);
  assert.match(route, /undo_weekly_planner_personal_sort/);
  assert.doesNotMatch(route, /\.from\("weekly_planner_personal_sort_preferences"\)\s*\.(?:insert|upsert|delete|update)/);
  const component = await readFile(new URL("../src/components/weekly-planner.tsx", import.meta.url), "utf8");
  assert.match(component, /requestPlanner\("GET", undefined, activeTabId\)/);
  assert.doesNotMatch(component, /requestPlanner\("GET"\)\.then/);
});

test("compatibility migration keeps existing sort rows and defines atomic RPCs", async () => {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create function auth.jwt() returns jsonb language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
    $$;
    create table public.agency_members (id uuid primary key, is_active boolean not null default true);
    create table public.agency_settings (id uuid primary key, is_singleton boolean not null default true);
    create table public.work_tasks (
      id uuid primary key,
      workspace_id uuid not null,
      status text not null,
      due_date date not null default current_date,
      created_at timestamptz not null default now()
    );
    grant select on public.agency_members to authenticated;
  `);
  const initialMigration = await readFile(
    new URL("../supabase/migrations/20261125180000_weekly_planner_personal_sorting.sql", import.meta.url),
    "utf8",
  );
  const correctionMigration = await readFile(
    new URL("../supabase/migrations/20261125190000_weekly_planner_personal_sorting_rpc.sql", import.meta.url),
    "utf8",
  );
  await db.exec(initialMigration);
  await db.exec(`
    insert into public.agency_members (id) values ('11111111-1111-4111-8111-111111111111');
    insert into public.agency_settings (id) values ('22222222-2222-4222-8222-222222222222');
    insert into public.work_tasks (id, workspace_id, status)
    values ('33333333-3333-4333-8333-333333333333', '22222222-2222-4222-8222-222222222222', 'todo');
    insert into public.weekly_planner_personal_sort_preferences (user_id, workspace_id, filter_key, task_id, position)
    values ('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', 'open', '33333333-3333-4333-8333-333333333333', 4);
  `);
  await db.exec(correctionMigration);
  await db.exec(correctionMigration);
  const retained = await db.query(`
    select position from public.weekly_planner_personal_sort_preferences
    where task_id = '33333333-3333-4333-8333-333333333333'
  `);
  assert.deepEqual(retained.rows, [{ position: 4 }]);

  const functions = await db.query(`
    select proname from pg_proc
    where pronamespace = 'public'::regnamespace
      and proname in (
        'save_weekly_planner_personal_sort',
        'reset_weekly_planner_personal_sort',
        'undo_weekly_planner_personal_sort'
      )
  `);
  assert.deepEqual(functions.rows.map((row) => row.proname).sort(), [
    "reset_weekly_planner_personal_sort",
    "save_weekly_planner_personal_sort",
    "undo_weekly_planner_personal_sort",
  ]);

  const actorId = "11111111-1111-4111-8111-111111111111";
  const workspaceId = "22222222-2222-4222-8222-222222222222";
  const firstTask = "33333333-3333-4333-8333-333333333333";
  const secondTask = "44444444-4444-4444-8444-444444444444";
  const outsideTask = "88888888-8888-4888-8888-888888888888";
  const bucketTasks = {
    in_progress: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    in_review: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    revision: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    completed: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  };
  const tabId = "tab-one";
  const sessionId = "55555555-5555-4555-8555-555555555555";
  await db.exec(`
    insert into public.work_tasks (id, workspace_id, status)
    values
      ('${secondTask}', '${workspaceId}', 'todo'),
      ('${bucketTasks.in_progress}', '${workspaceId}', 'in_progress'),
      ('${bucketTasks.in_review}', '${workspaceId}', 'review'),
      ('${bucketTasks.revision}', '${workspaceId}', 'revision'),
      ('${bucketTasks.completed}', '${workspaceId}', 'done'),
      ('${outsideTask}', '99999999-9999-4999-8999-999999999999', 'todo');
    select set_config('request.jwt.claim.sub', '${actorId}', false);
    select set_config('request.jwt.claims', '{"session_id":"${sessionId}"}', false);
  `);
  const saved = await db.query(`
    select public.save_weekly_planner_personal_sort(
      '${workspaceId}', 'open', '${tabId}',
      array['${firstTask}'::uuid,'${secondTask}'::uuid], 0, 'drag'
    ) as result
  `);
  assert.equal(saved.rows[0].result.version, 1);
  assert.ok(Date.parse(saved.rows[0].result.undo.expires_at) - Date.now() <= 10000);
  const savedOrder = await db.query(`
    select task_id from public.weekly_planner_personal_sort_preferences
    where user_id = '${actorId}' and workspace_id = '${workspaceId}' and filter_key = 'open'
    order by position
  `);
  assert.deepEqual(savedOrder.rows.map((row) => row.task_id), [firstTask, secondTask]);

  await assert.rejects(() => db.query(`
    select public.save_weekly_planner_personal_sort(
      '${workspaceId}', 'open', '${tabId}',
      array['${firstTask}'::uuid,'${firstTask}'::uuid], 1, 'drag'
    )
  `), /duplicate_sort_task_ids/);
  await assert.rejects(() => db.query(`
    select public.save_weekly_planner_personal_sort(
      '${workspaceId}', 'open', '${tabId}',
      array['${firstTask}'::uuid,'${secondTask}'::uuid], 0, 'drag'
    )
  `), /sorting_conflict/);
  await assert.rejects(() => db.query(`
    select public.save_weekly_planner_personal_sort(
      '${workspaceId}', 'open', '${tabId}',
      array['${secondTask}'::uuid,'${outsideTask}'::uuid], 1, 'drag'
    )
  `), /sort_task_bucket_mismatch/);
  await assert.rejects(() => db.query(`
    select public.save_weekly_planner_personal_sort(
      '${workspaceId}', 'in_progress', '${tabId}',
      array['${firstTask}'::uuid,'${secondTask}'::uuid], 0, 'drag'
    )
  `), /sort_task_bucket_mismatch/);

  const secondSave = await db.query(`
    select public.save_weekly_planner_personal_sort(
      '${workspaceId}', 'open', '${tabId}',
      array['${secondTask}'::uuid,'${firstTask}'::uuid], 1, 'move_up'
    ) as result
  `);
  const firstUndoId = saved.rows[0].result.undo.id;
  const secondUndoId = secondSave.rows[0].result.undo.id;
  await assert.rejects(() => db.query(`
    select public.undo_weekly_planner_personal_sort('${workspaceId}', 'another-tab', '${secondUndoId}')
  `), /undo_unavailable/);
  await db.query(`select set_config('request.jwt.claims', '{"session_id":"77777777-7777-4777-8777-777777777777"}', false)`);
  await assert.rejects(() => db.query(`
    select public.undo_weekly_planner_personal_sort('${workspaceId}', '${tabId}', '${secondUndoId}')
  `), /undo_unavailable/);
  await db.query(`select set_config('request.jwt.claims', '{"session_id":"${sessionId}"}', false)`);
  await db.query(`
    select public.undo_weekly_planner_personal_sort('${workspaceId}', '${tabId}', '${secondUndoId}')
  `);
  const afterSecondUndo = await db.query(`
    select task_id from public.weekly_planner_personal_sort_preferences
    where user_id = '${actorId}' and workspace_id = '${workspaceId}' and filter_key = 'open'
    order by position
  `);
  assert.deepEqual(afterSecondUndo.rows.map((row) => row.task_id), [firstTask, secondTask]);
  await db.query(`
    select public.undo_weekly_planner_personal_sort('${workspaceId}', '${tabId}', '${firstUndoId}')
  `);
  const afterFirstUndo = await db.query(`
    select task_id from public.weekly_planner_personal_sort_preferences
    where user_id = '${actorId}' and workspace_id = '${workspaceId}' and filter_key = 'open'
    order by position
  `);
  assert.deepEqual(afterFirstUndo.rows.map((row) => row.task_id), [secondTask, firstTask]);
  await assert.rejects(() => db.query(`
    select public.undo_weekly_planner_personal_sort('${workspaceId}', 'another-tab', '${firstUndoId}')
  `), /undo_unavailable/);

  const reset = await db.query(`
    select public.reset_weekly_planner_personal_sort(
      '${workspaceId}', 'open', '${tabId}', '{"open":4}'::jsonb
    ) as result
  `);
  assert.equal(reset.rows[0].result.versions.open, 5);
  const resetUndoId = reset.rows[0].result.undo.id;
  const resetOrder = await db.query(`
    select task_id from public.weekly_planner_personal_sort_preferences
    where user_id = '${actorId}' and workspace_id = '${workspaceId}' and filter_key = 'open'
    order by position
  `);
  assert.deepEqual(resetOrder.rows.map((row) => row.task_id), [secondTask, firstTask]);

  await db.query(`
    select public.undo_weekly_planner_personal_sort('${workspaceId}', '${tabId}', '${resetUndoId}')
  `);
  const restoredOrder = await db.query(`
    select task_id from public.weekly_planner_personal_sort_preferences
    where user_id = '${actorId}' and workspace_id = '${workspaceId}' and filter_key = 'open'
    order by position
  `);
  assert.deepEqual(restoredOrder.rows.map((row) => row.task_id), [secondTask, firstTask]);
  await assert.rejects(() => db.query(`
    select public.undo_weekly_planner_personal_sort('${workspaceId}', '${tabId}', '${resetUndoId}')
  `), /undo_unavailable/);

  const resetAll = await db.query(`
    select public.reset_weekly_planner_personal_sort(
      '${workspaceId}', 'all', '${tabId}',
      '{"open":6,"in_progress":0,"in_review":0,"revision":0,"completed":0}'::jsonb
    ) as result
  `);
  assert.equal(Object.keys(resetAll.rows[0].result.versions).length, 5);
  const resetAllUndoId = resetAll.rows[0].result.undo.id;
  await db.query(`
    select public.undo_weekly_planner_personal_sort('${workspaceId}', '${tabId}', '${resetAllUndoId}')
  `);
  const restoredAfterResetAll = await db.query(`
    select task_id from public.weekly_planner_personal_sort_preferences
    where user_id = '${actorId}' and workspace_id = '${workspaceId}' and filter_key = 'open'
    order by position
  `);
  assert.deepEqual(restoredAfterResetAll.rows.map((row) => row.task_id), [secondTask, firstTask]);
  for (const [bucket, taskId] of Object.entries(bucketTasks)) {
    const restoredBucket = await db.query(`
      select task_id from public.weekly_planner_personal_sort_preferences
      where user_id = '${actorId}' and workspace_id = '${workspaceId}' and filter_key = '${bucket}'
      order by position
    `);
    assert.deepEqual(restoredBucket.rows.map((row) => row.task_id), [taskId]);
  }

  const expiredUndoId = "66666666-6666-4666-8666-666666666666";
  await db.exec(`
    insert into public.weekly_planner_sort_undo
      (id,user_id,workspace_id,tab_id,filter_key,action_type,before_task_ids,after_task_ids,
       expected_version,expected_versions,auth_session_id,created_at,expires_at)
    values (
      '${expiredUndoId}','${actorId}','${workspaceId}','${tabId}','open','drag',
      '{}'::uuid[],'{}'::uuid[],9,'{"open":9}'::jsonb,'${sessionId}',
      now()-interval '2 seconds',now()-interval '1 second'
    )
  `);
  await assert.rejects(() => db.query(`
    select public.undo_weekly_planner_personal_sort('${workspaceId}', '${tabId}', '${expiredUndoId}')
  `), /undo_unavailable/);

  await db.exec("set role authenticated");
  await db.query(`select set_config('request.jwt.claim.sub', '77777777-7777-4777-8777-777777777777', false)`);
  const isolated = await db.query(`
    select count(*)::integer as count
      from public.weekly_planner_personal_sort_preferences
     where user_id = '${actorId}'
  `);
  assert.equal(isolated.rows[0].count, 0);
  await db.exec("reset role");
  const tablePrivileges = await db.query(`
    select
      has_table_privilege('authenticated', 'public.weekly_planner_personal_sort_preferences', 'SELECT') as can_select,
      has_table_privilege('authenticated', 'public.weekly_planner_personal_sort_preferences', 'INSERT') as can_insert
  `);
  assert.deepEqual(tablePrivileges.rows[0], { can_select: true, can_insert: false });
  const rpcPrivileges = await db.query(`
    select
      has_function_privilege('authenticated', 'public.save_weekly_planner_personal_sort(uuid,text,text,uuid[],bigint,text)', 'EXECUTE') as auth_can_execute,
      has_function_privilege('anon', 'public.save_weekly_planner_personal_sort(uuid,text,text,uuid[],bigint,text)', 'EXECUTE') as anon_can_execute
  `);
  assert.deepEqual(rpcPrivileges.rows[0], { auth_can_execute: true, anon_can_execute: false });
  const functionSecurity = await db.query(`
    select prosecdef, proconfig
      from pg_proc
     where oid = 'public.save_weekly_planner_personal_sort(uuid,text,text,uuid[],bigint,text)'::regprocedure
  `);
  assert.equal(functionSecurity.rows[0].prosecdef, true);
  assert.ok(functionSecurity.rows[0].proconfig.includes('search_path=""'));
});
