-- Production-specific, forward-only Web Push hardening.
-- Applying this migration changes the Production database schema and RPC definitions.
-- It does not modify or repair Supabase migration history.

do $$
declare
  preference_column_count integer;
  existing_destination_definition text;
begin
  if to_regclass('public.agency_members') is null
     or to_regclass('public.notification_preferences') is null
     or to_regclass('public.push_subscriptions') is null
     or to_regclass('public.push_notification_queue') is null
     or to_regclass('public.push_delivery_attempts') is null then
    raise exception 'web_push_production_prerequisite_missing';
  end if;

  if not exists (
    select 1
    from pg_attribute
    where attrelid = 'public.push_notification_queue'::regclass
      and attname = 'image_path'
      and not attisdropped
  ) then
    raise exception 'web_push_production_image_path_must_be_preserved';
  end if;

  select count(*)
  into preference_column_count
  from pg_attribute
  where attrelid = 'public.notification_preferences'::regclass
    and attname = any(array[
      'push_enabled','approval_updates','task_assignment','task_status_updates',
      'collaborator_updates','deadline_reminders','push_high_priority',
      'push_normal_priority','push_low_priority','category_invoice',
      'category_purchase_order','category_sales','category_inventory',
      'category_system','category_announcements'
    ])
    and not attisdropped;
  if preference_column_count <> 15 then
    raise exception 'web_push_production_preference_contract_incomplete';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'postgres')
     or not exists (select 1 from pg_roles where rolname = 'anon')
     or not exists (select 1 from pg_roles where rolname = 'authenticated')
     or not exists (select 1 from pg_roles where rolname = 'service_role') then
    raise exception 'web_push_production_roles_missing';
  end if;
  if to_regprocedure('public.is_active_agency_member()') is null
     or to_regprocedure('public.set_updated_at()') is null
     or to_regprocedure('public.enqueue_web_push(text,uuid,text,text,text,text,text)') is null
     or to_regprocedure('public.claim_due_web_push(integer)') is null then
    raise exception 'web_push_production_rpc_or_helper_contract_missing';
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

  select pg_get_constraintdef(oid)
  into existing_destination_definition
  from pg_constraint
  where conrelid = 'public.push_notification_queue'::regclass
    and conname = 'push_notification_queue_destination_url_check';
  if not found
     or existing_destination_definition <>
       'CHECK (("left"(destination_url, 1) = ''/''::text))' then
    raise exception 'web_push_destination_constraint_mismatch';
  end if;
end;
$$;

do $$
begin
  if exists (
    select 1
    from public.push_notification_queue
    where source_key is null
       or length(source_key) not between 1 and 300
       or destination_url is null
       or length(destination_url) not between 1 and 500
       or left(destination_url, 1) <> '/'
       or left(destination_url, 2) = '//'
       or position(chr(10) in destination_url) > 0
       or position(chr(13) in destination_url) > 0
       or position(chr(92) in destination_url) > 0
       or destination_url ~ '[[:cntrl:]]'
       or attempt_count not between 0 and 5
  ) then
    raise exception 'web_push_queue_data_fails_hardening_contract';
  end if;
  if exists (
    select 1
    from public.push_delivery_attempts
    where (provider_status is not null and provider_status not between 100 and 599)
       or (error_code is not null and length(error_code) > 120)
  ) then
    raise exception 'web_push_delivery_attempt_data_fails_hardening_contract';
  end if;
end;
$$;

do $$
declare
  constraint_spec record;
  existing_constraint record;
