create or replace function public.get_task_management_summary(p_today date)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with visible_tasks as (
    select assigned_to, status, due_date
    from public.tasks
    where archived_at is null
  ),
  summary as (
    select
      count(*) as total_count,
      count(*) filter (where status = 'todo') as todo_count,
      count(*) filter (where status = 'in_progress') as in_progress_count,
      count(*) filter (where status = 'review') as review_count,
      count(*) filter (where status = 'done') as done_count,
      count(*) filter (where due_date < p_today and status not in ('done', 'cancelled')) as overdue_count
    from visible_tasks
  ),
  workload as (
    select
      m.id as member_id,
      m.full_name,
      count(t.assigned_to) filter (where t.status not in ('done', 'cancelled')) as active_count,
      count(t.assigned_to) filter (where t.status = 'in_progress') as in_progress_count,
      count(t.assigned_to) filter (where t.status = 'done') as completed_count,
      count(t.assigned_to) filter (where t.due_date < p_today and t.status not in ('done', 'cancelled')) as overdue_count
    from public.agency_members m
    left join visible_tasks t on t.assigned_to = m.id
    where m.is_active
    group by m.id, m.full_name
  )
  select jsonb_build_object(
    'total', summary.total_count,
    'todo', summary.todo_count,
    'in_progress', summary.in_progress_count,
    'review', summary.review_count,
    'done', summary.done_count,
    'overdue', summary.overdue_count,
    'workload', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'member_id', workload.member_id,
            'full_name', workload.full_name,
            'active_count', workload.active_count,
            'in_progress_count', workload.in_progress_count,
            'completed_count', workload.completed_count,
            'overdue_count', workload.overdue_count
          )
          order by workload.full_name
        )
        from workload
      ),
      '[]'::jsonb
    )
  )
  from summary;
$$;

revoke all on function public.get_task_management_summary(date) from public, anon;
grant execute on function public.get_task_management_summary(date) to authenticated;
