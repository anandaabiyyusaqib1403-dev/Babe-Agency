alter table public.notification_preferences
  add column if not exists push_enabled boolean not null default false,
  add column if not exists quiet_hours_enabled boolean not null default false,
  add column if not exists quiet_hours_start time not null default time '22:00',
  add column if not exists quiet_hours_end time not null default time '07:00',
  add column if not exists quiet_hours_days integer[] not null default array[0,1,2,3,4,5,6],
  add column if not exists allow_critical_during_quiet_hours boolean not null default false,
  add column if not exists push_high_priority boolean not null default true,
  add column if not exists push_normal_priority boolean not null default true,
  add column if not exists push_low_priority boolean not null default false,
  add column if not exists category_invoice boolean not null default true,
  add column if not exists category_purchase_order boolean not null default true,
  add column if not exists category_sales boolean not null default true,
  add column if not exists category_inventory boolean not null default true,
  add column if not exists category_system boolean not null default true,
  add column if not exists category_announcements boolean not null default true;

do $$ begin
  if not exists (select 1 from pg_constraint where conname='notification_preferences_quiet_days_check' and conrelid='public.notification_preferences'::regclass) then
    alter table public.notification_preferences add constraint notification_preferences_quiet_days_check
      check (quiet_hours_days <@ array[0,1,2,3,4,5,6]::integer[]);
  end if;
