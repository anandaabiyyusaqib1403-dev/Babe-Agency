create extension if not exists pgcrypto with schema extensions;

create type public.work_task_scope as enum ('client', 'internal');
create type public.work_task_priority as enum ('low', 'medium', 'high');
create type public.work_task_status as enum ('todo', 'in_progress', 'review', 'revision', 'done', 'cancelled');

create table if not exists public.work_tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_id uuid null,
  task_code text not null,
  title text not null check (length(trim(title)) > 0),
  description text null,
  task_scope public.work_task_scope not null,
  created_by uuid not null references public.agency_members(id) on delete restrict,
  assigned_to uuid not null references public.agency_members(id) on delete restrict,
  start_date date null,
  due_date date not null,
  period_month date not null,
  period_week_start date not null,
  priority public.work_task_priority not null default 'medium',
  status public.work_task_status not null default 'todo',
  cancellation_reason text null,
  completed_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint work_tasks_client_fk foreign key (client_id) references public.clients(id) on delete set null,
  constraint work_tasks_task_code_unique unique (workspace_id, task_code),
  constraint work_tasks_client_scope check (
    (task_scope = 'client' and client_id is not null)
    or (task_scope = 'internal' and client_id is null)
  ),
  constraint work_tasks_due_after_start check (start_date is null or due_date >= start_date),
  constraint work_tasks_cancelled_requires_reason check (
    status <> 'cancelled' or (cancellation_reason is not null and length(trim(cancellation_reason)) > 0)
  ),
  constraint work_tasks_reopened_requires_status check (
    status = 'cancelled' or cancellation_reason is null or length(trim(cancellation_reason)) > 0
  ),
  constraint work_tasks_periods_consistent check (
    period_month >= date_trunc('month', period_week_start)::date
    and period_month <= (date_trunc('month', period_week_start) + interval '1 month - 1 day')::date
  )
);

create index if not exists work_tasks_workspace_due_idx
  on public.work_tasks (workspace_id, due_date, status);
create index if not exists work_tasks_workspace_assignee_idx
  on public.work_tasks (workspace_id, assigned_to, status);
create index if not exists work_tasks_workspace_client_idx
  on public.work_tasks (workspace_id, client_id);

