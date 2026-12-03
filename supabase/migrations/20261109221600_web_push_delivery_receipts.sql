alter table public.push_notification_queue
  add column if not exists delivered_subscription_ids uuid[] not null default '{}'::uuid[];

create table if not exists public.push_delivery_attempts (
  id uuid primary key default gen_random_uuid(),
  queue_id uuid not null references public.push_notification_queue(id) on delete cascade,
  subscription_id uuid references public.push_subscriptions(id) on delete set null,
  attempt_number integer not null check(attempt_number between 1 and 5),
  result text not null check(result in ('accepted','retryable_failure','permanent_failure','expired')),
  provider_status integer,
  error_code text,
  created_at timestamptz not null default now()
);
create index if not exists push_delivery_attempts_queue_idx on public.push_delivery_attempts(queue_id,created_at desc);
alter table public.push_delivery_attempts enable row level security;
revoke all on public.push_delivery_attempts from public,anon,authenticated;
grant select on public.push_delivery_attempts to authenticated;
grant select, insert, update, delete on public.push_delivery_attempts to service_role;
drop policy if exists push_delivery_attempts_own_read on public.push_delivery_attempts;
create policy push_delivery_attempts_own_read on public.push_delivery_attempts for select to authenticated using(exists(select 1 from public.push_notification_queue q where q.id=queue_id and q.member_id=(select auth.uid()) and (select public.is_active_agency_member())));
