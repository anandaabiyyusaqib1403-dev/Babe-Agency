begin;

create table public.content_schedule_history (
  id uuid primary key default gen_random_uuid(),
  content_schedule_id uuid references public.content_schedules(id) on delete set null,
  changed_by uuid references public.agency_members(id) on delete set null,
  changed_at timestamptz not null default now(),
  previous_values jsonb not null,
  current_values jsonb not null
);

create index content_schedule_history_schedule_idx
  on public.content_schedule_history(content_schedule_id, changed_at desc);
create index content_schedules_duplicate_check_idx
  on public.content_schedules(content_id, platform, scheduled_at)
  where publication_status <> 'cancelled';

alter table public.content_schedule_history enable row level security;
revoke all on public.content_schedule_history from public, anon, authenticated;
grant select on public.content_schedule_history to authenticated;
create policy content_schedule_history_active_read
  on public.content_schedule_history
  for select to authenticated
  using ((select public.is_active_agency_member()));

create function public.capture_content_schedule_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if row(
    old.content_id, old.client_id, old.platform, old.scheduled_at, old.published_at,
    old.publication_status, old.post_url, old.responsible_user_id, old.notes
  ) is distinct from row(
    new.content_id, new.client_id, new.platform, new.scheduled_at, new.published_at,
    new.publication_status, new.post_url, new.responsible_user_id, new.notes
  ) then
    insert into public.content_schedule_history (
      content_schedule_id, changed_by, previous_values, current_values
    ) values (
      old.id,
      auth.uid(),
      jsonb_build_object(
        'content_id', old.content_id,
        'client_id', old.client_id,
        'platform', old.platform,
        'scheduled_at', old.scheduled_at,
        'published_at', old.published_at,
        'publication_status', old.publication_status,
        'post_url', old.post_url,
        'responsible_user_id', old.responsible_user_id,
        'notes', old.notes
      ),
      jsonb_build_object(
        'content_id', new.content_id,
        'client_id', new.client_id,
        'platform', new.platform,
        'scheduled_at', new.scheduled_at,
        'published_at', new.published_at,
        'publication_status', new.publication_status,
        'post_url', new.post_url,
        'responsible_user_id', new.responsible_user_id,
        'notes', new.notes
      )
    );
  end if;
  return new;
end;
$$;

revoke all on function public.capture_content_schedule_history() from public, anon, authenticated;
create trigger content_schedules_history
  after update of content_id, client_id, platform, scheduled_at, published_at,
    publication_status, post_url, responsible_user_id, notes
  on public.content_schedules
  for each row execute function public.capture_content_schedule_history();

commit;