create table if not exists public.work_task_collaborators (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.work_tasks(id) on delete cascade,
  user_id uuid not null references public.agency_members(id) on delete cascade,
  added_by uuid not null references public.agency_members(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint work_task_collaborators_unique unique (task_id, user_id)
);

create index if not exists work_task_collaborators_task_idx
  on public.work_task_collaborators (task_id, user_id);

create table if not exists public.work_task_checklists (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.work_tasks(id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  is_completed boolean not null default false,
  sort_order integer not null default 0 check (sort_order >= 0),
  created_by uuid references public.agency_members(id) on delete set null,
  completed_by uuid references public.agency_members(id) on delete set null,
  completed_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists work_task_checklists_task_sort_idx
  on public.work_task_checklists (task_id, sort_order);

create table if not exists public.work_task_activities (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.work_tasks(id) on delete cascade,
  workspace_id uuid not null,
  actor_id uuid not null references public.agency_members(id) on delete restrict,
  activity_type text not null,
  old_value jsonb null,
  new_value jsonb null,
  description text null,
  created_at timestamptz not null default now()
);

create index if not exists work_task_activities_task_created_idx
  on public.work_task_activities (task_id, created_at desc);

create table if not exists public.work_task_attachments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.work_tasks(id) on delete cascade,
  workspace_id uuid not null,
  uploaded_by uuid not null references public.agency_members(id) on delete restrict,
  file_name text not null check (length(trim(file_name)) > 0),
  file_type text null,
  file_size bigint null check (file_size is null or file_size >= 0),
  storage_provider text not null check (storage_provider in ('google_drive', 'external_url', 'direct_upload')),
  external_url text null,
  drive_file_id text null,
  created_at timestamptz not null default now(),
  constraint work_task_attachments_storage check (
    (storage_provider = 'external_url' and external_url is not null)
    or (storage_provider = 'google_drive' and drive_file_id is not null)
    or (storage_provider = 'direct_upload' and external_url is not null)
  )
);

create index if not exists work_task_attachments_task_idx
  on public.work_task_attachments (task_id, created_at desc);

create table if not exists public.work_task_notifications (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  recipient_id uuid not null references public.agency_members(id) on delete cascade,
  task_id uuid null references public.work_tasks(id) on delete set null,
  notification_type text not null check (notification_type in ('task_assigned', 'collaborator_added', 'pic_changed', 'deadline_changed')),
  title text not null check (length(trim(title)) > 0),
  message text not null check (length(trim(message)) > 0),
  is_read boolean not null default false,
  read_at timestamptz null,
  created_at timestamptz not null default now(),
  constraint work_task_notifications_read_at check (is_read = false or read_at is not null)
);

create index if not exists work_task_notifications_recipient_idx
  on public.work_task_notifications (workspace_id, recipient_id, is_read, created_at desc);

create trigger work_tasks_set_updated_at
  before update on public.work_tasks
  for each row execute function public.set_updated_at();

create trigger work_task_checklists_set_updated_at
  before update on public.work_task_checklists
  for each row execute function public.set_updated_at();

create or replace function public.log_work_task_activity(
  p_task_id uuid,
  p_actor_id uuid,
  p_activity_type text,
  p_description text default null,
  p_old_value jsonb default null,
  p_new_value jsonb default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid;
begin
  select workspace_id into v_workspace_id
  from public.work_tasks
  where id = p_task_id;

  if v_workspace_id is null then
    raise exception 'work task % does not exist', p_task_id;
  end if;

  insert into public.work_task_activities (
    task_id,
    workspace_id,
    actor_id,
    activity_type,
    old_value,
    new_value,
    description
  ) values (
    p_task_id,
    v_workspace_id,
    p_actor_id,
    p_activity_type,
    p_old_value,
    p_new_value,
    p_description
  );
end;
$$;

revoke all on function public.log_work_task_activity(uuid, uuid, text, text, jsonb, jsonb) from public, anon;
grant execute on function public.log_work_task_activity(uuid, uuid, text, text, jsonb, jsonb) to authenticated;

create or replace function public.ensure_work_task_collaborator_is_not_pic()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_assigned_to uuid;
begin
  select assigned_to into v_assigned_to
  from public.work_tasks
  where id = new.task_id;

  if v_assigned_to is not null and new.user_id = v_assigned_to then
    raise exception 'the main PIC cannot be added as a collaborator';
  end if;

  return new;
end;
$$;

revoke all on function public.ensure_work_task_collaborator_is_not_pic() from public, anon;

drop trigger if exists work_task_collaborator_main_pic_guard on public.work_task_collaborators;
create trigger work_task_collaborator_main_pic_guard
  before insert or update on public.work_task_collaborators
  for each row execute function public.ensure_work_task_collaborator_is_not_pic();

alter table public.work_tasks enable row level security;
alter table public.work_task_collaborators enable row level security;
alter table public.work_task_checklists enable row level security;
alter table public.work_task_activities enable row level security;
alter table public.work_task_attachments enable row level security;
alter table public.work_task_notifications enable row level security;

create policy "Active members can read work tasks" on public.work_tasks
  for select to authenticated using (exists (select 1 from public.agency_members m where m.id = auth.uid() and m.is_active));
create policy "Active members can create work tasks" on public.work_tasks
  for insert to authenticated with check (exists (select 1 from public.agency_members m where m.id = auth.uid() and m.is_active));
create policy "Active members can update work tasks" on public.work_tasks
  for update to authenticated using (exists (select 1 from public.agency_members m where m.id = auth.uid() and m.is_active))
  with check (exists (select 1 from public.agency_members m where m.id = auth.uid() and m.is_active));
create policy "Active members can delete work tasks" on public.work_tasks
  for delete to authenticated using (exists (select 1 from public.agency_members m where m.id = auth.uid() and m.is_active));

create policy "Active members can read collaborators" on public.work_task_collaborators
  for select to authenticated using (exists (select 1 from public.agency_members m where m.id = auth.uid() and m.is_active));
create policy "Active members can manage collaborators" on public.work_task_collaborators
  for insert to authenticated with check (exists (select 1 from public.agency_members m where m.id = auth.uid() and m.is_active));
create policy "Active members can update collaborators" on public.work_task_collaborators
  for update to authenticated using (exists (select 1 from public.agency_members m where m.id = auth.uid() and m.is_active))
  with check (exists (select 1 from public.agency_members m where m.id = auth.uid() and m.is_active));
create policy "Active members can delete collaborators" on public.work_task_collaborators
  for delete to authenticated using (exists (select 1 from public.agency_members m where m.id = auth.uid() and m.is_active));

create policy "Active members can read checklists" on public.work_task_checklists
  for select to authenticated using (exists (select 1 from public.agency_members m where m.id = auth.uid() and m.is_active));
create policy "Active members can manage checklists" on public.work_task_checklists
  for insert to authenticated with check (exists (select 1 from public.agency_members m where m.id = auth.uid() and m.is_active));
create policy "Active members can update checklists" on public.work_task_checklists
  for update to authenticated using (exists (select 1 from public.agency_members m where m.id = auth.uid() and m.is_active))
  with check (exists (select 1 from public.agency_members m where m.id = auth.uid() and m.is_active));
create policy "Active members can delete checklists" on public.work_task_checklists
  for delete to authenticated using (exists (select 1 from public.agency_members m where m.id = auth.uid() and m.is_active));

create policy "Active members can read task activities" on public.work_task_activities
  for select to authenticated using (exists (select 1 from public.agency_members m where m.id = auth.uid() and m.is_active));
create policy "Task logger can insert activities" on public.work_task_activities
  for insert to authenticated with check (false);
create policy "Task logger can update activities" on public.work_task_activities
  for update to authenticated using (false) with check (false);
create policy "Task logger can delete activities" on public.work_task_activities
  for delete to authenticated using (false);

create policy "Active members can read attachments" on public.work_task_attachments
  for select to authenticated using (exists (select 1 from public.agency_members m where m.id = auth.uid() and m.is_active));
create policy "Active members can upload attachments" on public.work_task_attachments
  for insert to authenticated with check (exists (select 1 from public.agency_members m where m.id = auth.uid() and m.is_active));
create policy "Active members can update attachments" on public.work_task_attachments
  for update to authenticated using (exists (select 1 from public.agency_members m where m.id = auth.uid() and m.is_active))
  with check (exists (select 1 from public.agency_members m where m.id = auth.uid() and m.is_active));
create policy "Active members can delete attachments" on public.work_task_attachments
  for delete to authenticated using (exists (select 1 from public.agency_members m where m.id = auth.uid() and m.is_active));

create policy "Active members can read notifications" on public.work_task_notifications
  for select to authenticated using (recipient_id = auth.uid() or exists (select 1 from public.agency_members m where m.id = auth.uid() and m.is_active));
create policy "Active members can create notifications" on public.work_task_notifications
  for insert to authenticated with check (exists (select 1 from public.agency_members m where m.id = auth.uid() and m.is_active));
create policy "Recipients can update notifications" on public.work_task_notifications
  for update to authenticated using (recipient_id = auth.uid() or exists (select 1 from public.agency_members m where m.id = auth.uid() and m.is_active))
  with check (recipient_id = auth.uid() or exists (select 1 from public.agency_members m where m.id = auth.uid() and m.is_active));
create policy "Active members can delete notifications" on public.work_task_notifications
  for delete to authenticated using (recipient_id = auth.uid() or exists (select 1 from public.agency_members m where m.id = auth.uid() and m.is_active));

create or replace function public.get_weekly_work_planner(p_workspace_id uuid, p_week_start date)
returns table (
  id uuid,
  task_code text,
  title text,
  description text,
  task_scope text,
  client_id uuid,
  assigned_to uuid,
  start_date date,
  due_date date,
  priority text,
  status text,
  cancellation_reason text,
  completed_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz,
  collaborator_count bigint,
  checklist_count bigint,
  completed_checklist_count bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    w.id,
    w.task_code,
    w.title,
    w.description,
    w.task_scope::text,
    w.client_id,
    w.assigned_to,
    w.start_date,
    w.due_date,
    w.priority::text,
    w.status::text,
    w.cancellation_reason,
    w.completed_at,
    w.created_at,
    w.updated_at,
    (select count(*) from public.work_task_collaborators c where c.task_id = w.id) as collaborator_count,
    (select count(*) from public.work_task_checklists k where k.task_id = w.id) as checklist_count,
    (select count(*) from public.work_task_checklists k where k.task_id = w.id and k.is_completed) as completed_checklist_count
  from public.work_tasks w
  where w.workspace_id = p_workspace_id
    and w.period_week_start = p_week_start
  order by w.due_date asc, w.created_at desc;
$$;

revoke all on function public.get_weekly_work_planner(uuid, date) from public, anon;
grant execute on function public.get_weekly_work_planner(uuid, date) to authenticated;
