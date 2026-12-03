-- Add the server-validated sorting operations to the manually provisioned,
-- legacy-filter tables without dropping tables or existing preference rows.

alter table public.weekly_planner_personal_sort_preferences
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

alter table public.weekly_planner_sort_versions
  add column if not exists version bigint not null default 0,
  add column if not exists updated_at timestamptz not null default now();

alter table public.weekly_planner_sort_undo
  add column if not exists before_task_ids uuid[] not null default '{}'::uuid[],
  add column if not exists after_task_ids uuid[] not null default '{}'::uuid[],
  add column if not exists before_filter_orders jsonb not null default '{}'::jsonb,
  add column if not exists after_filter_orders jsonb not null default '{}'::jsonb,
  add column if not exists expected_version bigint not null default 0,
  add column if not exists expected_versions jsonb not null default '{}'::jsonb,
  add column if not exists auth_session_id uuid,
  add column if not exists stack_order bigserial,
  add column if not exists undone_at timestamptz;
alter table public.weekly_planner_sort_undo alter column stack_order set not null;

create unique index if not exists weekly_planner_personal_sort_task_unique
  on public.weekly_planner_personal_sort_preferences (user_id, workspace_id, filter_key, task_id);
create unique index if not exists weekly_planner_sort_version_unique
  on public.weekly_planner_sort_versions (user_id, workspace_id, filter_key);
create index if not exists weekly_planner_personal_sort_order_idx
  on public.weekly_planner_personal_sort_preferences (user_id, workspace_id, filter_key, position, task_id);
create index if not exists weekly_planner_sort_undo_stack_idx
  on public.weekly_planner_sort_undo (user_id, workspace_id, tab_id, auth_session_id, stack_order desc)
  where undone_at is null;

-- A unique position index makes an atomic reorder impossible when two rows
-- exchange positions. Task identity remains unique; the RPC writes positions
-- in a single transaction and readers use task_id as a deterministic tie-breaker.
drop index if exists public.weekly_planner_personal_sort_position_unique;

alter table public.weekly_planner_personal_sort_preferences enable row level security;
alter table public.weekly_planner_sort_versions enable row level security;
alter table public.weekly_planner_sort_undo enable row level security;

do $$
declare
  policy_row record;
begin
  for policy_row in
    select schemaname, tablename, policyname
      from pg_policies
     where schemaname = 'public'
       and tablename in (
         'weekly_planner_personal_sort_preferences',
         'weekly_planner_sort_versions',
         'weekly_planner_sort_undo'
       )
  loop
    execute format('drop policy %I on %I.%I', policy_row.policyname, policy_row.schemaname, policy_row.tablename);
  end loop;
end
$$;

create policy weekly_planner_sort_preferences_read_own
  on public.weekly_planner_personal_sort_preferences
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.agency_members member
       where member.id = (select auth.uid()) and member.is_active
    )
  );
create policy weekly_planner_sort_versions_read_own
  on public.weekly_planner_sort_versions
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.agency_members member
       where member.id = (select auth.uid()) and member.is_active
    )
  );
create policy weekly_planner_sort_undo_read_own
  on public.weekly_planner_sort_undo
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.agency_members member
       where member.id = (select auth.uid()) and member.is_active
    )
  );

revoke all on table public.weekly_planner_personal_sort_preferences from public, anon, authenticated;
revoke all on table public.weekly_planner_sort_versions from public, anon, authenticated;
revoke all on table public.weekly_planner_sort_undo from public, anon, authenticated;
grant select on table public.weekly_planner_personal_sort_preferences to authenticated;
grant select on table public.weekly_planner_sort_versions to authenticated;
grant select on table public.weekly_planner_sort_undo to authenticated;

