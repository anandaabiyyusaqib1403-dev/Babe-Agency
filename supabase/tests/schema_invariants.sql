-- Read-only post-migration assertions. Run in local/development after all migrations.
do $$
declare
  expected_tables text[] := array[
    'agency_members','agency_settings','clients','contents','content_schedules','tasks',
    'task_notification_preferences','task_reminder_events','performances','monthly_reports',
    'monthly_report_versions','social_reports','social_report_items','social_report_versions',
    'report_pdf_jobs','document_categories','agency_documents','invoice_number_sequences',
    'invoices','invoice_items','invoice_payments','invoice_revisions','client_briefs',
    'client_brief_versions','packages','package_content_quotas','client_packages',
    'client_package_quotas','content_pillars','content_creative_briefs','content_storyboards',
    'content_storyboard_rows','content_approvals','content_approval_history','content_revisions',
    'task_activity_logs','email_reminder_queue','agency_billing_profiles','notifications',
    'content_schedule_history'
  ];
  missing text[];
  unprotected text[];
  table_count integer;
begin
  select array_agg(name) into missing
  from unnest(expected_tables) as expected(name)
  where to_regclass('public.' || quote_ident(name)) is null;
  if missing is not null then raise exception 'Missing application tables: %', missing; end if;

  select count(*) into table_count
  from unnest(expected_tables) as expected(name)
  join pg_class c on c.oid=to_regclass('public.' || quote_ident(expected.name))
  where c.relkind in ('r','p');
  if table_count <> 40 then raise exception 'Expected 40 application tables, found %', table_count; end if;

  select array_agg(c.relname order by c.relname) into unprotected
  from pg_class c
  join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind in ('r','p')
    and c.relname=any(expected_tables) and not c.relrowsecurity;
  if unprotected is not null then raise exception 'RLS is disabled: %', unprotected; end if;

  if exists(select 1 from pg_class where oid='public.client_package_quota_usage'::regclass and reloptions @> array['security_invoker=true']) is false then
    raise exception 'Quota view must use security_invoker';
  end if;
  if exists(select 1 from pg_class where oid='public.content_performance'::regclass and reloptions @> array['security_invoker=true']) is false then
    raise exception 'Performance view must use security_invoker';
  end if;
  if not exists(select 1 from pg_indexes where schemaname='public' and indexname='email_reminder_queue_sync_idx') then
    raise exception 'Reminder queue dispatch index is missing';
  end if;
  if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='monthly_reports' and column_name='period_type')
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='social_reports' and column_name='period_type') then
    raise exception 'Report period type columns are missing';
  end if;
  if not exists(select 1 from pg_indexes where schemaname='public' and indexname='monthly_reports_period_identity_uidx')
    or not exists(select 1 from pg_indexes where schemaname='public' and indexname='social_reports_period_identity_uidx') then
    raise exception 'Report period uniqueness indexes are missing';
  end if;
  if not exists(
    select 1 from pg_indexes
    where schemaname='public' and indexname='social_reports_period_identity_uidx'
      and indexdef ilike '%(client_id, platform, period_type, period_start, period_end)%'
  ) then
    raise exception 'Social report identity must include platform';
  end if;
  if not has_function_privilege('authenticated','public.replace_social_report_items(uuid,uuid[],text,date,date)','EXECUTE')
    or not has_function_privilege('authenticated','public.update_social_report_draft(uuid,text,date,date,text,text,text,text,text,jsonb,uuid[])','EXECUTE')
    or has_function_privilege('anon','public.replace_social_report_items(uuid,uuid[],text,date,date)','EXECUTE')
    or has_function_privilege('anon','public.update_social_report_draft(uuid,text,date,date,text,text,text,text,text,jsonb,uuid[])','EXECUTE') then
    raise exception 'Social report source updates must be restricted to authenticated users';
  end if;
  if not exists(
    select 1 from pg_trigger
    where tgrelid='public.monthly_report_versions'::regclass
      and tgname='monthly_report_versions_append_projects' and not tgisinternal
  ) then
    raise exception 'Monthly report snapshots must include dated portfolio projects';
  end if;
  if not exists(select 1 from pg_constraint where conrelid='public.monthly_reports'::regclass and conname='monthly_reports_period_bounds_check')
    or not exists(select 1 from pg_constraint where conrelid='public.social_reports'::regclass and conname='social_reports_period_bounds_check') then
    raise exception 'Report period boundary constraints are missing';
  end if;
  if not exists(select 1 from pg_policies where schemaname='public' and tablename='notifications' and policyname='notifications_read_own') then
    raise exception 'Recipient-only notification policy is missing';
  end if;
  if has_function_privilege('authenticated','public.log_task_activity()','EXECUTE') then
    raise exception 'Authenticated role must not call internal task logger directly';
  end if;
  if to_regclass('public.push_subscriptions') is null
    or to_regclass('public.push_notification_queue') is null
    or to_regclass('public.push_delivery_attempts') is null then
    raise exception 'Web Push tables are missing';
  end if;
  if not has_table_privilege('authenticated','public.push_subscriptions','UPDATE') then
    raise exception 'Authenticated role must be able to refresh its own Web Push subscription';
  end if;
  if not has_function_privilege('service_role','public.enqueue_web_push(text,uuid,text,text,text,text,text)','EXECUTE') then
    raise exception 'Service role must be able to enqueue test Web Push notifications';
  end if;
  if has_function_privilege('authenticated','public.enqueue_web_push(text,uuid,text,text,text,text,text)','EXECUTE')
    or has_function_privilege('anon','public.enqueue_web_push(text,uuid,text,text,text,text,text)','EXECUTE') then
    raise exception 'Web Push enqueue must remain unavailable to client roles';
  end if;
  if not exists(select 1 from pg_trigger where tgrelid='public.notifications'::regclass and tgname='notifications_enqueue_web_push' and not tgisinternal)
    or not exists(select 1 from pg_trigger where tgrelid='public.work_task_notifications'::regclass and tgname='work_task_notifications_enqueue_web_push' and not tgisinternal) then
    raise exception 'Web Push notification enqueue triggers are missing';
  end if;
  if (select prosecdef from pg_proc where oid='public.get_task_management_summary(date)'::regprocedure) then
    raise exception 'Task management summary must preserve caller RLS';
  end if;
  if has_function_privilege('anon','public.get_task_management_summary(date)','EXECUTE') then
    raise exception 'Anonymous role must not call task management summary';
  end if;
  if not has_function_privilege('authenticated','public.get_task_management_summary(date)','EXECUTE') then
    raise exception 'Authenticated role must call task management summary';
  end if;
  if exists(select 1 from storage.buckets where id='agency-reports' and public) then
    raise exception 'agency-reports bucket must remain private';
  end if;
  if exists(select 1 from pg_extension where extname='pg_cron') then
    raise exception 'Unexpected pg_cron extension; this deployment uses the persistent worker';
  end if;
end $$;

select 'schema invariants passed' as result;
