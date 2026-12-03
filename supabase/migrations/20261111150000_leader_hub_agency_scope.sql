-- Give explicitly scoped Leaders agency-wide read access without team assignments.
-- The only default scope is team; no future Leader is granted agency scope.
-- Apply only after verifying the complete Staging catalog and migration ledger.
do $$
begin
  if to_regclass('public.agency_members') is null
    or to_regclass('public.agency_settings') is null
    or to_regclass('public.leader_access') is null
    or to_regclass('public.leader_teams') is null
    or to_regclass('public.leader_team_leaders') is null
    or to_regclass('public.leader_team_memberships') is null
    or to_regclass('public.leader_team_member_history') is null
    or to_regclass('public.announcements') is null
    or to_regclass('public.announcement_recipients') is null
    or to_regclass('public.announcement_delivery_logs') is null
    or to_regclass('public.leader_audit_logs') is null
    or to_regclass('public.leader_evaluations') is null
    or to_regclass('public.work_tasks') is null
    or to_regclass('public.push_notification_queue') is null then
    raise exception 'leader_hub_agency_scope_prerequisite_missing'
      using hint = 'Verify and reconcile the existing Staging workspace, Leader Hub, weekly planner, and Web Push migrations before applying this migration.';
  end if;
end;
$$;

begin;

alter table public.leader_access
  add column if not exists access_scope text not null default 'team';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.leader_access'::regclass
      and conname = 'leader_access_scope_check'
  ) then
    alter table public.leader_access
      add constraint leader_access_scope_check
      check (access_scope in ('team', 'agency'));
  end if;
end;
$$;

create or replace function public.is_agency_scoped_leader()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.agency_members member
    join public.leader_access access on access.member_id = member.id
    where member.id = (select auth.uid())
      and member.is_active
      and access.access_role = 'leader'
      and access.access_scope = 'agency'
  );
$$;

revoke all on function public.is_agency_scoped_leader() from public, anon;
grant execute on function public.is_agency_scoped_leader() to authenticated;

create or replace function public.can_access_leader_team(p_team uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.agency_members member
    join public.leader_access access on access.member_id = member.id
    where member.id = (select auth.uid())
      and member.is_active
      and access.access_role = 'super_admin'
  )
  or (select public.is_agency_scoped_leader())
  or exists (
    select 1
    from public.agency_members member
    join public.leader_access access on access.member_id = member.id
    join public.leader_team_leaders assignment on assignment.member_id = member.id
    join public.leader_teams team on team.id = assignment.team_id
    where member.id = (select auth.uid())
      and member.is_active
      and access.access_role = 'leader'
      and team.id = p_team
      and team.status = 'active'
  );
$$;

revoke all on function public.can_access_leader_team(uuid) from public, anon;
grant execute on function public.can_access_leader_team(uuid) to authenticated;

create or replace function public.can_manage_leader_team(p_team uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.agency_members member
    join public.leader_access access on access.member_id = member.id
    where member.id = (select auth.uid())
      and member.is_active
      and (
        access.access_role = 'super_admin'
        or (access.access_role = 'leader' and access.access_scope = 'agency')
        or exists (
          select 1 from public.leader_team_leaders assignment
          where assignment.team_id = p_team and assignment.member_id = member.id
        )
      )
  );
$$;

revoke all on function public.can_manage_leader_team(uuid) from public, anon;
grant execute on function public.can_manage_leader_team(uuid) to authenticated;

drop policy if exists leader_audit_read on public.leader_audit_logs;
create policy leader_audit_scoped_read on public.leader_audit_logs
  for select to authenticated
  using (
    (select public.is_leader_hub_user())
    and (
      (select public.is_leader_hub_super_admin())
      or (select public.is_agency_scoped_leader())
      or actor_id = (select auth.uid())
      or (team_id is not null and (select public.can_manage_leader_team(team_id)))
    )
  );