create or replace function public.save_weekly_planner_personal_sort(
  p_workspace_id uuid,
  p_bucket_key text,
  p_tab_id text,
  p_task_ids uuid[],
  p_expected_version bigint,
  p_action_type text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_session_id uuid := nullif((select auth.jwt() ->> 'session_id'), '')::uuid;
  v_status text;
  v_current_version bigint;
  v_next_version bigint;
  v_before_ids uuid[];
  v_undo_id uuid;
  v_expires_at timestamptz;
  v_distinct_count integer;
  v_task_count integer;
begin
  if v_actor is null or v_session_id is null then
    raise exception 'active_agency_membership_required';
  end if;
  perform member.id from public.agency_members member
   where member.id = v_actor and member.is_active
   for share;
  if not found then raise exception 'active_agency_membership_required'; end if;
  perform workspace.id from public.agency_settings workspace
   where workspace.id = p_workspace_id and workspace.is_singleton
   for share;
  if not found then
    raise exception 'invalid_workspace';
  end if;
  if p_bucket_key is null or p_bucket_key not in ('open', 'in_progress', 'in_review', 'revision', 'completed') then
    raise exception 'invalid_sort_bucket';
  end if;
  if p_tab_id is null or length(trim(p_tab_id)) not between 1 and 128 then
    raise exception 'invalid_sort_tab';
  end if;
  if p_action_type is null or p_action_type not in ('drag', 'move_up', 'move_down') then
    raise exception 'invalid_sort_action';
  end if;
  if p_expected_version is null or p_expected_version < 0 then
    raise exception 'expected_sort_version_required';
  end if;
  v_status := case p_bucket_key
    when 'open' then 'todo'
    when 'in_progress' then 'in_progress'
    when 'in_review' then 'review'
    when 'revision' then 'revision'
    when 'completed' then 'done'
  end;
  if p_task_ids is null then raise exception 'invalid_sort_task_ids'; end if;
  perform task.id from public.work_tasks task
   where task.workspace_id = p_workspace_id
     and task.status::text = v_status
     and task.id = any(p_task_ids)
   order by task.id
   for share;
  select count(distinct task_id)::integer into v_distinct_count
    from unnest(p_task_ids) as task_id;
  if v_distinct_count <> cardinality(p_task_ids) then
    raise exception 'duplicate_sort_task_ids';
  end if;
  select count(*)::integer into v_task_count
    from public.work_tasks task
   where task.workspace_id = p_workspace_id and task.status::text = v_status;
  if v_task_count <> cardinality(p_task_ids)
     or exists (
       select 1 from unnest(p_task_ids) supplied(task_id)
        where not exists (
          select 1 from public.work_tasks task
           where task.id = supplied.task_id
             and task.workspace_id = p_workspace_id
             and task.status::text = v_status
        )
     ) then
    raise exception 'sort_task_bucket_mismatch';
  end if;

  insert into public.weekly_planner_sort_versions (user_id, workspace_id, filter_key, version)
  values (v_actor, p_workspace_id, p_bucket_key, 0)
  on conflict (user_id, workspace_id, filter_key) do nothing;
  select version into v_current_version
    from public.weekly_planner_sort_versions
   where user_id = v_actor and workspace_id = p_workspace_id and filter_key = p_bucket_key
   for update;
  if v_current_version <> p_expected_version then raise exception 'sorting_conflict'; end if;

  select coalesce(array_agg(task.id order by
      (preference.position is not null),
      preference.position,
      task.created_at desc,
      task.due_date,
      task.id
    ), '{}'::uuid[])
    into v_before_ids
    from public.work_tasks task
    left join public.weekly_planner_personal_sort_preferences preference
      on preference.user_id = v_actor
     and preference.workspace_id = p_workspace_id
     and preference.filter_key = p_bucket_key
     and preference.task_id = task.id
   where task.workspace_id = p_workspace_id and task.status::text = v_status;

  update public.weekly_planner_personal_sort_preferences preference
     set position = requested.ordinality - 1,
         updated_at = now()
    from unnest(p_task_ids) with ordinality requested(task_id, ordinality)
   where preference.user_id = v_actor
     and preference.workspace_id = p_workspace_id
     and preference.filter_key = p_bucket_key
     and preference.task_id = requested.task_id;
  insert into public.weekly_planner_personal_sort_preferences
    (user_id, workspace_id, filter_key, task_id, position)
  select v_actor, p_workspace_id, p_bucket_key, requested.task_id, requested.ordinality - 1
    from unnest(p_task_ids) with ordinality requested(task_id, ordinality)
   where not exists (
     select 1 from public.weekly_planner_personal_sort_preferences preference
      where preference.user_id = v_actor
        and preference.workspace_id = p_workspace_id
        and preference.filter_key = p_bucket_key
        and preference.task_id = requested.task_id
   );

  v_next_version := v_current_version + 1;
  update public.weekly_planner_sort_versions
     set version = v_next_version, updated_at = now()
   where user_id = v_actor and workspace_id = p_workspace_id and filter_key = p_bucket_key;
  v_expires_at := now() + interval '10 seconds';
  insert into public.weekly_planner_sort_undo (
    user_id, workspace_id, tab_id, filter_key, action_type,
    before_task_ids, after_task_ids, expected_version, expected_versions,
    auth_session_id, expires_at
  ) values (
    v_actor, p_workspace_id, p_tab_id, p_bucket_key, p_action_type,
    v_before_ids, p_task_ids, v_next_version,
    jsonb_build_object(p_bucket_key, v_next_version),
    v_session_id, v_expires_at
  ) returning id into v_undo_id;

  return jsonb_build_object(
    'bucket_key', p_bucket_key,
    'task_ids', to_jsonb(p_task_ids),
    'version', v_next_version,
    'undo', jsonb_build_object('id', v_undo_id, 'expires_at', v_expires_at)
  );
end;
$$;

create or replace function public.reset_weekly_planner_personal_sort(
  p_workspace_id uuid,
  p_bucket_key text,
  p_tab_id text,
  p_expected_versions jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_session_id uuid := nullif((select auth.jwt() ->> 'session_id'), '')::uuid;
  v_bucket text;
  v_status text;
  v_current_version bigint;
  v_next_version bigint;
  v_before_ids uuid[];
  v_before_orders jsonb := '{}'::jsonb;
  v_next_versions jsonb := '{}'::jsonb;
  v_undo_id uuid;
  v_expires_at timestamptz;
  v_action text;
  v_filter_key text;
  v_buckets text[];
begin
  if v_actor is null or v_session_id is null then
    raise exception 'active_agency_membership_required';
  end if;
  perform member.id from public.agency_members member
   where member.id = v_actor and member.is_active
   for share;
  if not found then raise exception 'active_agency_membership_required'; end if;
  perform workspace.id from public.agency_settings workspace
   where workspace.id = p_workspace_id and workspace.is_singleton
   for share;
  if not found then
    raise exception 'invalid_workspace';
  end if;
  if p_tab_id is null or length(trim(p_tab_id)) not between 1 and 128 then
    raise exception 'invalid_sort_tab';
  end if;
  if p_bucket_key is null or p_bucket_key not in ('open', 'in_progress', 'in_review', 'revision', 'completed', 'all') then
    raise exception 'invalid_sort_bucket';
  end if;
  if p_expected_versions is null or jsonb_typeof(p_expected_versions) <> 'object' then
    raise exception 'expected_sort_version_required';
  end if;
  if p_bucket_key <> 'all' and p_expected_versions ->> p_bucket_key is null then
    raise exception 'expected_sort_version_required';
  end if;
  if p_bucket_key <> 'all' and (
    jsonb_typeof(p_expected_versions -> p_bucket_key) is distinct from 'number'
    or (p_expected_versions ->> p_bucket_key) !~ '^(0|[1-9][0-9]*)$'
  ) then
    raise exception 'expected_sort_version_required';
  end if;
  if p_bucket_key = 'all' and exists (
    select 1 from unnest(array['open','in_progress','in_review','revision','completed']::text[]) key
     where jsonb_typeof(p_expected_versions -> key) is distinct from 'number'
        or (p_expected_versions ->> key) !~ '^(0|[1-9][0-9]*)$'
  ) then
    raise exception 'expected_sort_version_required';
  end if;

  v_action := case when p_bucket_key = 'all' then 'reset_all' else 'reset_current' end;
  v_filter_key := case when p_bucket_key = 'all' then 'all_filters' else p_bucket_key end;
  v_buckets := case
    when p_bucket_key = 'all' then array['open','in_progress','in_review','revision','completed']::text[]
    else array[p_bucket_key]::text[]
  end;

  perform task.id from public.work_tasks task
   where task.workspace_id = p_workspace_id
     and task.status::text in ('todo','in_progress','review','revision','done')
   order by task.id
   for share;

  foreach v_bucket in array v_buckets
  loop
    insert into public.weekly_planner_sort_versions (user_id, workspace_id, filter_key, version)
    values (v_actor, p_workspace_id, v_bucket, 0)
    on conflict (user_id, workspace_id, filter_key) do nothing;
  end loop;
  foreach v_bucket in array v_buckets
  loop
    select version into v_current_version
      from public.weekly_planner_sort_versions
     where user_id = v_actor and workspace_id = p_workspace_id and filter_key = v_bucket
     for update;
    if v_current_version <> (p_expected_versions ->> v_bucket)::bigint then
      raise exception 'sorting_conflict';
    end if;
    v_next_version := v_current_version + 1;
    update public.weekly_planner_sort_versions
       set version = v_next_version, updated_at = now()
     where user_id = v_actor and workspace_id = p_workspace_id and filter_key = v_bucket;
    v_next_versions := v_next_versions || jsonb_build_object(v_bucket, v_next_version);

    v_status := case v_bucket
      when 'open' then 'todo'
      when 'in_progress' then 'in_progress'
      when 'in_review' then 'review'
      when 'revision' then 'revision'
      when 'completed' then 'done'
    end;
    perform task.id from public.work_tasks task
     where task.workspace_id = p_workspace_id and task.status::text = v_status
     order by task.id
     for share;
    select coalesce(array_agg(task.id order by
        (preference.position is not null),
        preference.position,
        task.created_at desc,
        task.due_date,
        task.id
      ), '{}'::uuid[])
      into v_before_ids
      from public.work_tasks task
      left join public.weekly_planner_personal_sort_preferences preference
        on preference.user_id = v_actor
       and preference.workspace_id = p_workspace_id
       and preference.filter_key = v_bucket
       and preference.task_id = task.id
     where task.workspace_id = p_workspace_id and task.status::text = v_status;
    v_before_orders := v_before_orders || jsonb_build_object(v_bucket, to_jsonb(v_before_ids));
    delete from public.weekly_planner_personal_sort_preferences preference
     where preference.user_id = v_actor
       and preference.workspace_id = p_workspace_id
       and preference.filter_key = v_bucket
       and exists (
         select 1 from public.work_tasks task
          where task.id = preference.task_id
            and task.workspace_id = p_workspace_id
            and task.status::text = v_status
       );
    insert into public.weekly_planner_personal_sort_preferences
      (user_id, workspace_id, filter_key, task_id, position)
    select v_actor, p_workspace_id, v_bucket, task.id,
           (row_number() over (order by task.due_date, task.created_at desc, task.id) - 1)::integer
      from public.work_tasks task
     where task.workspace_id = p_workspace_id and task.status::text = v_status;
  end loop;

  v_expires_at := now() + interval '10 seconds';
  insert into public.weekly_planner_sort_undo (
    user_id, workspace_id, tab_id, filter_key, action_type,
    before_task_ids, after_task_ids, before_filter_orders, after_filter_orders,
    expected_version, expected_versions, auth_session_id, expires_at
  ) values (
    v_actor, p_workspace_id, p_tab_id, v_filter_key, v_action,
    case when p_bucket_key = 'all' then '{}'::uuid[] else v_before_ids end,
    '{}'::uuid[], v_before_orders, '{}'::jsonb,
    coalesce((v_next_versions ->> p_bucket_key)::bigint, 0),
    v_next_versions, v_session_id, v_expires_at
  ) returning id into v_undo_id;

  return jsonb_build_object(
    'bucket_key', p_bucket_key,
    'versions', v_next_versions,
    'undo', jsonb_build_object('id', v_undo_id, 'expires_at', v_expires_at)
  );
end;
$$;

create or replace function public.undo_weekly_planner_personal_sort(
  p_workspace_id uuid,
  p_tab_id text,
  p_undo_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_session_id uuid := nullif((select auth.jwt() ->> 'session_id'), '')::uuid;
  v_undo public.weekly_planner_sort_undo%rowtype;
  v_bucket text;
  v_status text;
  v_expected bigint;
  v_current bigint;
  v_ids uuid[];
  v_json_ids jsonb;
  v_new_versions jsonb := '{}'::jsonb;
begin
  if v_actor is null or v_session_id is null then
    raise exception 'active_agency_membership_required';
  end if;
  perform member.id from public.agency_members member
   where member.id = v_actor and member.is_active
   for share;
  if not found then raise exception 'active_agency_membership_required'; end if;
  perform workspace.id from public.agency_settings workspace
   where workspace.id = p_workspace_id and workspace.is_singleton
   for share;
  if not found then
    raise exception 'invalid_workspace';
  end if;
  if p_tab_id is null or length(trim(p_tab_id)) not between 1 and 128 then
    raise exception 'invalid_sort_tab';
  end if;

  select * into v_undo
    from public.weekly_planner_sort_undo action
   where action.user_id = v_actor
     and action.workspace_id = p_workspace_id
     and action.tab_id = p_tab_id
     and action.auth_session_id = v_session_id
     and action.undone_at is null
     and action.expires_at > now()
   order by action.stack_order desc
   limit 1
   for update;
  if not found or v_undo.id <> p_undo_id then raise exception 'undo_unavailable'; end if;

  if v_undo.action_type = 'reset_all' then
    perform task.id from public.work_tasks task
     where task.workspace_id = p_workspace_id
       and task.status::text in ('todo','in_progress','review','revision','done')
     order by task.id
     for share;
  else
    v_bucket := v_undo.filter_key;
    if v_bucket not in ('open','in_progress','in_review','revision','completed') then
      raise exception 'undo_unavailable';
    end if;
    v_status := case v_bucket
      when 'open' then 'todo'
      when 'in_progress' then 'in_progress'
      when 'in_review' then 'review'
      when 'revision' then 'revision'
      when 'completed' then 'done'
    end;
    perform task.id from public.work_tasks task
     where task.workspace_id = p_workspace_id
       and (task.status::text = v_status or task.id = any(v_undo.before_task_ids))
     order by task.id
     for share;
  end if;

  if v_undo.action_type = 'reset_all' then
    foreach v_bucket in array array['open','in_progress','in_review','revision','completed']::text[]
    loop
      select version into v_current
        from public.weekly_planner_sort_versions
       where user_id = v_actor and workspace_id = p_workspace_id and filter_key = v_bucket
       for update;
      if v_current is distinct from (v_undo.expected_versions ->> v_bucket)::bigint then
        raise exception 'sorting_conflict';
      end if;
    end loop;
    foreach v_bucket in array array['open','in_progress','in_review','revision','completed']::text[]
    loop
      v_status := case v_bucket
        when 'open' then 'todo'
        when 'in_progress' then 'in_progress'
        when 'in_review' then 'review'
        when 'revision' then 'revision'
        when 'completed' then 'done'
      end;
      v_json_ids := coalesce(v_undo.before_filter_orders -> v_bucket, '[]'::jsonb);
      perform task.id
        from public.work_tasks task
       where task.id in (
         select item.task_id::uuid from jsonb_array_elements_text(v_json_ids) item(task_id)
       )
       order by task.id
       for share;
      if exists (
        select 1 from jsonb_array_elements_text(v_json_ids) item(task_id)
         where not exists (
           select 1 from public.work_tasks task
            where task.id = item.task_id::uuid
              and task.workspace_id = p_workspace_id
              and task.status::text = v_status
         )
      ) then raise exception 'undo_task_bucket_mismatch'; end if;
      delete from public.weekly_planner_personal_sort_preferences preference
       where preference.user_id = v_actor
         and preference.workspace_id = p_workspace_id
         and preference.filter_key = v_bucket
         and exists (
           select 1 from public.work_tasks task
            where task.id = preference.task_id
              and task.workspace_id = p_workspace_id
              and task.status::text = v_status
         );
      insert into public.weekly_planner_personal_sort_preferences
        (user_id, workspace_id, filter_key, task_id, position)
      select v_actor, p_workspace_id, v_bucket, item.task_id::uuid, item.ordinality - 1
        from jsonb_array_elements_text(v_json_ids) with ordinality item(task_id, ordinality);
      update public.weekly_planner_sort_versions
         set version = version + 1, updated_at = now()
       where user_id = v_actor and workspace_id = p_workspace_id and filter_key = v_bucket
       returning version into v_current;
      v_new_versions := v_new_versions || jsonb_build_object(v_bucket, v_current);
    end loop;
  else
    select version into v_current
      from public.weekly_planner_sort_versions
     where user_id = v_actor and workspace_id = p_workspace_id and filter_key = v_bucket
     for update;
    if v_current is distinct from v_undo.expected_version then raise exception 'sorting_conflict'; end if;
    v_ids := v_undo.before_task_ids;
    perform task.id from public.work_tasks task
     where task.id = any(v_ids)
     order by task.id
     for share;
    if exists (
      select 1 from unnest(v_ids) item(task_id)
       where not exists (
         select 1 from public.work_tasks task
          where task.id = item.task_id
            and task.workspace_id = p_workspace_id
            and task.status::text = v_status
       )
    ) then raise exception 'undo_task_bucket_mismatch'; end if;
    delete from public.weekly_planner_personal_sort_preferences preference
     where preference.user_id = v_actor
       and preference.workspace_id = p_workspace_id
       and preference.filter_key = v_bucket
       and exists (
         select 1 from public.work_tasks task
          where task.id = preference.task_id
            and task.workspace_id = p_workspace_id
            and task.status::text = v_status
       );
    insert into public.weekly_planner_personal_sort_preferences
      (user_id, workspace_id, filter_key, task_id, position)
    select v_actor, p_workspace_id, v_bucket, item.task_id, item.ordinality - 1
      from unnest(v_ids) with ordinality item(task_id, ordinality);
    update public.weekly_planner_sort_versions
       set version = version + 1, updated_at = now()
     where user_id = v_actor and workspace_id = p_workspace_id and filter_key = v_bucket
     returning version into v_current;
    v_new_versions := jsonb_build_object(v_bucket, v_current);
  end if;

  update public.weekly_planner_sort_undo set undone_at = now() where id = v_undo.id;
  if v_undo.action_type = 'reset_all' then
    update public.weekly_planner_sort_undo action
       set expected_versions = action.expected_versions || v_new_versions,
           expected_version = case
             when action.filter_key in ('open','in_progress','in_review','revision','completed')
               then (v_new_versions ->> action.filter_key)::bigint
             else action.expected_version
           end
     where action.user_id = v_actor
       and action.workspace_id = p_workspace_id
       and action.tab_id = p_tab_id
       and action.auth_session_id = v_session_id
       and action.undone_at is null
       and action.expires_at > now()
       and action.stack_order < v_undo.stack_order;
  else
    update public.weekly_planner_sort_undo action
       set expected_versions = action.expected_versions || jsonb_build_object(v_bucket, v_current),
           expected_version = case
             when action.filter_key = v_bucket then v_current
             else action.expected_version
           end
     where action.user_id = v_actor
       and action.workspace_id = p_workspace_id
       and action.tab_id = p_tab_id
       and action.auth_session_id = v_session_id
       and action.undone_at is null
       and action.expires_at > now()
       and action.expected_versions ? v_bucket
       and action.stack_order < v_undo.stack_order;
  end if;
  return jsonb_build_object('undo_id', v_undo.id, 'versions', v_new_versions, 'undone', true);
end;
$$;

revoke all on function public.save_weekly_planner_personal_sort(uuid, text, text, uuid[], bigint, text) from public, anon;
revoke all on function public.reset_weekly_planner_personal_sort(uuid, text, text, jsonb) from public, anon;
revoke all on function public.undo_weekly_planner_personal_sort(uuid, text, uuid) from public, anon;
grant execute on function public.save_weekly_planner_personal_sort(uuid, text, text, uuid[], bigint, text) to authenticated;
grant execute on function public.reset_weekly_planner_personal_sort(uuid, text, text, jsonb) to authenticated;
grant execute on function public.undo_weekly_planner_personal_sort(uuid, text, uuid) to authenticated;
