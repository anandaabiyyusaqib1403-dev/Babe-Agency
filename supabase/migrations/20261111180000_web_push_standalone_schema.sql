-- Incremental Web Push hardening after the existing notification migrations.
-- This migration preserves and validates the Web Push chain; it does not recreate tables.

do $$
declare
  required_column_count integer;
  existing_policy record;
  authenticated_role oid;
  normalized_using text := '((member_id = ( SELECT auth.uid() AS uid)) AND ( SELECT is_active_agency_member() AS is_active_agency_member))';
begin
  if to_regclass('public.agency_members') is null
     or to_regclass('public.notification_preferences') is null
     or to_regclass('public.push_subscriptions') is null
     or to_regclass('public.push_notification_queue') is null
     or to_regclass('public.push_delivery_attempts') is null then
    raise exception 'web_push_schema_prerequisite_missing';
  end if;

  if to_regprocedure('public.is_active_agency_member()') is null
     or to_regprocedure('public.set_updated_at()') is null then
    raise exception 'web_push_schema_requires_workspace_member_helpers';
  end if;

  if not exists (select 1 from pg_roles where rolname = 'anon')
     or not exists (select 1 from pg_roles where rolname = 'authenticated')
     or not exists (select 1 from pg_roles where rolname = 'service_role')
     or not exists (select 1 from pg_roles where rolname = 'postgres') then
    raise exception 'web_push_schema_requires_supabase_roles';
  end if;

  select count(*)
  into required_column_count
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
  if required_column_count <> 15 then
    raise exception 'web_push_notification_preference_contract_mismatch';
  end if;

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

revoke update on public.push_subscriptions
  from public, anon, authenticated;

grant update (member_id, endpoint, p256dh, auth)
  on public.push_subscriptions to authenticated;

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
        'length(source_key) between 1 and 300'::text
      ),
      (
        'push_notification_queue',
        'push_notification_queue_destination_url_safe_check',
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
        'attempt_count between 0 and 5'
      ),
      (
        'push_delivery_attempts',
        'push_delivery_attempts_provider_status_check',
        'provider_status is null or provider_status between 100 and 599'
      ),
      (
        'push_delivery_attempts',
        'push_delivery_attempts_error_code_check',
        'error_code is null or length(error_code) <= 120'
      )
    ) as specs(table_name, constraint_name, new_expression)
  loop
    select conname, contype, convalidated
    into existing_constraint
    from pg_constraint
    where conrelid = format('public.%I', constraint_spec.table_name)::regclass
      and conname = constraint_spec.constraint_name;

    if found then
      if existing_constraint.contype <> 'c' or not existing_constraint.convalidated then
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

    if equivalent_index_name is null then
      execute 'create index push_queue_expired_lease_idx
        on public.push_notification_queue using btree (locked_until, created_at)
        where status = ''sending''';
    end if;
  end if;
end;
$$;

do $$
declare
  trigger_record record;
begin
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
end;
$$;