create or replace function public.get_leader_team_membership_counts(p_team_ids uuid[])
returns table (team_id uuid, membership_count bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select membership.team_id, count(*)
  from public.leader_team_memberships membership
  where membership.team_id = any(coalesce(p_team_ids, array[]::uuid[]))
    and membership.ended_at is null
  group by membership.team_id;
$$;

revoke all on function public.get_leader_team_membership_counts(uuid[]) from public, anon, service_role;
grant execute on function public.get_leader_team_membership_counts(uuid[]) to authenticated;

create or replace function public.get_leader_team_members(p_team uuid, p_limit integer default 25, p_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  members_json jsonb;
  total bigint;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if p_team is null or not public.can_access_leader_team(p_team)
    or not exists (select 1 from public.leader_teams where id = p_team and status = 'active') then
    raise exception 'leader_team_access_required';
  end if;
  if p_limit is null or p_limit not between 1 and 100
    or p_offset is null or p_offset not between 0 and 1000000 then
    raise exception 'invalid_member_directory_query';
  end if;
  select count(*) into total from public.leader_team_memberships membership
  where membership.team_id = p_team and membership.ended_at is null;
  select coalesce(jsonb_agg(to_jsonb(page)), '[]'::jsonb) into members_json
  from (
    select membership.id as membership_id, membership.member_id, member.full_name, member.is_active,
      membership.position, membership.department, membership.status, membership.joined_at
    from public.leader_team_memberships membership
    join public.agency_members member on member.id = membership.member_id
    where membership.team_id = p_team and membership.ended_at is null
    order by member.full_name, membership.id
    limit p_limit offset p_offset
  ) page;
  return jsonb_build_object('data', members_json, 'total', total);
end;
$$;

revoke all on function public.get_leader_team_members(uuid, integer, integer) from public, anon, service_role;
grant execute on function public.get_leader_team_members(uuid, integer, integer) to authenticated;

create or replace function public.get_leader_hub_overview(p_recent_limit integer default 10)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  overview jsonb;
  activities jsonb;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if not exists (
    select 1 from public.agency_members member
    join public.leader_access access on access.member_id = member.id
    where member.id = auth.uid() and member.is_active
      and (access.access_role = 'super_admin'
        or (access.access_role = 'leader' and access.access_scope = 'agency'))
  ) then raise exception 'agency_leader_access_required'; end if;
  if p_recent_limit is null or p_recent_limit not between 1 and 50 then
    raise exception 'invalid_overview_limit';
  end if;

  select jsonb_build_object(
    'activeTeams', (select count(*) from public.leader_teams where status = 'active'),
    'inactiveTeams', (select count(*) from public.leader_teams where status = 'inactive'),
    'activeMembers', (select count(*) from public.agency_members where is_active),
    'membersWithoutTeam', (
      select count(*) from public.agency_members member
      where member.is_active and not exists (
        select 1 from public.leader_team_memberships membership
        where membership.member_id = member.id and membership.status = 'active' and membership.ended_at is null
      )
    ),
    'publishedAnnouncements', (select count(*) from public.announcements where publication_status = 'published'),
    'scheduledAnnouncements', (select count(*) from public.announcements where publication_status = 'scheduled'),
    'evaluations', (select count(*) from public.leader_evaluations where status = 'finalized')
  ) into overview;

  select coalesce(jsonb_agg(to_jsonb(activity)), '[]'::jsonb) into activities
  from (
    select id, actor_id, action, resource_type, resource_id, team_id, created_at
    from public.leader_audit_logs order by created_at desc, id desc limit p_recent_limit
  ) activity;
  return overview || jsonb_build_object('recentActivities', activities);
end;
$$;

revoke all on function public.get_leader_hub_overview(integer) from public, anon, service_role;
grant execute on function public.get_leader_hub_overview(integer) to authenticated;

create index if not exists work_tasks_workspace_created_assignee_idx
  on public.work_tasks(workspace_id, created_at, assigned_to);
create index if not exists work_tasks_workspace_completed_assignee_idx
  on public.work_tasks(workspace_id, completed_at, assigned_to)
  where completed_at is not null;

create or replace function public.get_leader_task_performance(
  p_period_start date, p_period_end date, p_member uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  member_rows jsonb;
  completion_rows jsonb;
  has_source_data boolean;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if not exists (
    select 1 from public.agency_members member
    join public.leader_access access on access.member_id = member.id
    where member.id = auth.uid() and member.is_active
      and (access.access_role = 'super_admin'
        or (access.access_role = 'leader' and access.access_scope = 'agency'))
  ) then raise exception 'agency_leader_access_required'; end if;
  if p_period_start is null or p_period_end is null or p_period_end < p_period_start
    or p_period_end - p_period_start > 366 then raise exception 'invalid_performance_period'; end if;
  if p_member is not null and not exists (
    select 1 from public.agency_members member where member.id = p_member and member.is_active
  ) then raise exception 'active_agency_member_required'; end if;

  select exists (
    select 1 from public.work_tasks task
    join public.agency_settings settings on settings.id = task.workspace_id and settings.is_singleton
    where (p_member is null or task.assigned_to = p_member)
      and (
        (task.created_at >= (p_period_start::timestamp at time zone settings.timezone)
          and task.created_at < ((p_period_end + 1)::timestamp at time zone settings.timezone))
        or (task.completed_at >= (p_period_start::timestamp at time zone settings.timezone)
          and task.completed_at < ((p_period_end + 1)::timestamp at time zone settings.timezone))
        or task.status in ('todo', 'in_progress', 'review', 'revision')
      )
  ) into has_source_data;

  if not has_source_data then
    return jsonb_build_object('available', false, 'source', 'weekly_work_planner',
      'periodStart', p_period_start, 'periodEnd', p_period_end,
      'byMember', '[]'::jsonb, 'completionsByDate', '[]'::jsonb, 'teamMetricsAvailable', false);
  end if;

  select coalesce(jsonb_agg(to_jsonb(result) order by result.full_name, result.member_id), '[]'::jsonb)
  into member_rows
  from (
    select member.id as member_id, member.full_name,
      count(task.id) filter (
        where task.created_at >= (p_period_start::timestamp at time zone settings.timezone)
          and task.created_at < ((p_period_end + 1)::timestamp at time zone settings.timezone)
      ) as assigned_tasks,
      count(task.id) filter (
        where task.status = 'done'
          and task.completed_at >= (p_period_start::timestamp at time zone settings.timezone)
          and task.completed_at < ((p_period_end + 1)::timestamp at time zone settings.timezone)
      ) as completed_tasks,
      count(task.id) filter (where task.status in ('todo', 'in_progress', 'review', 'revision')) as current_open_tasks
    from public.agency_members member
    cross join public.agency_settings settings
    left join public.work_tasks task
      on task.assigned_to = member.id and task.workspace_id = settings.id
      and ((task.created_at >= (p_period_start::timestamp at time zone settings.timezone)
          and task.created_at < ((p_period_end + 1)::timestamp at time zone settings.timezone))
        or (task.completed_at >= (p_period_start::timestamp at time zone settings.timezone)
          and task.completed_at < ((p_period_end + 1)::timestamp at time zone settings.timezone))
        or task.status in ('todo', 'in_progress', 'review', 'revision'))
    where member.is_active and settings.is_singleton and (p_member is null or member.id = p_member)
    group by member.id, member.full_name, settings.timezone
  ) result;

  select coalesce(jsonb_agg(jsonb_build_object('date', completion_date, 'completedTasks', completed_count)
    order by completion_date), '[]'::jsonb)
  into completion_rows
  from (
    select (task.completed_at at time zone settings.timezone)::date as completion_date, count(*) as completed_count
    from public.work_tasks task
    join public.agency_settings settings on settings.id = task.workspace_id and settings.is_singleton
    where task.status = 'done' and task.completed_at is not null
      and task.completed_at >= (p_period_start::timestamp at time zone settings.timezone)
      and task.completed_at < ((p_period_end + 1)::timestamp at time zone settings.timezone)
      and (p_member is null or task.assigned_to = p_member)
    group by (task.completed_at at time zone settings.timezone)::date
  ) completion;

  return jsonb_build_object('available', true, 'source', 'weekly_work_planner',
    'periodStart', p_period_start, 'periodEnd', p_period_end,
    'byMember', member_rows, 'completionsByDate', completion_rows, 'teamMetricsAvailable', false);
end;
$$;

revoke all on function public.get_leader_task_performance(date, date, uuid) from public, anon, service_role;
grant execute on function public.get_leader_task_performance(date, date, uuid) to authenticated;

create or replace function public.create_leader_evaluation(
  p_team uuid, p_member uuid, p_period_start date, p_period_end date,
  p_ratings jsonb, p_observations text, p_strengths text,
  p_improvement_areas text, p_recommendations text, p_status text default 'draft'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  evaluation_id uuid;
  evaluation_values jsonb;
begin
  if actor is null then raise exception 'authentication_required'; end if;
  if not public.can_access_leader_team(p_team)
    or not exists (select 1 from public.leader_teams where id = p_team and status = 'active') then
    raise exception 'leader_team_access_required';
  end if;
  if p_member is null or not exists (
    select 1 from public.agency_members member where member.id = p_member and member.is_active
  ) or not exists (
    select 1 from public.leader_team_memberships membership
    where membership.team_id = p_team and membership.member_id = p_member
      and membership.status = 'active' and membership.ended_at is null
  ) then raise exception 'evaluation_member_team_required'; end if;
  if p_period_start is null or p_period_end is null or p_period_end < p_period_start
    or p_period_end - p_period_start > 366
    or p_ratings is null or jsonb_typeof(p_ratings) <> 'object'
    or (select count(*) from jsonb_object_keys(p_ratings)) > 50
    or p_status is null or p_status not in ('draft', 'finalized')
    or length(coalesce(p_observations, '')) > 12000
    or length(coalesce(p_strengths, '')) > 5000
    or length(coalesce(p_improvement_areas, '')) > 5000
    or length(coalesce(p_recommendations, '')) > 5000 then
    raise exception 'invalid_leader_evaluation';
  end if;

  insert into public.leader_evaluations(
    team_id, member_id, evaluator_id, period_start, period_end, ratings,
    observations, strengths, improvement_areas, recommendations, status
  ) values (
    p_team, p_member, actor, p_period_start, p_period_end, p_ratings,
    coalesce(p_observations, ''), coalesce(p_strengths, ''),
    coalesce(p_improvement_areas, ''), coalesce(p_recommendations, ''), p_status
  ) returning id into evaluation_id;
  select to_jsonb(evaluation) into evaluation_values
  from public.leader_evaluations evaluation where id = evaluation_id;
  insert into public.leader_audit_logs(actor_id, action, resource_type, resource_id, team_id, new_values)
  values (actor, 'evaluation_created', 'evaluation', evaluation_id, p_team, evaluation_values);
  return evaluation_id;
end;
$$;

revoke all on function public.create_leader_evaluation(uuid, uuid, date, date, jsonb, text, text, text, text, text)
  from public, anon, service_role;
grant execute on function public.create_leader_evaluation(uuid, uuid, date, date, jsonb, text, text, text, text, text)
  to authenticated;

create or replace function public.update_leader_evaluation(
  p_evaluation uuid, p_period_start date, p_period_end date, p_ratings jsonb,
  p_observations text, p_strengths text, p_improvement_areas text,
  p_recommendations text, p_status text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  evaluation public.leader_evaluations%rowtype;
  old_values jsonb;
  new_values jsonb;
  actor_role text;
  actor_scope text;
begin
  if actor is null then raise exception 'authentication_required'; end if;
  select * into evaluation from public.leader_evaluations where id = p_evaluation for update;
  if not found then raise exception 'evaluation_not_found'; end if;
  if not public.can_access_leader_team(evaluation.team_id) then raise exception 'leader_team_access_required'; end if;
  select access.access_role, access.access_scope into actor_role, actor_scope
  from public.leader_access access join public.agency_members member on member.id = access.member_id
  where member.id = actor and member.is_active;
  if evaluation.status = 'finalized' and actor_role <> 'super_admin'
    and not (actor_role = 'leader' and actor_scope = 'agency') then
    raise exception 'finalized_evaluation_requires_agency_admin';
  end if;
  if p_period_start is null or p_period_end is null or p_period_end < p_period_start
    or p_period_end - p_period_start > 366
    or p_ratings is null or jsonb_typeof(p_ratings) <> 'object'
    or (select count(*) from jsonb_object_keys(p_ratings)) > 50
    or p_status is null or p_status not in ('draft', 'finalized')
    or length(coalesce(p_observations, '')) > 12000
    or length(coalesce(p_strengths, '')) > 5000
    or length(coalesce(p_improvement_areas, '')) > 5000
    or length(coalesce(p_recommendations, '')) > 5000 then
    raise exception 'invalid_leader_evaluation';
  end if;

  old_values := to_jsonb(evaluation);
  update public.leader_evaluations set
    period_start = p_period_start, period_end = p_period_end, ratings = p_ratings,
    observations = coalesce(p_observations, ''), strengths = coalesce(p_strengths, ''),
    improvement_areas = coalesce(p_improvement_areas, ''), recommendations = coalesce(p_recommendations, ''),
    status = p_status, updated_at = now()
  where id = p_evaluation;
  select to_jsonb(row) into new_values from public.leader_evaluations row where id = p_evaluation;
  insert into public.leader_audit_logs(actor_id, action, resource_type, resource_id, team_id, old_values, new_values)
  values (actor, 'evaluation_updated', 'evaluation', p_evaluation, evaluation.team_id, old_values, new_values);
end;
$$;

revoke all on function public.update_leader_evaluation(uuid, date, date, jsonb, text, text, text, text, text)
  from public, anon, service_role;
grant execute on function public.update_leader_evaluation(uuid, date, date, jsonb, text, text, text, text, text)
  to authenticated;

create or replace function public.set_leader_hub_access(
  p_member uuid, p_access_role text, p_access_scope text default 'team'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  old_access jsonb;
  new_access jsonb;
begin
  if actor is null then raise exception 'authentication_required'; end if;
  if not public.is_leader_hub_super_admin()
    or not exists (select 1 from public.agency_members where id = actor and is_active) then
    raise exception 'super_admin_required';
  end if;
  if p_member is null or p_access_role is null or p_access_role not in ('leader', 'super_admin')
    or p_access_scope is null or p_access_scope not in ('team', 'agency')
    or (p_access_role = 'super_admin' and p_access_scope <> 'team') then
    raise exception 'invalid_leader_hub_access';
  end if;
  if not exists (select 1 from public.agency_members where id = p_member and is_active) then
    raise exception 'active_agency_member_required';
  end if;

  select to_jsonb(access) into old_access from public.leader_access access
  where access.member_id = p_member for update;
  if old_access is not null and old_access ->> 'access_role' = 'super_admin'
    and p_access_role <> 'super_admin'
    and (select count(*) from public.leader_access access
      join public.agency_members member on member.id = access.member_id
      where access.access_role = 'super_admin' and member.is_active) <= 1 then
    raise exception 'last_super_admin_required';
  end if;

  insert into public.leader_access(member_id, access_role, access_scope, granted_by, granted_at)
  values (p_member, p_access_role, case when p_access_role = 'leader' then p_access_scope else 'team' end,
    actor, now())
  on conflict (member_id) do update
    set access_role = excluded.access_role,
        access_scope = excluded.access_scope,
        granted_by = excluded.granted_by,
        granted_at = excluded.granted_at;
  select to_jsonb(access) into new_access from public.leader_access access where access.member_id = p_member;
  insert into public.leader_audit_logs(actor_id, action, resource_type, resource_id, old_values, new_values)
  values (actor, case when old_access is null then 'leader_hub_access_granted' else 'leader_hub_access_updated' end,
    'leader_access', p_member, old_access, new_access);
end;
$$;

revoke all on function public.set_leader_hub_access(uuid, text, text) from public, anon, service_role;
grant execute on function public.set_leader_hub_access(uuid, text, text) to authenticated;

create or replace function public.get_leader_hub_access_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  access_rows jsonb;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if not public.is_leader_hub_super_admin()
    or not exists (select 1 from public.agency_members where id = auth.uid() and is_active) then
    raise exception 'super_admin_required';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'memberId', member.id, 'fullName', member.full_name,
    'accessRole', access.access_role, 'accessScope', access.access_scope,
    'grantedBy', access.granted_by, 'grantedAt', access.granted_at
  ) order by member.full_name, member.id), '[]'::jsonb)
  into access_rows
  from public.leader_access access
  join public.agency_members member on member.id = access.member_id and member.is_active;
  return access_rows;
end;
$$;

revoke all on function public.get_leader_hub_access_list() from public, anon, service_role;
grant execute on function public.get_leader_hub_access_list() to authenticated;

create or replace function public.create_leader_team(p_name text, p_description text default '')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  team_id uuid;
begin
  if actor is null then raise exception 'authentication_required'; end if;
  if not exists (
    select 1 from public.agency_members member
    join public.leader_access access on access.member_id = member.id
    where member.id = actor and member.is_active
      and (access.access_role = 'super_admin'
        or (access.access_role = 'leader' and access.access_scope = 'agency'))
  ) then raise exception 'agency_leader_access_required'; end if;
  if p_name is null or length(trim(p_name)) not between 1 and 100
    or length(coalesce(p_description, '')) > 2000 then
    raise exception 'invalid_team';
  end if;

  insert into public.leader_teams(name, description, created_by)
  values (trim(p_name), coalesce(p_description, ''), actor)
  returning id into team_id;

  insert into public.leader_audit_logs(actor_id, action, resource_type, resource_id, new_values)
  values (actor, 'team_created', 'team', team_id,
    jsonb_build_object('name', trim(p_name), 'description', coalesce(p_description, ''), 'status', 'active'));
  return team_id;
end;
$$;

revoke all on function public.create_leader_team(text, text) from public, anon, service_role;
grant execute on function public.create_leader_team(text, text) to authenticated;

create or replace function public.update_leader_team(
  p_team uuid, p_name text, p_description text, p_status text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  old_values jsonb;
  new_values jsonb;
begin
  if actor is null then raise exception 'authentication_required'; end if;
  if p_team is null or p_name is null or length(trim(p_name)) not between 1 and 100
    or length(coalesce(p_description, '')) > 2000
    or p_status not in ('active', 'inactive') then
    raise exception 'invalid_team';
  end if;
  if not public.can_manage_leader_team(p_team) then raise exception 'leader_team_access_required'; end if;

  select to_jsonb(team) into old_values
  from public.leader_teams team where team.id = p_team for update;
  if old_values is null then raise exception 'leader_team_not_found'; end if;

  update public.leader_teams
  set name = trim(p_name), description = coalesce(p_description, ''), status = p_status, updated_at = now()
  where id = p_team;
  select to_jsonb(team) into new_values from public.leader_teams team where team.id = p_team;

  insert into public.leader_audit_logs(actor_id, action, resource_type, resource_id, team_id, old_values, new_values)
  values (actor, case when p_status = 'inactive' and old_values ->> 'status' <> 'inactive'
      then 'team_deactivated' else 'team_updated' end,
    'team', p_team, p_team, old_values, new_values);
end;
$$;

revoke all on function public.update_leader_team(uuid, text, text, text) from public, anon, service_role;
grant execute on function public.update_leader_team(uuid, text, text, text) to authenticated;

create or replace function public.deactivate_leader_team(p_team uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  old_values jsonb;
  new_values jsonb;
begin
  if actor is null then raise exception 'authentication_required'; end if;
  if p_team is null or not public.can_manage_leader_team(p_team) then
    raise exception 'leader_team_access_required';
  end if;
  select to_jsonb(team) into old_values from public.leader_teams team where id = p_team for update;
  if old_values is null then raise exception 'leader_team_not_found'; end if;
  if old_values ->> 'status' = 'inactive' then return; end if;

  update public.leader_teams set status = 'inactive', updated_at = now() where id = p_team;
  select to_jsonb(team) into new_values from public.leader_teams team where id = p_team;
  insert into public.leader_audit_logs(actor_id, action, resource_type, resource_id, team_id, old_values, new_values)
  values (actor, 'team_deactivated', 'team', p_team, p_team, old_values, new_values);
end;
$$;

revoke all on function public.deactivate_leader_team(uuid) from public, anon, service_role;
grant execute on function public.deactivate_leader_team(uuid) to authenticated;

create or replace function public.set_leader_team_leader(p_team uuid, p_member uuid, p_assigned boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null then raise exception 'authentication_required'; end if;
  if p_team is null or p_member is null or p_assigned is null then raise exception 'invalid_team_leader'; end if;
  if not exists (
    select 1 from public.agency_members member
    join public.leader_access access on access.member_id = member.id
    where member.id = actor and member.is_active
      and (access.access_role = 'super_admin'
        or (access.access_role = 'leader' and access.access_scope = 'agency'))
  ) then raise exception 'agency_leader_access_required'; end if;
  if not exists (select 1 from public.leader_teams team where team.id = p_team and team.status = 'active') then
    raise exception 'active_leader_team_required';
  end if;
  if p_assigned and not exists (
    select 1 from public.agency_members member
    join public.leader_access access on access.member_id = member.id
    where member.id = p_member and member.is_active and access.access_role = 'leader'
  ) then raise exception 'active_leader_required'; end if;

  if p_assigned then
    insert into public.leader_team_leaders(team_id, member_id, assigned_by)
    values (p_team, p_member, actor) on conflict (team_id, member_id) do nothing;
  else
    delete from public.leader_team_leaders where team_id = p_team and member_id = p_member;
  end if;

  insert into public.leader_audit_logs(actor_id, action, resource_type, resource_id, team_id, new_values)
  values (actor, case when p_assigned then 'team_leader_assigned' else 'team_leader_removed' end,
    'team_leader', p_member, p_team, jsonb_build_object('member_id', p_member, 'team_id', p_team));
end;
$$;

revoke all on function public.set_leader_team_leader(uuid, uuid, boolean) from public, anon, service_role;
grant execute on function public.set_leader_team_leader(uuid, uuid, boolean) to authenticated;

create or replace function public.save_leader_team_membership(
  p_team uuid, p_member uuid, p_position text, p_department text,
  p_responsibilities text, p_status text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  row_id uuid;
  old_values jsonb;
  new_values jsonb;
  action_name text;
begin
  if actor is null then raise exception 'authentication_required'; end if;
  if not exists (select 1 from public.agency_members where id = actor and is_active) then
    raise exception 'active_agency_member_required';
  end if;
  if p_team is null or not public.can_access_leader_team(p_team)
    or not exists (select 1 from public.leader_teams where id = p_team and status = 'active') then
    raise exception 'leader_team_access_required';
  end if;
  if p_member is null or p_status is null or p_status not in ('active', 'inactive', 'on_leave')
    or length(coalesce(p_position, '')) > 120
    or length(coalesce(p_department, '')) > 120
    or length(coalesce(p_responsibilities, '')) > 2000 then
    raise exception 'invalid_team_membership';
  end if;
  if not exists (select 1 from public.agency_members where id = p_member and is_active) then
    raise exception 'active_agency_member_required';
  end if;

  select membership.id, to_jsonb(membership) into row_id, old_values
  from public.leader_team_memberships membership
  where membership.team_id = p_team and membership.member_id = p_member and membership.ended_at is null
  for update;

  if row_id is null then
    insert into public.leader_team_memberships(
      team_id, member_id, position, department, responsibilities, status, created_by
    ) values (
      p_team, p_member, coalesce(p_position, ''), coalesce(p_department, ''),
      coalesce(p_responsibilities, ''), p_status, actor
    ) returning id into row_id;
    action_name := 'added';
  else
    update public.leader_team_memberships
    set position = coalesce(p_position, ''), department = coalesce(p_department, ''),
        responsibilities = coalesce(p_responsibilities, ''), status = p_status, updated_at = now()
    where id = row_id;
    action_name := case when old_values ->> 'status' is distinct from p_status then 'status_changed' else 'updated' end;
  end if;

  select to_jsonb(membership) into new_values
  from public.leader_team_memberships membership where membership.id = row_id;
  insert into public.leader_team_member_history(team_id, member_id, action_type, old_values, new_values, changed_by)
  values (p_team, p_member, action_name, old_values, new_values, actor);
  insert into public.leader_audit_logs(actor_id, action, resource_type, resource_id, team_id, old_values, new_values)
  values (actor, 'team_membership_saved', 'team_membership', row_id, p_team, old_values, new_values);
  return row_id;
end;
$$;

revoke all on function public.save_leader_team_membership(uuid, uuid, text, text, text, text)
  from public, anon, service_role;
grant execute on function public.save_leader_team_membership(uuid, uuid, text, text, text, text)
  to authenticated;

create or replace function public.remove_leader_team_membership(p_team uuid, p_membership uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  membership public.leader_team_memberships%rowtype;
begin
  if actor is null then raise exception 'authentication_required'; end if;
  select * into membership from public.leader_team_memberships
  where id = p_membership and ended_at is null for update;
  if not found or membership.team_id <> p_team then raise exception 'active_team_membership_not_found'; end if;
  if not public.can_access_leader_team(membership.team_id) then raise exception 'leader_team_access_required'; end if;

  update public.leader_team_memberships set ended_at = now(), updated_at = now() where id = membership.id;
  insert into public.leader_team_member_history(team_id, member_id, action_type, old_values, new_values, changed_by)
  values (membership.team_id, membership.member_id, 'removed', to_jsonb(membership),
    jsonb_build_object('ended_at', now()), actor);
  insert into public.leader_audit_logs(actor_id, action, resource_type, resource_id, team_id, old_values)
  values (actor, 'team_membership_removed', 'team_membership', membership.id,
    membership.team_id, to_jsonb(membership));
end;
$$;

revoke all on function public.remove_leader_team_membership(uuid, uuid) from public, anon, service_role;
grant execute on function public.remove_leader_team_membership(uuid, uuid) to authenticated;

create or replace function public.transfer_leader_team_membership(
  p_source_team uuid, p_membership uuid, p_target_team uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  previous public.leader_team_memberships%rowtype;
  new_id uuid;
  new_values jsonb;
begin
  if actor is null then raise exception 'authentication_required'; end if;
  if p_target_team is null then raise exception 'invalid_target_team'; end if;
  select * into previous from public.leader_team_memberships
  where id = p_membership and ended_at is null for update;
  if not found or previous.team_id <> p_source_team then raise exception 'active_team_membership_not_found'; end if;
  if previous.team_id = p_target_team then raise exception 'same_target_team'; end if;
  if not public.can_access_leader_team(previous.team_id)
    or not public.can_access_leader_team(p_target_team)
    or not exists (select 1 from public.leader_teams where id = p_target_team and status = 'active') then
    raise exception 'leader_team_access_required';
  end if;
  if not exists (select 1 from public.agency_members where id = previous.member_id and is_active) then
    raise exception 'active_agency_member_required';
  end if;

  update public.leader_team_memberships set ended_at = now(), updated_at = now() where id = previous.id;
  insert into public.leader_team_memberships(
    team_id, member_id, position, department, responsibilities, status, created_by
  ) values (
    p_target_team, previous.member_id, previous.position, previous.department,
    previous.responsibilities, previous.status, actor
  ) returning id into new_id;
  select to_jsonb(membership) into new_values
  from public.leader_team_memberships membership where membership.id = new_id;

  insert into public.leader_team_member_history(team_id, member_id, action_type, old_values, new_values, changed_by)
  values (previous.team_id, previous.member_id, 'removed', to_jsonb(previous),
    jsonb_build_object('transfer_to', p_target_team, 'membership_id', new_id), actor),
    (p_target_team, previous.member_id, 'added', to_jsonb(previous), new_values, actor);
  insert into public.leader_audit_logs(actor_id, action, resource_type, resource_id, team_id, old_values, new_values)
  values (actor, 'team_membership_transferred', 'team_membership', new_id, p_target_team,
    to_jsonb(previous), new_values);
  return new_id;
end;
$$;

revoke all on function public.transfer_leader_team_membership(uuid, uuid, uuid) from public, anon, service_role;
grant execute on function public.transfer_leader_team_membership(uuid, uuid, uuid) to authenticated;

drop policy if exists "Agency scoped leaders can view active members" on public.agency_members;

create or replace function public.get_leader_agency_member_directory(
  p_search text default '', p_limit integer default 25, p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
  total bigint;
  normalized_search text := trim(coalesce(p_search, ''));
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if not exists (
    select 1 from public.agency_members member
    join public.leader_access access on access.member_id = member.id
    where member.id = auth.uid() and member.is_active
      and (access.access_role = 'super_admin'
        or (access.access_role = 'leader' and access.access_scope = 'agency'))
  ) then raise exception 'agency_leader_access_required'; end if;
  if p_limit is null or p_limit not between 1 and 100
    or p_offset is null or p_offset not between 0 and 1000000
    or length(normalized_search) > 100 then
    raise exception 'invalid_member_directory_query';
  end if;

  select count(*) into total from public.agency_members member
  where member.is_active
    and (normalized_search = '' or member.full_name ilike '%' || normalized_search || '%');
  select coalesce(jsonb_agg(to_jsonb(page)), '[]'::jsonb) into result
  from (
    select member.id, member.full_name, member.is_active, member.joined_at,
      to_jsonb(member) ->> 'job_title' as job_title
    from public.agency_members member
    where member.is_active
      and (normalized_search = '' or member.full_name ilike '%' || normalized_search || '%')
    order by member.full_name, member.id
    limit p_limit offset p_offset
  ) page;
  return jsonb_build_object('data', result, 'total', total);
end;
$$;

revoke all on function public.get_leader_agency_member_directory(text, integer, integer)
  from public, anon, service_role;
grant execute on function public.get_leader_agency_member_directory(text, integer, integer)
  to authenticated;

create or replace function public.can_read_leader_announcement(p_announcement_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.announcements announcement
    join public.agency_members actor
      on actor.id = (select auth.uid())
     and actor.is_active
    where announcement.id = p_announcement_id
      and (
        exists (
          select 1 from public.leader_access access
          where access.member_id = actor.id
            and access.access_role = 'super_admin'
        )
        or exists (
          select 1 from public.leader_access access
          where access.member_id = actor.id
            and access.access_role = 'leader'
            and access.access_scope = 'agency'
        )
        or (
          announcement.author_id = actor.id
          and exists (select 1 from public.leader_access access
            where access.member_id = actor.id and access.access_role in ('leader', 'super_admin'))
        )
        or (
          announcement.publication_status in ('published', 'expired', 'archived')
          and (
            exists (
              select 1 from public.announcement_recipients recipient
              where recipient.announcement_id = announcement.id
                and recipient.user_id = actor.id
            )
            or announcement.target ->> 'scope' = 'all'
            or (
              announcement.target ->> 'scope' = 'members'
              and case
                when jsonb_typeof(announcement.target -> 'member_ids') = 'array'
                  then (announcement.target -> 'member_ids') ? actor.id::text
                else false
              end
            )
            or (
              announcement.target ->> 'scope' = 'teams'
              and case
                when jsonb_typeof(announcement.target -> 'team_ids') = 'array'
                  then exists (
                    select 1
                    from jsonb_array_elements_text(announcement.target -> 'team_ids') team_id(value)
                    where exists (
                      select 1 from public.leader_team_memberships membership
                      where membership.team_id = team_id.value::uuid
                        and membership.member_id = actor.id
                        and membership.status = 'active'
                        and membership.ended_at is null
                    )
                    or exists (
                      select 1 from public.leader_team_leaders assignment
                      join public.leader_access access on access.member_id = assignment.member_id
                      where assignment.member_id = actor.id
                        and access.access_role = 'leader'
                        and assignment.team_id = team_id.value::uuid
                    )
                  )
                else false
              end
            )
          )
        )
      )
  );
$$;

revoke all on function public.can_read_leader_announcement(uuid) from public, anon;
grant execute on function public.can_read_leader_announcement(uuid) to authenticated;

create or replace function public.can_read_leader_announcement_recipient(
  p_announcement uuid, p_recipient uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  announcement public.announcements%rowtype;
  actor_role text;
  actor_scope text;
begin
  if actor is null or not public.can_read_leader_announcement(p_announcement) then return false; end if;
  select * into announcement from public.announcements where id = p_announcement;
  if not found then return false; end if;
  select access.access_role, access.access_scope into actor_role, actor_scope
  from public.leader_access access join public.agency_members member on member.id = access.member_id
  where member.id = actor and member.is_active;
  if actor_role = 'super_admin' or (actor_role = 'leader' and actor_scope = 'agency') then return true; end if;
  if p_recipient is null then
    return announcement.author_id = actor and actor_role = 'leader';
  end if;
  if p_recipient = actor then return true; end if;
  if actor_role <> 'leader' then return false; end if;

  if announcement.target ->> 'scope' = 'teams'
    and jsonb_typeof(announcement.target -> 'team_ids') = 'array' then
    return exists (
      select 1
      from jsonb_array_elements_text(announcement.target -> 'team_ids') target_team(value)
      join public.leader_team_leaders assignment
        on assignment.team_id = target_team.value::uuid and assignment.member_id = actor
      join public.leader_team_memberships membership
        on membership.team_id = assignment.team_id and membership.member_id = p_recipient
       and membership.status = 'active' and membership.ended_at is null
      join public.agency_members member on member.id = membership.member_id and member.is_active
    );
  elsif announcement.target ->> 'scope' = 'members'
    and jsonb_typeof(announcement.target -> 'member_ids') = 'array'
    and (announcement.target -> 'member_ids') ? p_recipient::text then
    return exists (
      select 1 from public.leader_team_memberships membership
      join public.leader_team_leaders assignment
        on assignment.team_id = membership.team_id and assignment.member_id = actor
      join public.agency_members member on member.id = membership.member_id and member.is_active
      where membership.member_id = p_recipient
        and membership.status = 'active' and membership.ended_at is null
    );
  end if;
  return false;
end;
$$;

revoke all on function public.can_read_leader_announcement_recipient(uuid, uuid) from public, anon;
grant execute on function public.can_read_leader_announcement_recipient(uuid, uuid) to authenticated;

create or replace function public.can_read_leader_announcement_delivery(p_announcement uuid, p_recipient uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.can_read_leader_announcement_recipient(
    p_announcement,
    case when p_recipient is null then null else (
      select recipient.user_id from public.announcement_recipients recipient
      where recipient.id = p_recipient and recipient.announcement_id = p_announcement
    ) end
  );
$$;

revoke all on function public.can_read_leader_announcement_delivery(uuid, uuid) from public, anon;
grant execute on function public.can_read_leader_announcement_delivery(uuid, uuid) to authenticated;

drop policy if exists announcement_recipients_scoped_read on public.announcement_recipients;
create policy announcement_recipients_scoped_read on public.announcement_recipients
  for select to authenticated
  using ((select public.can_read_leader_announcement_recipient(announcement_id, user_id)));
drop policy if exists announcement_delivery_scoped_read on public.announcement_delivery_logs;
create policy announcement_delivery_scoped_read on public.announcement_delivery_logs
  for select to authenticated
  using ((select public.can_read_leader_announcement_delivery(announcement_id, recipient_id)));

alter table public.announcements drop constraint if exists announcements_publication_status_check;
alter table public.announcements add constraint announcements_publication_status_check
  check (publication_status in ('draft', 'scheduled', 'published', 'cancelled', 'expired', 'archived'));

create or replace function public.leader_announcement_target_allowed(p_actor uuid, p_target jsonb)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_role text;
  actor_scope text;
begin
  select access.access_role, access.access_scope into actor_role, actor_scope
  from public.agency_members member join public.leader_access access on access.member_id = member.id
  where member.id = p_actor and member.is_active;
  if actor_role is null or jsonb_typeof(p_target) is distinct from 'object' then return false; end if;

  if p_target ->> 'scope' = 'all' then
    return actor_role = 'super_admin' or (actor_role = 'leader' and actor_scope = 'agency');
  elsif p_target ->> 'scope' = 'teams' then
    if jsonb_typeof(p_target -> 'team_ids') is distinct from 'array'
      or jsonb_array_length(p_target -> 'team_ids') = 0 then return false; end if;
    return not exists (
      select 1 from jsonb_array_elements_text(p_target -> 'team_ids') target_team(value)
      where not exists (
        select 1 from public.leader_teams team
        where team.id = target_team.value::uuid and team.status = 'active'
          and (actor_role = 'super_admin' or (actor_role = 'leader' and actor_scope = 'agency')
            or exists (select 1 from public.leader_team_leaders assignment
              where assignment.team_id = team.id and assignment.member_id = p_actor))
      )
    );
  elsif p_target ->> 'scope' = 'members' then
    if jsonb_typeof(p_target -> 'member_ids') is distinct from 'array'
      or jsonb_array_length(p_target -> 'member_ids') = 0 then return false; end if;
    return not exists (
      select 1 from jsonb_array_elements_text(p_target -> 'member_ids') target_member(value)
      where not exists (
        select 1 from public.agency_members member
        where member.id = target_member.value::uuid and member.is_active
          and (actor_role = 'super_admin' or (actor_role = 'leader' and actor_scope = 'agency')
            or exists (
              select 1 from public.leader_team_memberships membership
              join public.leader_team_leaders assignment
                on assignment.team_id = membership.team_id and assignment.member_id = p_actor
              where membership.member_id = member.id and membership.status = 'active'
                and membership.ended_at is null
            ))
      )
    );
  end if;
  return false;
exception when others then
  return false;
end;
$$;

revoke all on function public.leader_announcement_target_allowed(uuid, jsonb) from public, anon, authenticated, service_role;

create or replace function public.create_leader_announcement_draft(
  p_title text, p_content text, p_category text, p_priority text, p_target jsonb,
  p_expires_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  announcement_id uuid;
begin
  if actor is null then raise exception 'authentication_required'; end if;
  if not public.leader_announcement_target_allowed(actor, p_target) then
    raise exception 'announcement_target_access_required';
  end if;
  if p_title is null or length(trim(p_title)) not between 1 and 200
    or p_content is null or length(trim(p_content)) not between 1 and 12000
    or p_category not in ('general','important','meeting','deadline','project_update','policy','emergency')
    or p_priority not in ('normal','high','urgent')
    or (p_expires_at is not null and p_expires_at <= now()) then
    raise exception 'invalid_announcement';
  end if;
  insert into public.announcements(title, content, category, priority, author_id, publication_status, target, expires_at)
  values (trim(p_title), p_content, p_category, p_priority, actor, 'draft', p_target, p_expires_at)
  returning id into announcement_id;
  insert into public.leader_audit_logs(actor_id, action, resource_type, resource_id, new_values)
  values (actor, 'announcement_created', 'announcement', announcement_id,
    jsonb_build_object('publication_status', 'draft', 'target', p_target));
  return announcement_id;
end;
$$;

revoke all on function public.create_leader_announcement_draft(text, text, text, text, jsonb, timestamptz)
  from public, anon, service_role;
grant execute on function public.create_leader_announcement_draft(text, text, text, text, jsonb, timestamptz)
  to authenticated;

create or replace function public.update_leader_announcement_draft(
  p_announcement uuid, p_title text, p_content text, p_category text, p_priority text,
  p_target jsonb, p_expires_at timestamptz default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  announcement public.announcements%rowtype;
  old_values jsonb;
begin
  if actor is null then raise exception 'authentication_required'; end if;
  if p_title is null or length(trim(p_title)) not between 1 and 200
    or p_content is null or length(trim(p_content)) not between 1 and 12000
    or p_category not in ('general','important','meeting','deadline','project_update','policy','emergency')
    or p_priority not in ('normal','high','urgent')
    or (p_expires_at is not null and p_expires_at <= now())
    or not public.leader_announcement_target_allowed(actor, p_target) then
    raise exception 'invalid_announcement';
  end if;
  select * into announcement from public.announcements where id = p_announcement for update;
  if not found then raise exception 'announcement_not_found'; end if;
  if announcement.publication_status <> 'draft' then raise exception 'announcement_not_editable'; end if;
  if announcement.author_id <> actor and not public.is_leader_hub_super_admin() then
    raise exception 'announcement_author_required';
  end if;
  old_values := to_jsonb(announcement);
  update public.announcements set title = trim(p_title), content = p_content, category = p_category,
    priority = p_priority, target = p_target, expires_at = p_expires_at, updated_at = now()
  where id = p_announcement;
  insert into public.leader_audit_logs(actor_id, action, resource_type, resource_id, old_values, new_values)
  values (actor, 'announcement_edited', 'announcement', p_announcement, old_values,
    jsonb_build_object('title', trim(p_title), 'publication_status', 'draft', 'target', p_target));
end;
$$;

revoke all on function public.update_leader_announcement_draft(uuid, text, text, text, text, jsonb, timestamptz)
  from public, anon, service_role;
grant execute on function public.update_leader_announcement_draft(uuid, text, text, text, text, jsonb, timestamptz)
  to authenticated;

create or replace function public.delete_leader_announcement_draft(p_announcement uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  announcement public.announcements%rowtype;
begin
  if actor is null then raise exception 'authentication_required'; end if;
  select * into announcement from public.announcements where id = p_announcement for update;
  if not found then raise exception 'announcement_not_found'; end if;
  if announcement.publication_status <> 'draft' then raise exception 'announcement_not_deletable'; end if;
  if announcement.author_id <> actor and not public.is_leader_hub_super_admin() then
    raise exception 'announcement_author_required';
  end if;
  if exists (select 1 from public.announcement_recipients where announcement_id = p_announcement)
    or exists (select 1 from public.announcement_delivery_logs where announcement_id = p_announcement) then
    raise exception 'announcement_has_delivery_history';
  end if;
  insert into public.leader_audit_logs(actor_id, action, resource_type, resource_id, old_values)
  values (actor, 'announcement_draft_deleted', 'announcement', p_announcement,
    jsonb_build_object('publication_status', 'draft', 'title', announcement.title));
  delete from public.announcements where id = p_announcement;
end;
$$;

revoke all on function public.delete_leader_announcement_draft(uuid) from public, anon, service_role;
grant execute on function public.delete_leader_announcement_draft(uuid) to authenticated;

create or replace function public.schedule_leader_announcement(p_announcement uuid, p_scheduled_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  announcement public.announcements%rowtype;
begin
  if actor is null then raise exception 'authentication_required'; end if;
  if p_scheduled_at is null or p_scheduled_at <= now() then raise exception 'invalid_schedule_time'; end if;
  select * into announcement from public.announcements where id = p_announcement for update;
  if not found then raise exception 'announcement_not_found'; end if;
  if announcement.publication_status <> 'draft' then raise exception 'announcement_not_schedulable'; end if;
  if announcement.author_id <> actor and not public.is_leader_hub_super_admin() then
    raise exception 'announcement_author_required';
  end if;
  if not public.leader_announcement_target_allowed(actor, announcement.target) then
    raise exception 'announcement_target_access_required';
  end if;
  if announcement.expires_at is not null and announcement.expires_at <= p_scheduled_at then
    raise exception 'invalid_schedule_time';
  end if;
  update public.announcements set publication_status = 'scheduled', scheduled_at = p_scheduled_at, updated_at = now()
  where id = p_announcement;
  insert into public.leader_audit_logs(actor_id, action, resource_type, resource_id, old_values, new_values)
  values (actor, 'announcement_scheduled', 'announcement', p_announcement,
    jsonb_build_object('publication_status', announcement.publication_status),
    jsonb_build_object('publication_status', 'scheduled', 'scheduled_at', p_scheduled_at));
end;
$$;

revoke all on function public.schedule_leader_announcement(uuid, timestamptz) from public, anon, service_role;
grant execute on function public.schedule_leader_announcement(uuid, timestamptz) to authenticated;

create or replace function public.cancel_leader_announcement(p_announcement uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  announcement public.announcements%rowtype;
begin
  if actor is null then raise exception 'authentication_required'; end if;
  select * into announcement from public.announcements where id = p_announcement for update;
  if not found then raise exception 'announcement_not_found'; end if;
  if announcement.publication_status <> 'scheduled' then raise exception 'announcement_not_cancellable'; end if;
  if announcement.author_id <> actor and not public.is_leader_hub_super_admin() then
    raise exception 'announcement_author_required';
  end if;
  update public.announcements set publication_status = 'cancelled', updated_at = now()
  where id = p_announcement;
  insert into public.leader_audit_logs(actor_id, action, resource_type, resource_id, old_values, new_values)
  values (actor, 'announcement_cancelled', 'announcement', p_announcement,
    jsonb_build_object('publication_status', announcement.publication_status),
    jsonb_build_object('publication_status', 'cancelled'));
end;
$$;

revoke all on function public.cancel_leader_announcement(uuid) from public, anon, service_role;
grant execute on function public.cancel_leader_announcement(uuid) to authenticated;

create or replace function public.archive_leader_announcement(p_announcement uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  announcement public.announcements%rowtype;
begin
  if actor is null then raise exception 'authentication_required'; end if;
  select * into announcement from public.announcements where id = p_announcement for update;
  if not found then raise exception 'announcement_not_found'; end if;
  if announcement.publication_status <> 'published' then raise exception 'announcement_not_archivable'; end if;
  if announcement.author_id <> actor and not public.is_leader_hub_super_admin()
    and not public.is_agency_scoped_leader() then raise exception 'announcement_author_required'; end if;
  update public.announcements set publication_status = 'archived', updated_at = now()
  where id = p_announcement;
  insert into public.leader_audit_logs(actor_id, action, resource_type, resource_id, old_values, new_values)
  values (actor, 'announcement_archived', 'announcement', p_announcement,
    jsonb_build_object('publication_status', announcement.publication_status),
    jsonb_build_object('publication_status', 'archived'));
end;
$$;

revoke all on function public.archive_leader_announcement(uuid) from public, anon, service_role;
grant execute on function public.archive_leader_announcement(uuid) to authenticated;

create or replace function public.get_leader_announcement_delivery(
  p_announcement uuid, p_limit integer default 25, p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  delivery_rows jsonb;
  status_counts jsonb;
  total bigint;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if not public.can_read_leader_announcement(p_announcement) then
    raise exception 'announcement_read_access_required';
  end if;
  if p_limit is null or p_limit not between 1 and 100
    or p_offset is null or p_offset not between 0 and 1000000 then
    raise exception 'invalid_delivery_query';
  end if;

  select count(*) into total
  from public.announcement_delivery_logs log
  left join public.announcement_recipients recipient on recipient.id = log.recipient_id
  where log.announcement_id = p_announcement
    and public.can_read_leader_announcement_recipient(p_announcement, recipient.user_id);
  select coalesce(jsonb_agg(to_jsonb(page) order by page.created_at desc, page.log_id desc), '[]'::jsonb)
    into delivery_rows
  from (
    select log.id as log_id, log.recipient_id, recipient.user_id, log.channel,
      log.delivery_status, log.attempt_count, log.error_code,
      log.attempted_at, log.delivered_at, log.created_at
    from public.announcement_delivery_logs log
    left join public.announcement_recipients recipient on recipient.id = log.recipient_id
    where log.announcement_id = p_announcement
      and public.can_read_leader_announcement_recipient(p_announcement, recipient.user_id)
    order by log.created_at desc, log.id desc
    limit p_limit offset p_offset
  ) page;
  select coalesce(jsonb_object_agg(counts.channel || ':' || counts.delivery_status, counts.total), '{}'::jsonb)
    into status_counts
  from (
    select log.channel, log.delivery_status, count(*) as total
    from public.announcement_delivery_logs log
    left join public.announcement_recipients recipient on recipient.id = log.recipient_id
    where log.announcement_id = p_announcement
      and public.can_read_leader_announcement_recipient(p_announcement, recipient.user_id)
    group by log.channel, log.delivery_status
  ) counts;
  return jsonb_build_object('data', delivery_rows, 'total', total, 'counts', status_counts);
end;
$$;

revoke all on function public.get_leader_announcement_delivery(uuid, integer, integer)
  from public, anon, service_role;
grant execute on function public.get_leader_announcement_delivery(uuid, integer, integer)
  to authenticated;

create or replace function public.publish_agency_scoped_leader_announcement(
  p_announcement uuid, p_actor uuid, p_worker boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  announcement public.announcements%rowtype;
  publisher uuid;
  publisher_role text;
  publisher_scope text;
  recipient_count integer;
  queue_id uuid;
  queue_status text;
  v_source_key text;
  recipient_item record;
begin
  if p_worker then
    if p_actor is not null then raise exception 'invalid_worker_actor'; end if;
  elsif p_actor is null or p_actor is distinct from auth.uid() then
    raise exception 'authentication_required';
  end if;

  select * into announcement from public.announcements
  where id = p_announcement for update;
  if not found then raise exception 'announcement_not_found'; end if;
  if announcement.publication_status = 'published' then
    return jsonb_build_object('status', 'already_published', 'announcement_id', announcement.id);
  end if;
  if announcement.publication_status not in ('draft', 'scheduled') then
    raise exception 'announcement_not_publishable';
  end if;
  if announcement.expires_at is not null and announcement.expires_at <= now() then
    if p_worker then
      update public.announcements set publication_status = 'expired' where id = announcement.id;
      return jsonb_build_object('status', 'expired', 'announcement_id', announcement.id);
    end if;
    raise exception 'announcement_already_expired';
  end if;

  if p_worker then
    if announcement.publication_status <> 'scheduled'
      or announcement.scheduled_at is null or announcement.scheduled_at > now() then
      raise exception 'announcement_not_due';
    end if;
    publisher := announcement.author_id;
  else
    publisher := p_actor;
    if announcement.publication_status = 'scheduled'
      and announcement.scheduled_at is not null and announcement.scheduled_at > now() then
      raise exception 'announcement_not_due';
    end if;
  end if;

  select access.access_role, access.access_scope
    into publisher_role, publisher_scope
  from public.agency_members member
  join public.leader_access access on access.member_id = member.id
  where member.id = publisher and member.is_active;
  if publisher_role is null then raise exception 'leader_hub_access_required'; end if;
  if publisher_role <> 'super_admin'
    and (publisher_role <> 'leader' or publisher_scope <> 'agency') then
    raise exception 'agency_leader_access_required';
  end if;
  if not p_worker and publisher_role <> 'super_admin' and announcement.author_id <> publisher then
    raise exception 'announcement_author_required';
  end if;

  if announcement.target ->> 'scope' = 'all' then
    if publisher_role <> 'super_admin' and publisher_scope <> 'agency' then
      raise exception 'agency_announcement_scope_required';
    end if;
  elsif announcement.target ->> 'scope' = 'teams' then
    if jsonb_typeof(announcement.target -> 'team_ids') is distinct from 'array'
      or jsonb_array_length(announcement.target -> 'team_ids') = 0 then
      raise exception 'invalid_announcement_target';
    end if;
    if exists (
      select 1 from jsonb_array_elements_text(announcement.target -> 'team_ids') target_team(value)
      where not exists (
        select 1 from public.leader_teams team
        where team.id = target_team.value::uuid and team.status = 'active'
          and (publisher_role = 'super_admin' or publisher_scope = 'agency'
            or exists (select 1 from public.leader_team_leaders assignment
              where assignment.team_id = team.id and assignment.member_id = publisher))
      )
    ) then raise exception 'announcement_team_access_required'; end if;
  elsif announcement.target ->> 'scope' = 'members' then
    if jsonb_typeof(announcement.target -> 'member_ids') is distinct from 'array'
      or jsonb_array_length(announcement.target -> 'member_ids') = 0 then
      raise exception 'invalid_announcement_target';
    end if;
    if exists (
      select 1 from jsonb_array_elements_text(announcement.target -> 'member_ids') target_member(value)
      where not exists (
        select 1 from public.agency_members member
        where member.id = target_member.value::uuid and member.is_active
          and (publisher_role = 'super_admin' or publisher_scope = 'agency'
            or exists (
              select 1 from public.leader_team_memberships membership
              join public.leader_team_leaders assignment
                on assignment.team_id = membership.team_id and assignment.member_id = publisher
              where membership.member_id = member.id and membership.status = 'active'
                and membership.ended_at is null
            ))
      )
    ) then raise exception 'announcement_member_scope_required'; end if;
  else
    raise exception 'invalid_announcement_target';
  end if;

  if announcement.target ->> 'scope' = 'all' then
    insert into public.announcement_recipients(announcement_id, user_id)
    select announcement.id, member.id from public.agency_members member
    where member.is_active and member.id <> announcement.author_id
    on conflict (announcement_id, user_id) do nothing;
  elsif announcement.target ->> 'scope' = 'teams' then
    insert into public.announcement_recipients(announcement_id, user_id)
    select distinct announcement.id, membership.member_id
    from public.leader_team_memberships membership
    join jsonb_array_elements_text(announcement.target -> 'team_ids') target_team(value)
      on target_team.value::uuid = membership.team_id
    join public.agency_members member on member.id = membership.member_id and member.is_active
    where membership.status = 'active' and membership.ended_at is null
    on conflict (announcement_id, user_id) do nothing;
  else
    insert into public.announcement_recipients(announcement_id, user_id)
    select announcement.id, member.id
    from public.agency_members member
    join jsonb_array_elements_text(announcement.target -> 'member_ids') target_member(value)
      on target_member.value::uuid = member.id
    where member.is_active
    on conflict (announcement_id, user_id) do nothing;
  end if;

  select count(*) into recipient_count
  from public.announcement_recipients where announcement_id = announcement.id;
  update public.announcements
  set publication_status = 'published', published_at = coalesce(published_at, now()), scheduled_at = null
  where id = announcement.id;

  insert into public.announcement_delivery_logs(announcement_id, recipient_id, channel, delivery_status)
  select announcement.id, recipient.id, 'in_app', 'delivered'
  from public.announcement_recipients recipient where recipient.announcement_id = announcement.id
  on conflict (announcement_id, recipient_id, channel) where recipient_id is not null do nothing;
  insert into public.announcement_delivery_logs(announcement_id, recipient_id, channel, delivery_status)
  select announcement.id, recipient.id, 'web_push', 'pending'
  from public.announcement_recipients recipient where recipient.announcement_id = announcement.id
  on conflict (announcement_id, recipient_id, channel) where recipient_id is not null do nothing;

  for recipient_item in
    select recipient.id, recipient.user_id from public.announcement_recipients recipient
    where recipient.announcement_id = announcement.id
  loop
    v_source_key := 'announcement:' || announcement.id::text || ':' || recipient_item.user_id::text;
    perform public.enqueue_web_push(
      v_source_key, recipient_item.user_id, 'announcement',
      case when announcement.priority in ('high', 'urgent') then 'high' else 'normal' end,
      left(announcement.title, 120),
      left(regexp_replace(announcement.content, '\s+', ' ', 'g'), 240),
      '/leader/announcements'
    );
    select queue.id, queue.status into queue_id, queue_status
    from public.push_notification_queue queue where queue.source_key = v_source_key;
    if not found then
      update public.announcement_delivery_logs set delivery_status = 'skipped', push_queue_id = null
      where announcement_id = announcement.id and recipient_id = recipient_item.id and channel = 'web_push';
    else
      update public.announcement_delivery_logs
      set push_queue_id = queue_id,
          delivery_status = case queue_status when 'sending' then 'processing'
            when 'delivered' then 'delivered' when 'cancelled' then 'skipped'
            when 'failed' then 'failed' else 'pending' end
      where announcement_id = announcement.id and recipient_id = recipient_item.id and channel = 'web_push';
    end if;
  end loop;

  insert into public.leader_audit_logs(actor_id, action, resource_type, resource_id, new_values, metadata)
  values (case when p_worker then null else publisher end, 'announcement_published',
    'announcement', announcement.id, jsonb_build_object('publication_status', 'published'),
    jsonb_build_object('publisher', case when p_worker then 'service_worker' else 'leader_hub_user' end,
      'author_id', announcement.author_id, 'recipients', recipient_count));
  return jsonb_build_object('status', 'published', 'announcement_id', announcement.id, 'recipients', recipient_count);
end;
$$;

revoke all on function public.publish_agency_scoped_leader_announcement(uuid, uuid, boolean)
  from public, anon, authenticated, service_role;

create or replace function public.publish_leader_announcement(p_announcement uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if public.is_agency_scoped_leader() then
    return public.publish_agency_scoped_leader_announcement(p_announcement, auth.uid(), false);
  end if;
  return public.publish_leader_announcement_internal(p_announcement, auth.uid(), false);
end;
$$;

revoke all on function public.publish_leader_announcement(uuid) from public, anon, service_role;
grant execute on function public.publish_leader_announcement(uuid) to authenticated;

create or replace function public.publish_due_leader_announcements(p_limit integer default 50)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  announcement_id uuid;
  announcement_author uuid;
  author_role text;
  author_scope text;
  result jsonb;
  processed integer := 0;
  error_code text;
begin
  update public.announcements set publication_status = 'expired'
  where publication_status in ('published', 'scheduled') and expires_at <= now();

  for announcement_id in
    select announcement.id from public.announcements announcement
    where announcement.publication_status = 'scheduled'
      and announcement.scheduled_at <= now()
      and (announcement.expires_at is null or announcement.expires_at > now())
    order by announcement.scheduled_at, announcement.id
    for update skip locked
    limit greatest(1, least(coalesce(p_limit, 50), 200))
  loop
    begin
      select author_id into announcement_author from public.announcements where id = announcement_id;
      select access.access_role, access.access_scope into author_role, author_scope
      from public.agency_members member join public.leader_access access on access.member_id = member.id
      where member.id = announcement_author and member.is_active;
      if author_role = 'leader' and author_scope = 'agency' then
        result := public.publish_agency_scoped_leader_announcement(announcement_id, null, true);
      else
        result := public.publish_leader_announcement_internal(announcement_id, null, true);
      end if;
      if result ->> 'status' in ('published', 'already_published', 'expired') then processed := processed + 1; end if;
    exception when others then
      get stacked diagnostics error_code = returned_sqlstate;
      insert into public.leader_audit_logs(actor_id, action, resource_type, resource_id, metadata)
      values (null, 'scheduled_announcement_publish_failed', 'announcement', announcement_id,
        jsonb_build_object('sqlstate', error_code, 'publisher', 'service_worker'));
    end;
  end loop;
  return processed;
end;
$$;

revoke all on function public.publish_due_leader_announcements(integer) from public, anon, authenticated;
grant execute on function public.publish_due_leader_announcements(integer) to service_role;

-- Pak Imam's existing Leader assignment receives the specifically requested scope.
-- This does not create an assignment, change a role, or alter member data.
update public.leader_access access
set access_scope = 'agency'
where access.member_id = 'a3fa5da3-5e41-4045-878e-0343e8fd895a'::uuid
  and access.access_role = 'leader'
  and exists (
    select 1 from public.agency_members member
    where member.id = access.member_id and member.is_active
  );

commit;
