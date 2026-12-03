begin;

alter table public.work_tasks
  add column if not exists scheduled_start_at timestamptz,
  add column if not exists scheduled_end_at timestamptz,
  add column if not exists content_id uuid,
  add column if not exists calendar_notes text not null default '';

alter table public.work_tasks
  drop constraint if exists work_tasks_scheduled_range_check,
  drop constraint if exists work_tasks_content_client_fk,
  drop constraint if exists work_tasks_content_requires_client;

alter table public.work_tasks
  add constraint work_tasks_scheduled_range_check
    check (
      (scheduled_start_at is null and scheduled_end_at is null)
      or (
        scheduled_start_at is not null
        and scheduled_end_at is not null
        and scheduled_end_at > scheduled_start_at
      )
    ),
  add constraint work_tasks_content_client_fk
    foreign key (content_id, client_id)
    references public.contents(id, client_id)
    on delete set null (content_id),
  add constraint work_tasks_content_requires_client
    check (content_id is null or client_id is not null);

create index work_tasks_calendar_range_idx
  on public.work_tasks(workspace_id, scheduled_start_at, scheduled_end_at)
  where scheduled_start_at is not null;

alter table public.content_schedules
  add column if not exists responsible_user_id uuid,
  add column if not exists notes text not null default '';

alter table public.content_schedules
  drop constraint if exists content_schedules_responsible_user_id_fkey,
  add constraint content_schedules_responsible_user_id_fkey
    foreign key (responsible_user_id)
    references public.agency_members(id)
    on delete set null;

grant select on public.work_tasks, public.work_task_collaborators to authenticated;

create or replace function public.guard_content_schedule_responsible()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.responsible_user_id is not null and not exists (
    select 1
      from public.agency_members m
     where m.id = new.responsible_user_id
       and m.is_active
  ) then
    raise exception 'active_publication_member_required';
  end if;
  return new;
end;
$$;

drop trigger if exists content_schedules_responsible_guard on public.content_schedules;
create trigger content_schedules_responsible_guard
  before insert or update of responsible_user_id on public.content_schedules
  for each row execute function public.guard_content_schedule_responsible();

revoke all on function public.guard_content_schedule_responsible() from public, anon, authenticated;

alter table public.content_schedules
  drop constraint if exists content_schedules_publication_status_check;
alter table public.content_schedules
  add constraint content_schedules_publication_status_check
  check (publication_status in ('scheduled', 'ready_to_publish', 'published', 'rescheduled', 'failed', 'cancelled'));

create or replace function public.save_scheduled_work_task(
  p_task_id uuid,
  p_client_id uuid,
  p_content_id uuid,
  p_title text,
  p_description text,
  p_assigned_to uuid,
  p_collaborators uuid[],
  p_start_at timestamptz,
  p_end_at timestamptz,
  p_due_date date,
  p_status text,
  p_priority text,
  p_notes text,
  p_cancellation_reason text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_workspace_id uuid;
  v_task_id uuid;
  v_task_scope public.work_task_scope;
  v_status public.work_task_status;
  v_priority public.work_task_priority;
begin
  if p_title is null or length(trim(p_title)) not between 1 and 200
     or p_description is not null and length(p_description) > 2000
     or p_notes is null or length(p_notes) > 2000
     or p_due_date is null
     or p_start_at is null or p_end_at is null or p_end_at <= p_start_at then
    raise exception 'invalid_production_schedule';
  end if;

  if p_status not in ('todo', 'in_progress', 'review', 'revision', 'done', 'cancelled')
     or p_priority not in ('low', 'medium', 'high') then
    raise exception 'invalid_production_workflow';
  end if;
  if p_status = 'cancelled' and length(trim(coalesce(p_cancellation_reason, ''))) = 0 then
    raise exception 'cancellation_reason_required';
  end if;

  select s.id into v_workspace_id
    from public.agency_settings s
   where s.is_singleton
   limit 1;
  if v_workspace_id is null or not public.is_active_agency_workspace(v_workspace_id) then
    raise exception 'active_agency_membership_required';
  end if;

  if p_client_id is not null then
    if not exists (select 1 from public.clients c where c.id = p_client_id and c.status = 'active') then
      raise exception 'active_client_required';
    end if;
    v_task_scope := 'client';
  else
    v_task_scope := 'internal';
    if p_content_id is not null then
      raise exception 'internal_task_cannot_link_client_content';
    end if;
  end if;
  v_status := p_status::public.work_task_status;
  v_priority := p_priority::public.work_task_priority;

  if p_task_id is null then
    v_task_id := public.create_work_task_with_details(
      p_client_id,
      trim(p_title),
      nullif(trim(coalesce(p_description, '')), ''),
      v_task_scope,
      p_assigned_to,
      '{}'::uuid[],
      '{}'::text[],
      null,
      p_due_date,
      v_priority
    );
  else
    select id into v_task_id
      from public.work_tasks
     where id = p_task_id
       and workspace_id = v_workspace_id
     for update;
    if v_task_id is null then
      raise exception 'work_task_not_found';
    end if;
    delete from public.work_task_collaborators where task_id = v_task_id;
    perform public.set_work_task_assignee(v_task_id, p_assigned_to);
  end if;

  update public.work_tasks
     set client_id = p_client_id,
         task_scope = v_task_scope,
         content_id = p_content_id,
         title = trim(p_title),
         description = nullif(trim(coalesce(p_description, '')), ''),
         due_date = p_due_date,
         period_month = date_trunc('month', p_due_date)::date,
         period_week_start = (p_due_date - (extract(isodow from p_due_date)::integer - 1)),
         priority = v_priority,
         status = v_status,
         cancellation_reason = case when v_status = 'cancelled' then nullif(trim(p_cancellation_reason), '') else null end,
         scheduled_start_at = p_start_at,
         scheduled_end_at = p_end_at,
         calendar_notes = p_notes
   where id = v_task_id
     and workspace_id = v_workspace_id;

  perform public.replace_work_task_collaborators(v_task_id, coalesce(p_collaborators, '{}'::uuid[]));
  return v_task_id;
end;
$$;

revoke all on function public.save_scheduled_work_task(uuid, uuid, uuid, text, text, uuid, uuid[], timestamptz, timestamptz, date, text, text, text, text) from public, anon;
grant execute on function public.save_scheduled_work_task(uuid, uuid, uuid, text, text, uuid, uuid[], timestamptz, timestamptz, date, text, text, text, text) to authenticated;

create or replace function public.unschedule_work_task(p_task_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_workspace_id uuid;
begin
  select s.id into v_workspace_id
    from public.agency_settings s
   where s.is_singleton
   limit 1;
  if v_workspace_id is null or not public.is_active_agency_workspace(v_workspace_id) then
    raise exception 'active_agency_membership_required';
  end if;

  update public.work_tasks
     set scheduled_start_at = null,
         scheduled_end_at = null
   where id = p_task_id
     and workspace_id = v_workspace_id
     and scheduled_start_at is not null;
  if not found then
    raise exception 'scheduled_work_task_not_found';
  end if;
end;
$$;

revoke all on function public.unschedule_work_task(uuid) from public, anon;
grant execute on function public.unschedule_work_task(uuid) to authenticated;

commit;