end $$;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.agency_members(id) on delete cascade,
  endpoint text not null unique check (length(endpoint) between 1 and 2048),
  p256dh text not null check (length(p256dh) between 20 and 200),
  auth text not null check (length(auth) between 10 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists push_subscriptions_member_idx on public.push_subscriptions(member_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from public, anon, authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant select, insert, update, delete on public.push_subscriptions to service_role;
drop policy if exists push_subscriptions_own_read on public.push_subscriptions;
drop policy if exists push_subscriptions_own_insert on public.push_subscriptions;
drop policy if exists push_subscriptions_own_update on public.push_subscriptions;
drop policy if exists push_subscriptions_own_delete on public.push_subscriptions;
drop policy if exists push_subscriptions_own on public.push_subscriptions;
drop policy if exists push_subscriptions_insert_own on public.push_subscriptions;
drop policy if exists push_subscriptions_delete_own on public.push_subscriptions;
create policy push_subscriptions_own_read on public.push_subscriptions for select to authenticated using(member_id=(select auth.uid()) and (select public.is_active_agency_member()));
create policy push_subscriptions_own_insert on public.push_subscriptions for insert to authenticated with check(member_id=(select auth.uid()) and (select public.is_active_agency_member()));
create policy push_subscriptions_own_update on public.push_subscriptions for update to authenticated using(member_id=(select auth.uid()) and (select public.is_active_agency_member())) with check(member_id=(select auth.uid()) and (select public.is_active_agency_member()));
create policy push_subscriptions_own_delete on public.push_subscriptions for delete to authenticated using(member_id=(select auth.uid()) and (select public.is_active_agency_member()));

create table if not exists public.push_notification_queue (
  id uuid primary key default gen_random_uuid(),
  source_key text not null unique,
  member_id uuid not null references public.agency_members(id) on delete cascade,
  category text not null check(category in ('task','approval','invoice','purchase_order','sales','inventory','system','announcement')),
  priority text not null check(priority in ('high','normal','low')),
  title text not null check(length(title) between 1 and 120),
  message text not null check(length(message) between 1 and 240),
  destination_url text not null check(left(destination_url,1)='/'),
  status text not null default 'pending' check(status in ('pending','sending','delivered','cancelled','failed')),
  attempt_count integer not null default 0,
  scheduled_at timestamptz not null default now(),
  delivered_at timestamptz,
  locked_until timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);
create index if not exists push_queue_due_idx on public.push_notification_queue(scheduled_at,created_at) where status='pending';
alter table public.push_notification_queue enable row level security;
revoke all on public.push_notification_queue from public, anon, authenticated;
grant select on public.push_notification_queue to authenticated;
grant select, insert, update, delete on public.push_notification_queue to service_role;
drop policy if exists push_queue_own_read on public.push_notification_queue;
create policy push_queue_own_read on public.push_notification_queue for select to authenticated using(member_id=(select auth.uid()) and (select public.is_active_agency_member()));

create or replace function public.enqueue_web_push(p_source_key text,p_member_id uuid,p_category text,p_priority text,p_title text,p_message text,p_destination_url text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if p_source_key is null or length(p_source_key) not between 1 and 300
   or p_category is null or p_category not in ('task','approval','invoice','purchase_order','sales','inventory','system','announcement')
   or p_priority is null or p_priority not in ('high','normal','low')
   or p_title is null or length(p_title) not between 1 and 120
   or p_message is null or length(p_message) not between 1 and 240
   or p_destination_url is null or left(p_destination_url,1)<>'/' or left(p_destination_url,2)='//' then
   raise exception 'invalid_push_notification';
 end if;
 if not exists(select 1 from public.agency_members m where m.id=p_member_id and m.is_active) then return; end if;
 if not exists(select 1 from public.notification_preferences p where p.member_id=p_member_id and p.push_enabled
   and case p_category when 'invoice' then p.category_invoice when 'purchase_order' then p.category_purchase_order when 'sales' then p.category_sales when 'inventory' then p.category_inventory when 'system' then p.category_system when 'announcement' then p.category_announcements when 'approval' then p.approval_updates when 'task' then p.task_assignment or p.task_status_updates or p.collaborator_updates or p.deadline_reminders else true end
   and case p_priority when 'high' then p.push_high_priority when 'normal' then p.push_normal_priority else p.push_low_priority end) then return; end if;
 insert into public.push_notification_queue(source_key,member_id,category,priority,title,message,destination_url)
 values(p_source_key,p_member_id,p_category,p_priority,p_title,p_message,p_destination_url) on conflict(source_key) do nothing;
end $$;
revoke all on function public.enqueue_web_push(text,uuid,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.enqueue_web_push(text,uuid,text,text,text,text,text) to service_role;

create or replace function public.filter_agency_notification_preferences()
returns trigger language plpgsql security definer set search_path='' as $$
declare event_enabled boolean; in_app_enabled boolean; category_name text; destination text;
begin
 select p.in_app_enabled,
   case new.notification_type
     when 'task_created' then p.task_assignment
     when 'task_assigned' then p.task_assignment
     when 'task_updated' then p.task_status_updates
     when 'approval_requested' then p.approval_updates
     when 'approval_reviewed' then p.approval_updates
     else true
   end
 into in_app_enabled,event_enabled
 from public.notification_preferences p
 where p.member_id=new.recipient_user_id;
 if not found then return new; end if;
 if not coalesce(event_enabled,false) then return null; end if;
 if not coalesce(in_app_enabled,false) then
   category_name:=case new.notification_type
     when 'approval_requested' then 'approval'
     when 'approval_reviewed' then 'approval'
     when 'invoice_status' then 'invoice'
     else 'task'
   end;
   destination:=case when new.reference_type='content_approval' then '/approval' when new.reference_type='invoice' then '/invoice-management' else '/tasks' end;
   perform public.enqueue_web_push('notification:'||new.id::text,new.recipient_user_id,category_name,'normal',new.title,new.message,destination);
   return null;
 end if;
 return new;
end $$;

create or replace function public.filter_work_task_notification_preferences()
returns trigger language plpgsql security definer set search_path='' as $$
declare event_enabled boolean; in_app_enabled boolean;
begin
 select p.in_app_enabled,
   case new.notification_type
     when 'task_assigned' then p.task_assignment
     when 'collaborator_added' then p.collaborator_updates
     when 'pic_changed' then p.collaborator_updates
     when 'deadline_changed' then p.deadline_reminders
     else true
   end
 into in_app_enabled,event_enabled
 from public.notification_preferences p
 where p.member_id=new.recipient_id;
 if not found then return new; end if;
 if not coalesce(event_enabled,false) then return null; end if;
 if not coalesce(in_app_enabled,false) then
   perform public.enqueue_web_push('work-notification:'||new.id::text,new.recipient_id,'task','normal',new.title,new.message,'/weekly-planner');
   return null;
 end if;
 return new;
end $$;

create or replace function public.enqueue_existing_notification_push()
returns trigger language plpgsql security definer set search_path='' as $$
declare category_name text; priority_name text; destination text;
begin
 category_name:=case new.notification_type
   when 'approval_requested' then 'approval'
   when 'approval_reviewed' then 'approval'
   when 'invoice_status' then 'invoice'
   else 'task'
 end;
 priority_name:='normal';
 destination:=case when new.reference_type='content_approval' then '/approval' when new.reference_type='invoice' then '/invoice-management' else '/tasks' end;
 perform public.enqueue_web_push('notification:'||new.id::text,new.recipient_user_id,category_name,priority_name,new.title,new.message,destination);
 return new;
end $$;
drop trigger if exists notifications_enqueue_web_push on public.notifications;
create trigger notifications_enqueue_web_push after insert on public.notifications for each row execute function public.enqueue_existing_notification_push();

create or replace function public.enqueue_existing_work_task_push()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform public.enqueue_web_push('work-notification:'||new.id::text,new.recipient_id,
   case when new.notification_type='deadline_changed' then 'task' else 'task' end,
   'normal',new.title,new.message,'/weekly-planner');
 return new;
end $$;
drop trigger if exists work_task_notifications_enqueue_web_push on public.work_task_notifications;
create trigger work_task_notifications_enqueue_web_push after insert on public.work_task_notifications for each row execute function public.enqueue_existing_work_task_push();
revoke all on function public.enqueue_existing_notification_push() from public,anon,authenticated;
revoke all on function public.enqueue_existing_work_task_push() from public,anon,authenticated;

create or replace function public.claim_due_web_push(p_batch_size integer default 30)
returns setof public.push_notification_queue language plpgsql security definer set search_path='' as $$
begin
 return query with due as (
   select q.id from public.push_notification_queue q
   where q.attempt_count<5 and ((q.status='pending' and q.scheduled_at<=now()) or (q.status='sending' and q.locked_until<now()))
   order by q.scheduled_at,q.created_at for update skip locked limit least(greatest(p_batch_size,1),100)
 ) update public.push_notification_queue q set status='sending',attempt_count=q.attempt_count+1,locked_until=now()+interval '3 minutes' from due where q.id=due.id returning q.*;
end $$;
revoke all on function public.claim_due_web_push(integer) from public,anon,authenticated;
grant execute on function public.claim_due_web_push(integer) to service_role;
