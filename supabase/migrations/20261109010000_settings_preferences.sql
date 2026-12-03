alter table public.agency_members
  add column if not exists phone text not null default '',
  add column if not exists job_title text not null default '';

alter table public.agency_settings
  add column if not exists description text not null default '',
  add column if not exists email text not null default '',
  add column if not exists phone text not null default '',
  add column if not exists website text not null default '',
  add column if not exists address text not null default '',
  add column if not exists primary_color text not null default '#173E31',
  add column if not exists secondary_color text not null default '#DCE8DF',
  add column if not exists logo_url text not null default '';

alter table public.agency_billing_profiles
  add column if not exists tax_identifier text not null default '';

create table if not exists public.user_preferences (
  member_id uuid primary key references public.agency_members(id) on delete cascade,
  language text not null default 'id' check (language in ('id', 'en')),
  date_format text not null default 'dd MMM yyyy' check (date_format in ('dd MMM yyyy', 'yyyy-MM-dd', 'MM/dd/yyyy')),
  time_format text not null default '24h' check (time_format in ('24h', '12h')),
  timezone text not null default 'Asia/Jakarta',
  theme text not null default 'system' check (theme in ('light', 'dark', 'system')),
  default_landing_page text not null default '/dashboard' check (default_landing_page in ('/dashboard', '/tasks')),
  default_task_view text not null default 'table' check (default_task_view in ('table', 'board')),
  selected_month_behavior text not null default 'current' check (selected_month_behavior in ('current', 'next')),
  updated_at timestamptz not null default now()
);

create table if not exists public.notification_preferences (
  member_id uuid primary key references public.agency_members(id) on delete cascade,
  task_assignment boolean not null default true,
  collaborator_updates boolean not null default true,
  deadline_reminders boolean not null default true,
  overdue_tasks boolean not null default true,
  task_status_updates boolean not null default true,
  approval_updates boolean not null default true,
  workspace_announcements boolean not null default true,
  in_app_enabled boolean not null default true,
  email_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

create or replace function public.update_own_agency_member_profile(
  p_full_name text,
  p_phone text,
  p_job_title text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.is_active_agency_member() then
    raise exception 'active_agency_member_required';
  end if;
  if p_full_name is null or p_phone is null or p_job_title is null
    or length(trim(p_full_name)) < 2 or length(trim(p_full_name)) > 120
    or length(trim(p_phone)) > 40 or length(trim(p_job_title)) > 120 then
    raise exception 'invalid_profile';
  end if;
  update public.agency_members
     set full_name = trim(p_full_name),
         phone = trim(p_phone),
         job_title = trim(p_job_title)
   where id = auth.uid();
end;
$$;

revoke all on function public.update_own_agency_member_profile(text, text, text) from public, anon;
grant execute on function public.update_own_agency_member_profile(text, text, text) to authenticated;

alter table public.user_preferences enable row level security;
alter table public.notification_preferences enable row level security;
revoke all on public.user_preferences, public.notification_preferences from public, anon, authenticated;
grant select, insert, update on public.user_preferences, public.notification_preferences to authenticated;

drop policy if exists user_preferences_read_own on public.user_preferences;
create policy user_preferences_read_own on public.user_preferences
  for select to authenticated
  using (member_id = (select auth.uid()) and (select public.is_active_agency_member()));
drop policy if exists user_preferences_insert_own on public.user_preferences;
create policy user_preferences_insert_own on public.user_preferences
  for insert to authenticated
  with check (member_id = (select auth.uid()) and (select public.is_active_agency_member()));
drop policy if exists user_preferences_update_own on public.user_preferences;
create policy user_preferences_update_own on public.user_preferences
  for update to authenticated
  using (member_id = (select auth.uid()) and (select public.is_active_agency_member()))
  with check (member_id = (select auth.uid()) and (select public.is_active_agency_member()));

drop policy if exists notification_preferences_read_own on public.notification_preferences;
create policy notification_preferences_read_own on public.notification_preferences
  for select to authenticated
  using (member_id = (select auth.uid()) and (select public.is_active_agency_member()));
drop policy if exists notification_preferences_insert_own on public.notification_preferences;
create policy notification_preferences_insert_own on public.notification_preferences
  for insert to authenticated
  with check (member_id = (select auth.uid()) and (select public.is_active_agency_member()));
drop policy if exists notification_preferences_update_own on public.notification_preferences;
create policy notification_preferences_update_own on public.notification_preferences
  for update to authenticated
  using (member_id = (select auth.uid()) and (select public.is_active_agency_member()))
  with check (member_id = (select auth.uid()) and (select public.is_active_agency_member()));

drop trigger if exists user_preferences_set_updated_at on public.user_preferences;
create trigger user_preferences_set_updated_at
  before update on public.user_preferences
  for each row execute function public.set_updated_at();
drop trigger if exists notification_preferences_set_updated_at on public.notification_preferences;
create trigger notification_preferences_set_updated_at
  before update on public.notification_preferences
  for each row execute function public.set_updated_at();

create or replace function public.filter_agency_notification_preferences()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare enabled boolean;
begin
  select p.in_app_enabled and case new.notification_type
    when 'task_created' then p.task_assignment
    when 'task_assigned' then p.task_assignment
    when 'task_updated' then p.task_status_updates
    when 'approval_requested' then p.approval_updates
    when 'approval_reviewed' then p.approval_updates
    else true
  end
    into enabled
    from public.notification_preferences p
   where p.member_id = new.recipient_user_id;
  if not found then return new; end if;
  if not coalesce(enabled, false) then return null; end if;
  return new;
end;
$$;

drop trigger if exists notifications_respect_preferences on public.notifications;
create trigger notifications_respect_preferences
  before insert on public.notifications
  for each row execute function public.filter_agency_notification_preferences();

create or replace function public.filter_work_task_notification_preferences()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare enabled boolean;
begin
  select p.in_app_enabled and case new.notification_type
    when 'task_assigned' then p.task_assignment
    when 'collaborator_added' then p.collaborator_updates
    when 'pic_changed' then p.collaborator_updates
    when 'deadline_changed' then p.deadline_reminders
    else true
  end
    into enabled
    from public.notification_preferences p
   where p.member_id = new.recipient_id;
  if not found then return new; end if;
  if not coalesce(enabled, false) then return null; end if;
  return new;
end;
$$;

drop trigger if exists work_task_notifications_respect_preferences on public.work_task_notifications;
create trigger work_task_notifications_respect_preferences
  before insert on public.work_task_notifications
  for each row execute function public.filter_work_task_notification_preferences();

revoke all on function public.filter_agency_notification_preferences() from public, anon, authenticated;
revoke all on function public.filter_work_task_notification_preferences() from public, anon, authenticated;
