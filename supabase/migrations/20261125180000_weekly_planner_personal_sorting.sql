create table if not exists public.weekly_planner_personal_sort_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.agency_members(id) on delete cascade,
  workspace_id uuid not null references public.agency_settings(id) on delete restrict,
  filter_key text not null,
  task_id uuid not null references public.work_tasks(id) on delete cascade,
  position integer not null check (position >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint weekly_planner_personal_sort_filter_check
    check (filter_key in ('all','open','my_tasks','in_progress','in_review','revision','completed')),
  constraint weekly_planner_personal_sort_unique
    unique (user_id, workspace_id, filter_key, task_id)
);

create unique index if not exists weekly_planner_personal_sort_position_unique
  on public.weekly_planner_personal_sort_preferences (user_id, workspace_id, filter_key, position);

create table if not exists public.weekly_planner_sort_versions (
  user_id uuid not null references public.agency_members(id) on delete cascade,
  workspace_id uuid not null references public.agency_settings(id) on delete restrict,
  filter_key text not null,
  version bigint not null default 1,
  updated_at timestamptz not null default now(),
  constraint weekly_planner_sort_version_filter_check
    check (filter_key in ('all','open','my_tasks','in_progress','in_review','revision','completed')),
  primary key (user_id, workspace_id, filter_key)
);

create table if not exists public.weekly_planner_sort_undo (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.agency_members(id) on delete cascade,
  workspace_id uuid not null references public.agency_settings(id) on delete restrict,
  tab_id text not null,
  filter_key text not null,
  action_type text not null,
  before_task_ids uuid[] not null,
  after_task_ids uuid[] not null,
  before_filter_orders jsonb not null default '{}'::jsonb,
  after_filter_orders jsonb not null default '{}'::jsonb,
  expected_version bigint not null,
  expires_at timestamptz not null,
  undone_at timestamptz null,
  created_at timestamptz not null default now(),
  constraint weekly_planner_sort_undo_tab_check
    check (length(trim(tab_id)) between 1 and 128),
  constraint weekly_planner_sort_undo_action_check
    check (action_type in ('drag','move_up','move_down','reset_current','reset_all')),
  constraint weekly_planner_sort_undo_filter_check
    check (filter_key in ('all','open','my_tasks','in_progress','in_review','revision','completed','all_filters')),
  constraint weekly_planner_sort_undo_expiry_check
    check (expires_at > created_at)
);

create index if not exists weekly_planner_sort_undo_active_idx
  on public.weekly_planner_sort_undo (user_id, workspace_id, tab_id, expires_at)
  where undone_at is null;

alter table public.weekly_planner_personal_sort_preferences enable row level security;
alter table public.weekly_planner_sort_versions enable row level security;
alter table public.weekly_planner_sort_undo enable row level security;

drop policy if exists weekly_planner_sort_preferences_owner on public.weekly_planner_personal_sort_preferences;
create policy weekly_planner_sort_preferences_owner
  on public.weekly_planner_personal_sort_preferences
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists weekly_planner_sort_versions_owner on public.weekly_planner_sort_versions;
create policy weekly_planner_sort_versions_owner
  on public.weekly_planner_sort_versions
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists weekly_planner_sort_undo_owner on public.weekly_planner_sort_undo;
create policy weekly_planner_sort_undo_owner
  on public.weekly_planner_sort_undo
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke insert, update, delete on table public.weekly_planner_sort_undo from authenticated;
