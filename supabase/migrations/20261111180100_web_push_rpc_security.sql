-- Reconcile Web Push RPC implementations after the notification migration chain.
-- Existing functions are replaced only with the stronger reviewed parameter/ACL contract.

do $$
begin
  if to_regclass('public.agency_members') is null
     or to_regclass('public.notification_preferences') is null
     or to_regclass('public.push_notification_queue') is null then
    raise exception 'web_push_rpc_prerequisite_missing_agency_member_preferences_or_queue';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'postgres')
     or not exists (select 1 from pg_roles where rolname = 'service_role') then
    raise exception 'web_push_rpc_requires_postgres_and_service_role';
  end if;
  if to_regprocedure('public.enqueue_web_push(text,uuid,text,text,text,text,text)') is null
     or to_regprocedure('public.claim_due_web_push(integer)') is null then
    raise exception 'web_push_rpc_existing_functions_missing';
  end if;
  if (
    select count(*) from pg_attribute
    where attrelid = 'public.notification_preferences'::regclass
      and attname = any(array['push_enabled','approval_updates','task_assignment',
        'task_status_updates','collaborator_updates','deadline_reminders',
        'push_high_priority','push_normal_priority','push_low_priority',
        'category_invoice','category_purchase_order','category_sales',
        'category_inventory','category_system','category_announcements'])
      and not attisdropped
  ) <> 15 then
    raise exception 'web_push_rpc_notification_preference_contract_mismatch';
  end if;
  if not exists (
    select 1
    from pg_proc
    where oid = to_regprocedure('public.enqueue_web_push(text,uuid,text,text,text,text,text)')
      and prorettype = 'void'::regtype
      and not proretset
  ) then
    raise exception 'enqueue_web_push_return_type_mismatch';
  end if;
  if not exists (
    select 1
    from pg_proc
    join pg_class
      on pg_class.oid = 'public.push_notification_queue'::regclass
    where pg_proc.oid = to_regprocedure('public.claim_due_web_push(integer)')
      and prorettype = pg_class.reltype
      and proretset
  ) then
    raise exception 'claim_due_web_push_return_type_mismatch';
  end if;
end;
$$;

create or replace function public.enqueue_web_push(
  p_source_key text,
  p_member_id uuid,
  p_category text,
  p_priority text,
  p_title text,
  p_message text,
  p_destination_url text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  preference_enabled boolean;
begin
  if p_source_key is null
     or length(p_source_key) not between 1 and 300
     or p_member_id is null
     or p_category is null
     or p_category not in (
       'task', 'approval', 'invoice', 'purchase_order',
       'sales', 'inventory', 'system', 'announcement'
     )
     or p_priority is null
     or p_priority not in ('high', 'normal', 'low')
     or p_title is null
     or length(btrim(p_title)) not between 1 and 120
     or p_message is null
     or length(btrim(p_message)) not between 1 and 240
     or p_destination_url is null
     or length(p_destination_url) not between 1 and 500
     or left(p_destination_url, 1) <> '/'
     or left(p_destination_url, 2) = '//'
     or position(chr(10) in p_destination_url) > 0
     or position(chr(13) in p_destination_url) > 0
     or position(chr(92) in p_destination_url) > 0
     or p_destination_url ~ '[[:cntrl:]]' then
    raise exception 'invalid_push_notification_payload';
  end if;

  if not exists (
    select 1
    from public.agency_members m
    where m.id = p_member_id
      and m.is_active
  ) then
    raise exception 'active_push_recipient_required';
  end if;

  select
    pref.push_enabled
    and case p_category
      when 'task' then
        pref.task_assignment
        or pref.task_status_updates
        or pref.collaborator_updates
        or pref.deadline_reminders
      when 'approval' then pref.approval_updates
      when 'invoice' then pref.category_invoice
      when 'purchase_order' then pref.category_purchase_order
      when 'sales' then pref.category_sales
      when 'inventory' then pref.category_inventory
      when 'system' then pref.category_system
      when 'announcement' then pref.category_announcements
      else false
    end
    and case p_priority
      when 'high' then pref.push_high_priority
      when 'normal' then pref.push_normal_priority
      when 'low' then pref.push_low_priority
      else false
    end
  into preference_enabled
  from public.notification_preferences pref
  where pref.member_id = p_member_id;

  if not coalesce(preference_enabled, false) then
    return;
  end if;

  insert into public.push_notification_queue (
    source_key, member_id, category, priority, title, message, destination_url
  )
  values (
    p_source_key,
    p_member_id,
    p_category,
    p_priority,
    btrim(p_title),
    btrim(p_message),
    p_destination_url
  )
  on conflict (source_key) do nothing;
end;
$$;

alter function public.enqueue_web_push(text, uuid, text, text, text, text, text)
  owner to postgres;
revoke all on function public.enqueue_web_push(text, uuid, text, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.enqueue_web_push(text, uuid, text, text, text, text, text)
  to service_role;

create or replace function public.claim_due_web_push(p_batch_size integer default 30)
returns setof public.push_notification_queue
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.push_notification_queue q
  set status = 'failed',
      locked_until = null,
      last_error = coalesce(
        q.last_error,
        'Push attempt limit reached after worker lease expired.'
      )
  where q.attempt_count >= 5
    and (
      q.status = 'pending'
      or (
        q.status = 'sending'
        and (q.locked_until is null or q.locked_until <= now())
      )
    );

  return query
  with due as (
    select q.id
    from public.push_notification_queue q
    where q.attempt_count < 5
      and (
        (q.status = 'pending' and q.scheduled_at <= now())
        or (
          q.status = 'sending'
          and (q.locked_until is null or q.locked_until <= now())
        )
      )
    order by q.scheduled_at, q.created_at, q.id
    for update skip locked
    limit least(greatest(coalesce(p_batch_size, 30), 1), 100)
  )
  update public.push_notification_queue q
  set status = 'sending',
      attempt_count = q.attempt_count + 1,
      locked_until = now() + interval '3 minutes'
  from due
  where q.id = due.id
  returning q.*;
end;
$$;

alter function public.claim_due_web_push(integer)
  owner to postgres;
revoke all on function public.claim_due_web_push(integer)
  from public, anon, authenticated, service_role;
grant execute on function public.claim_due_web_push(integer)
  to service_role;
