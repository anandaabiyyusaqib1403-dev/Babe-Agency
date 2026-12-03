-- Proposal only until Staging has the agency access-scope schema.
-- Task attribution follows work_tasks.assigned_to (one primary assignee); collaborators are not counted.
do $$
begin
  if to_regclass('public.agency_members') is null
    or to_regclass('public.leader_access') is null
    or to_regclass('public.leader_teams') is null
    or to_regclass('public.leader_team_memberships') is null
    or to_regclass('public.work_tasks') is null
    or to_regclass('public.agency_settings') is null
    or to_regprocedure('public.is_agency_scoped_leader()') is null
    or to_regprocedure('public.can_access_leader_team(uuid)') is null
    or not exists (select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'leader_access' and column_name = 'access_scope')
    or (select count(distinct column_name) from information_schema.columns
      where table_schema = 'public' and table_name = 'work_tasks' and column_name in ('assigned_to','status','created_at','completed_at','updated_at','title','due_date')) < 7
    or (select count(distinct column_name) from information_schema.columns
      where table_schema = 'public' and table_name = 'agency_settings' and column_name in ('timezone','is_singleton')) < 2 then
    raise exception 'leader_performance_dashboard_prerequisites_missing';
  end if;
end;
$$;

create or replace function public.get_leader_performance_dashboard(
  p_period_start date,
  p_period_end date,
  p_member uuid default null,
  p_team uuid default null,
  p_status text default null,
  p_search text default '',
  p_sort text default 'name_asc',
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if p_period_start is null or p_period_end is null or p_period_end < p_period_start
    or p_period_end - p_period_start > 366 then raise exception 'invalid_performance_period'; end if;
  if p_status is not null and p_status not in ('todo','in_progress','review','revision','done','cancelled') then
    raise exception 'invalid_task_status'; end if;
  if length(coalesce(p_search, '')) > 120 then raise exception 'invalid_performance_query'; end if;
  if p_sort not in ('name_asc','name_desc','assigned_desc','completed_desc')
    or p_limit < 1 or p_limit > 100 or p_offset < 0 then raise exception 'invalid_performance_query'; end if;
  if p_member is not null and not exists (
    select 1 from public.agency_members m where m.id = p_member and m.is_active
  ) then raise exception 'active_agency_member_required'; end if;
  if p_team is not null and not public.can_access_leader_team(p_team) then raise exception 'leader_access_required'; end if;
  if p_team is null and not public.is_agency_scoped_leader() and not exists (
    select 1 from public.agency_members m join public.leader_access a on a.member_id = m.id
    where m.id = auth.uid() and m.is_active and a.access_role = 'super_admin'
  ) then raise exception 'agency_scope_required'; end if;

  with task_scope as (
    select t.id, t.assigned_to, t.status, t.created_at, t.completed_at, t.updated_at, s.timezone
    from public.work_tasks t
    join public.agency_settings s on s.id = t.workspace_id and s.is_singleton
    where (t.created_at >= (p_period_start::timestamp at time zone s.timezone)
        and t.created_at < ((p_period_end + 1)::timestamp at time zone s.timezone)
      or (t.completed_at >= (p_period_start::timestamp at time zone s.timezone)
        and t.completed_at < ((p_period_end + 1)::timestamp at time zone s.timezone))
      or t.status in ('todo','in_progress','review','revision'))
      and (p_member is null or t.assigned_to = p_member)
      and (p_status is null or t.status::text = p_status)
      and (p_team is null or exists (
        select 1 from public.leader_team_memberships tm
        where tm.member_id = t.assigned_to and tm.team_id = p_team
          and tm.status = 'active' and tm.ended_at is null
      ))
  ), members as (
    select m.id as member_id, m.full_name,
      coalesce(array_agg(distinct team.name) filter (where team.id is not null), array[]::text[]) as teams,
      count(distinct t.id) filter (
        where t.created_at >= (p_period_start::timestamp at time zone t.timezone)
          and t.created_at < ((p_period_end + 1)::timestamp at time zone t.timezone)
          and t.status <> 'cancelled'
      ) as assigned_tasks,
      count(distinct t.id) filter (
        where t.status = 'done' and t.completed_at >= (p_period_start::timestamp at time zone t.timezone)
          and t.completed_at < ((p_period_end + 1)::timestamp at time zone t.timezone)
      ) as completed_tasks,
      count(distinct t.id) filter (where t.status = 'in_progress') as in_progress_tasks,
      count(distinct t.id) filter (
        where t.created_at >= (p_period_start::timestamp at time zone t.timezone)
          and t.created_at < ((p_period_end + 1)::timestamp at time zone t.timezone)
          and t.status = 'done'
      ) as cohort_completed_tasks,
      max(t.updated_at) as last_activity_at
    from public.agency_members m
    left join task_scope t on t.assigned_to = m.id
    left join public.leader_team_memberships tm on tm.member_id = m.id and tm.status = 'active' and tm.ended_at is null
    left join public.leader_teams team on team.id = tm.team_id and team.status = 'active'
    where m.is_active and (p_member is null or m.id = p_member)
      and (p_team is null or exists(select 1 from public.leader_team_memberships tm2
        where tm2.member_id = m.id and tm2.team_id = p_team and tm2.status = 'active' and tm2.ended_at is null))
      and (p_search = '' or m.full_name ilike '%' || p_search || '%')
    group by m.id, m.full_name
  ), counted as (
    select *, count(*) over() as total_rows from members
  ), paged as (
    select * from counted
    order by
      case when p_sort = 'name_asc' then full_name end asc,
      case when p_sort = 'name_desc' then full_name end desc,
      case when p_sort = 'assigned_desc' then assigned_tasks end desc,
      case when p_sort = 'completed_desc' then completed_tasks end desc,
      full_name asc
    limit p_limit offset p_offset
  ), completions_by_date as (
    select (t.completed_at at time zone t.timezone)::date as completion_date,
      count(distinct t.id) as completed_tasks
    from task_scope t
    where t.status = 'done' and t.completed_at is not null
      and t.completed_at >= (p_period_start::timestamp at time zone t.timezone)
      and t.completed_at < ((p_period_end + 1)::timestamp at time zone t.timezone)
    group by (t.completed_at at time zone t.timezone)::date
  )
  select jsonb_build_object(
    'available', exists(select 1 from public.agency_settings where is_singleton),
    'hasActivity', exists(select 1 from task_scope),
    'source', 'weekly_work_planner',
    'definition', jsonb_build_object(
      'assigned', 'Non-cancelled primary-assignee tasks created in the selected local-date range.',
      'completed', 'Tasks completed in the selected local-date range.',
      'inProgress', 'Tasks currently in status in_progress; review and revision remain separate statuses.'
    ),
    'summary', jsonb_build_object(
      'assignedTasks', coalesce((select sum(assigned_tasks) from members),0),
      'completedTasks', coalesce((select sum(completed_tasks) from members),0),
      'inProgressTasks', coalesce((select sum(in_progress_tasks) from members),0)
    ),
    'pagination', jsonb_build_object('total', coalesce((select max(total_rows) from counted),0), 'limit', p_limit, 'offset', p_offset),
    'completionsByDate', coalesce((select jsonb_agg(jsonb_build_object('date', completion_date, 'completedTasks', completed_tasks) order by completion_date) from completions_by_date), '[]'::jsonb),
    'byMember', coalesce((select jsonb_agg(jsonb_build_object(
      'member_id', member_id, 'full_name', full_name, 'teams', teams, 'assigned_tasks', assigned_tasks,
      'completed_tasks', completed_tasks, 'in_progress_tasks', in_progress_tasks,
      'completion_rate', case when assigned_tasks > 0 then round(cohort_completed_tasks::numeric * 100 / assigned_tasks, 1) else null end,
      'last_activity_at', last_activity_at,
      'recent_tasks', coalesce((select jsonb_agg(jsonb_build_object(
        'title', detail.title, 'status', detail.status::text, 'due_date', detail.due_date,
        'updated_at', detail.updated_at
      ) order by detail.updated_at desc) from (
        select scoped.id, task.title, task.status, task.due_date, task.updated_at
        from task_scope scoped join public.work_tasks task on task.id = scoped.id
        where scoped.assigned_to = paged.member_id
        order by task.updated_at desc limit 5
      ) detail), '[]'::jsonb)
    ) order by full_name) from paged), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

revoke all on function public.get_leader_performance_dashboard(date,date,uuid,uuid,text,text,text,integer,integer) from public, anon, service_role;
grant execute on function public.get_leader_performance_dashboard(date,date,uuid,uuid,text,text,text,integer,integer) to authenticated;