begin
  for constraint_spec in
    select *
    from (values
      (
        'push_notification_queue'::text,
        'push_notification_queue_source_key_check'::text,
        'CHECK (((length(source_key) >= 1) AND (length(source_key) <= 300)))'::text,
        'length(source_key) between 1 and 300'::text
      ),
      (
        'push_notification_queue',
        'push_notification_queue_destination_url_safe_check',
        'CHECK ((((length(destination_url) >= 1) AND (length(destination_url) <= 500)) AND ("left"(destination_url, 1) = ''/''::text) AND ("left"(destination_url, 2) <> ''//''::text) AND (POSITION((chr(10)) IN (destination_url)) = 0) AND (POSITION((chr(13)) IN (destination_url)) = 0) AND (POSITION((chr(92)) IN (destination_url)) = 0) AND (destination_url !~ ''[[:cntrl:]]''::text)))',
        'length(destination_url) between 1 and 500
          and left(destination_url, 1) = ''/''
          and left(destination_url, 2) <> ''//''
          and position(chr(10) in destination_url) = 0
          and position(chr(13) in destination_url) = 0
          and position(chr(92) in destination_url) = 0
          and destination_url !~ ''[[:cntrl:]]'''
      ),
      (
        'push_notification_queue',
        'push_notification_queue_attempt_count_check',
        'CHECK (((attempt_count >= 0) AND (attempt_count <= 5)))',
        'attempt_count between 0 and 5'
      ),
      (
        'push_delivery_attempts',
        'push_delivery_attempts_provider_status_check',
        'CHECK (((provider_status IS NULL) OR ((provider_status >= 100) AND (provider_status <= 599))))',
        'provider_status is null or provider_status between 100 and 599'
      ),
      (
        'push_delivery_attempts',
        'push_delivery_attempts_error_code_check',
        'CHECK (((error_code IS NULL) OR (length(error_code) <= 120)))',
        'error_code is null or length(error_code) <= 120'
      )
    ) as specs(table_name, constraint_name, expected_definition, new_expression)
  loop
    select conname, contype, convalidated, pg_get_constraintdef(oid) as definition
    into existing_constraint
    from pg_constraint
    where conrelid = format('public.%I', constraint_spec.table_name)::regclass
      and conname = constraint_spec.constraint_name;

    if found then
      if existing_constraint.contype <> 'c'
         or not existing_constraint.convalidated
         or existing_constraint.definition <> constraint_spec.expected_definition then
        raise exception '%_definition_mismatch', constraint_spec.constraint_name;
      end if;
    else
      execute format(
        'alter table public.%I add constraint %I check (%s)',
        constraint_spec.table_name,
        constraint_spec.constraint_name,
        constraint_spec.new_expression
      );
    end if;
  end loop;
end;
$$;

do $$
declare
  expected_index_oid oid;
  equivalent_index_name text;
  index_record record;
begin
  select c.oid
  into expected_index_oid
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname = 'push_queue_expired_lease_idx';

  if expected_index_oid is not null then
    select c.relkind, i.indrelid, am.amname, i.indisunique,
           i.indisvalid, i.indisready, i.indnatts, i.indnkeyatts,
           (
             select array_agg(a.attname order by key_column.ordinality)
             from unnest(i.indkey) with ordinality as key_column(attnum, ordinality)
             join pg_attribute a
               on a.attrelid = i.indrelid and a.attnum = key_column.attnum
           ) as index_columns,
           pg_get_expr(i.indpred, i.indrelid) as predicate
    into index_record
    from pg_class c
    left join pg_index i on i.indexrelid = c.oid
    left join pg_am am on am.oid = c.relam
    where c.oid = expected_index_oid;

    if index_record.relkind <> 'i'
       or index_record.indrelid <> 'public.push_notification_queue'::regclass
       or index_record.amname <> 'btree'
       or index_record.indisunique
       or not index_record.indisvalid
       or not index_record.indisready
       or index_record.indnatts <> 2
       or index_record.indnkeyatts <> 2
       or index_record.index_columns <> array['locked_until', 'created_at']::name[]
       or index_record.predicate <> '(status = ''sending''::text)' then
      raise exception 'push_queue_expired_lease_idx_definition_mismatch';
    end if;
  else
    select c.relname
    into equivalent_index_name
    from pg_index i
    join pg_class c on c.oid = i.indexrelid
    join pg_am am on am.oid = c.relam
    where i.indrelid = 'public.push_notification_queue'::regclass
      and c.relkind = 'i'
      and am.amname = 'btree'
      and not i.indisunique
      and i.indisvalid
      and i.indisready
      and i.indnatts = 2
      and i.indnkeyatts = 2
      and (
        select array_agg(a.attname order by key_column.ordinality)
        from unnest(i.indkey) with ordinality as key_column(attnum, ordinality)
        join pg_attribute a
          on a.attrelid = i.indrelid and a.attnum = key_column.attnum
      ) = array['locked_until', 'created_at']::name[]
      and pg_get_expr(i.indpred, i.indrelid) = '(status = ''sending''::text)'
    order by c.relname
    limit 1;

    if equivalent_index_name is not null then
      raise notice 'using equivalent expired-lease index %', equivalent_index_name;
    else
      execute 'create index push_queue_expired_lease_idx
        on public.push_notification_queue using btree (locked_until, created_at)
        where status = ''sending''';
    end if;
  end if;
end;
$$;

revoke update on public.push_subscriptions
  from public, anon, authenticated;

grant update (member_id, endpoint, p256dh, auth)
  on public.push_subscriptions to authenticated;

do $$
declare
  existing_policy record;
  authenticated_role oid;
  normalized_using text := '((member_id = ( SELECT auth.uid() AS uid)) AND ( SELECT is_active_agency_member() AS is_active_agency_member))';
begin
  select oid into authenticated_role from pg_roles where rolname = 'authenticated';

  if exists (
    select 1
    from pg_policy p
    where p.polrelid = 'public.push_subscriptions'::regclass
      and p.polcmd in ('w', '*')
      and p.polname <> 'push_subscriptions_own_update'
      and (
        0::oid = any(p.polroles)
        or authenticated_role = any(p.polroles)
      )
  ) then
    raise exception 'conflicting_push_subscriptions_update_policy_exists';
  end if;

  select p.oid, p.polcmd, p.polroles, p.polpermissive,
         regexp_replace(pg_get_expr(p.polqual, p.polrelid), 'public\.', '', 'g') as using_expression,
         regexp_replace(pg_get_expr(p.polwithcheck, p.polrelid), 'public\.', '', 'g') as check_expression
  into existing_policy
  from pg_policy p
  where p.polrelid = 'public.push_subscriptions'::regclass
    and p.polname = 'push_subscriptions_own_update';

  if found then
    if existing_policy.polcmd <> 'w'
       or not existing_policy.polpermissive
       or existing_policy.polroles <> array[authenticated_role]::oid[]
       or existing_policy.using_expression <> normalized_using
       or existing_policy.check_expression <> normalized_using then
      raise exception 'push_subscriptions_own_update_policy_mismatch';
    end if;
  else
    execute 'create policy push_subscriptions_own_update
      on public.push_subscriptions
      for update to authenticated
      using (
        member_id = (select auth.uid())
        and (select public.is_active_agency_member())
      )
      with check (
        member_id = (select auth.uid())
        and (select public.is_active_agency_member())
      )';
  end if;
end;
$$;

do $$
declare
  trigger_record record;
begin
  if to_regclass('public.push_subscriptions') is not null then
    select *
    into trigger_record
    from pg_trigger
    where tgrelid = 'public.push_subscriptions'::regclass
      and tgname = 'push_subscriptions_set_updated_at'
      and not tgisinternal;
    if found then
      if trigger_record.tgfoid <> to_regprocedure('public.set_updated_at()')
         or trigger_record.tgtype <> 19
         or coalesce(trigger_record.tgattr::text, '') <> ''
         or trigger_record.tgqual is not null
         or trigger_record.tgnargs <> 0
         or trigger_record.tgenabled <> 'O' then
        raise exception 'push_subscriptions_set_updated_at_definition_mismatch';
      end if;
    else
      execute 'create trigger push_subscriptions_set_updated_at
        before update on public.push_subscriptions
        for each row execute function public.set_updated_at()';
    end if;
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
    source_key,
    member_id,
    category,
    priority,
    title,
    message,
    destination_url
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