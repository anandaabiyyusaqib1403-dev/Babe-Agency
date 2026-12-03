do $$
declare
  planner_tables text[] := array[
    'work_tasks',
    'work_task_collaborators',
    'work_task_checklists',
    'work_task_activities',
    'work_task_attachments',
    'work_task_notifications'
  ];
  table_name text;
begin
  foreach table_name in array planner_tables loop
    if not exists (
      select 1
        from pg_class c
       where c.oid = to_regclass('public.' || quote_ident(table_name))
         and c.relrowsecurity
    ) then
      raise exception 'RLS is not enabled for public.%', table_name;
    end if;
  end loop;

  if not has_function_privilege(
    'authenticated',
    'public.create_work_task_with_details(uuid,text,text,public.work_task_scope,uuid,uuid[],text[],date,date,public.work_task_priority)',
    'EXECUTE'
  ) then
    raise exception 'Authenticated members cannot create planner tasks';
  end if;
  if has_function_privilege(
    'anon',
    'public.create_work_task_with_details(uuid,text,text,public.work_task_scope,uuid,uuid[],text[],date,date,public.work_task_priority)',
    'EXECUTE'
  ) then
    raise exception 'Anonymous users can create planner tasks';
  end if;
  if has_function_privilege('authenticated', 'public.record_work_task_change()', 'EXECUTE') then
    raise exception 'Authenticated users can invoke the internal task audit trigger';
  end if;

  if has_table_privilege('authenticated', 'public.work_task_activities', 'INSERT')
     or has_table_privilege('authenticated', 'public.work_task_activities', 'UPDATE')
     or has_table_privilege('authenticated', 'public.work_task_activities', 'DELETE') then
    raise exception 'Authenticated users can mutate immutable planner activity history';
  end if;

  if not exists (
    select 1 from pg_trigger
     where tgrelid = 'public.work_tasks'::regclass
       and tgname = 'work_tasks_completion_timestamp'
       and not tgisinternal
  ) then
    raise exception 'Task completion timestamp trigger is missing';
  end if;
  if not exists (
    select 1 from pg_trigger
     where tgrelid = 'public.work_tasks'::regclass
       and tgname = 'work_tasks_record_change'
       and not tgisinternal
  ) then
    raise exception 'Task activity and notification trigger is missing';
  end if;
  if not exists (
    select 1 from pg_indexes
     where schemaname = 'public'
       and indexname = 'work_task_notifications_event_unique'
  ) then
    raise exception 'Planner notification idempotency index is missing';
  end if;
  if not exists (
    select 1 from pg_indexes
     where schemaname = 'public'
       and indexname = 'work_task_checklists_task_title_unique'
       and indexdef ilike '%unique%lower(btrim(title))%'
  ) then
    raise exception 'Checklist titles are not unique within a task';
  end if;

  if (date '2026-11-08' - (extract(isodow from date '2026-11-08')::integer - 1)) <> date '2026-11-02' then
    raise exception 'Sunday-to-Monday planning week calculation failed';
  end if;
  if (date '2026-11-09' - (extract(isodow from date '2026-11-09')::integer - 1)) <> date '2026-11-09' then
    raise exception 'Monday planning week calculation failed';
  end if;
end;
$$;

select 'weekly work planner invariants passed' as result;
