begin;

create table if not exists public.workspace_operational_permission_grants (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.agency_members(id) on delete restrict,
  capability text not null check (capability in ('operational.archive.manage')),
  granted_by uuid not null references public.agency_members(id) on delete restrict,
  granted_at timestamptz not null default now(),
  grant_reason text not null check (length(trim(grant_reason)) between 3 and 500),
  revoked_at timestamptz,
  revoked_by uuid references public.agency_members(id) on delete set null,
  revoke_reason text,
  check ((revoked_at is null and revoked_by is null) or (revoked_at is not null and revoked_by is not null)),
  check (revoke_reason is null or length(trim(revoke_reason)) between 3 and 500)
);

create unique index if not exists workspace_operational_permission_grants_active_uidx
  on public.workspace_operational_permission_grants(member_id, capability)
  where revoked_at is null;

alter table public.workspace_operational_permission_grants enable row level security;
revoke all on public.workspace_operational_permission_grants from public, anon, authenticated;

create or replace function public.has_workspace_operational_permission(p_permission text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  actor_role text;
begin
  if actor_id is null or p_permission is distinct from 'operational.archive.manage' then
    return false;
  end if;

  select m.role
    into actor_role
    from public.agency_members m
   where m.id = actor_id
     and m.is_active;

  if not found then
    return false;
  end if;
  if actor_role = 'owner' then
    return true;
  end if;
  if actor_role <> 'admin' then
    return false;
  end if;

  return exists (
    select 1
      from public.workspace_operational_permission_grants g
     where g.member_id = actor_id
       and g.capability = p_permission
       and g.revoked_at is null
  );
end;
$$;

create or replace function public.can_manage_operational_archives()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select public.has_workspace_operational_permission('operational.archive.manage'));
$$;

create or replace function public.has_workspace_finance_permission(p_permission text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  actor_role text;
  allowed boolean := false;
begin
  -- The local migration set has no definitions for finance_permission_grants.
  -- Keep its access optional and fail closed until the authoritative schema exists.
  if actor_id is null then
    return false;
  end if;

  if p_permission not in (
    'finance.read',
    'finance.account.read',
    'finance.account.manage',
    'finance.transaction.write',
    'finance.transaction.edit_draft',
    'finance.transaction.post',
    'finance.transaction.void',
    'finance.report.read',
    'finance.report.export',
    'finance.access.manage'
  ) then
    return false;
  end if;

  select m.role
    into actor_role
    from public.agency_members m
   where m.id = actor_id
     and m.is_active;

  if not found then
    return false;
  end if;

  if actor_role = 'owner' then
    return true;
  end if;

  if to_regclass('public.finance_permission_grants') is null then
    return false;
  end if;

  if p_permission = 'finance.access.manage'
     and coalesce((select public.can_manage_finance_permissions()), false) then
    return true;
  end if;

  execute
    'select exists (
       select 1
         from public.finance_permission_grants g
        where g.member_id = $1
          and g.capability = $2
          and g.revoked_at is null
     )'
    into allowed
    using actor_id, p_permission;

  if not allowed and p_permission = 'finance.account.read' then
    execute
      'select exists (
         select 1
           from public.finance_permission_grants g
          where g.member_id = $1
            and g.capability = ''finance.account.manage''
            and g.revoked_at is null
       )'
      into allowed
      using actor_id;
  end if;

  return coalesce(allowed, false);
end;
$$;

create or replace function public.has_finance_permission(p_capability text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_workspace_finance_permission(p_capability);
$$;

revoke all on function public.can_manage_operational_archives() from public, anon;
revoke all on function public.has_workspace_operational_permission(text) from public, anon;
revoke all on function public.has_workspace_finance_permission(text) from public, anon;
revoke all on function public.has_finance_permission(text) from public, anon;
grant execute on function public.can_manage_operational_archives() to authenticated;
grant execute on function public.has_workspace_operational_permission(text) to authenticated;
grant execute on function public.has_workspace_finance_permission(text) to authenticated;
grant execute on function public.has_finance_permission(text) to authenticated, service_role;

create or replace function public.guard_workspace_admin_role_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  actor_role text;
  assigning_admin boolean := new.role = 'admin'
    or (new.role = 'member' and new.can_manage_members);
begin
  if actor_id is null or not assigning_admin then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.role = 'admin' then
    return new;
  end if;

  select m.role
    into actor_role
    from public.agency_members m
   where m.id = actor_id
     and m.is_active;

  if actor_role is distinct from 'owner' then
    raise exception 'workspace_owner_required_to_assign_admin';
  end if;

  return new;
end;
$$;
revoke all on function public.guard_workspace_admin_role_assignment() from public, anon, authenticated;
drop trigger if exists agency_members_admin_role_assignment_guard on public.agency_members;
create trigger agency_members_admin_role_assignment_guard
  before insert or update on public.agency_members
  for each row execute function public.guard_workspace_admin_role_assignment();

create or replace function public.enforce_agency_member_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_role text;
  active_owners bigint;
begin
  if tg_op = 'DELETE' then
    if auth.uid() is not null then
      if not (select public.can_manage_agency_members()) then raise exception 'membership_manager_required'; end if;
      if auth.uid() = old.id then raise exception 'self_membership_removal_forbidden'; end if;
      select m.role into actor_role from public.agency_members m where m.id = (select auth.uid());
      if actor_role <> 'owner' and old.role = 'owner' then raise exception 'owner_role_required'; end if;
    end if;
    if old.role = 'owner' then
      select count(*) into active_owners
        from public.agency_members m
       where m.role = 'owner' and m.is_active and m.id <> old.id;
      if active_owners = 0 then raise exception 'last_active_owner_cannot_be_removed'; end if;
    end if;
    return old;
  end if;

  if new.can_manage_members and new.role = 'member' then new.role = 'admin'; end if;
  new.can_manage_members := new.role in ('owner', 'admin');

  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      if not (select public.can_manage_agency_members()) then raise exception 'membership_manager_required'; end if;
      select m.role into actor_role from public.agency_members m where m.id = (select auth.uid());
      if new.role = 'owner' and actor_role <> 'owner' then raise exception 'owner_role_required'; end if;
    else
      if not (select public.can_manage_agency_members()) then raise exception 'membership_manager_required'; end if;
      select m.role into actor_role from public.agency_members m where m.id = (select auth.uid());
      if auth.uid() = old.id and new.role is distinct from old.role then raise exception 'self_role_change_forbidden'; end if;
      if actor_role <> 'owner' and (old.role = 'owner' or new.role = 'owner') then raise exception 'owner_role_required'; end if;
      if old.role = 'owner' and (new.role <> 'owner' or not new.is_active) then
        select count(*) into active_owners
          from public.agency_members m
         where m.role = 'owner' and m.is_active and m.id <> old.id;
        if active_owners = 0 then raise exception 'last_active_owner_cannot_be_removed'; end if;
      end if;
      if new.id = (select access_manager_member_id from public.agency_settings where is_singleton)
        and (not new.is_active or new.role = 'owner') then raise exception 'remove_second_manager_designation_first'; end if;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_agency_member_role() from public, anon, authenticated;

create table if not exists public.workspace_operation_audit_events (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.agency_members(id) on delete restrict,
  action text not null,
  entity_type text not null,
  entity_id uuid not null,
  occurred_at timestamptz not null default now(),
  reason text not null check (length(trim(reason)) between 1 and 500),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object')
);

create index if not exists workspace_operation_audit_entity_idx
  on public.workspace_operation_audit_events(entity_type, entity_id, occurred_at desc);
create index if not exists workspace_operation_audit_actor_idx
  on public.workspace_operation_audit_events(actor_id, occurred_at desc);
alter table public.workspace_operation_audit_events enable row level security;
revoke all on public.workspace_operation_audit_events from public, anon, authenticated;
grant select on public.workspace_operation_audit_events to authenticated;
create policy workspace_operation_audit_read on public.workspace_operation_audit_events
  for select to authenticated
  using (
    (
      (select public.can_manage_operational_archives())
      and entity_type not in (
        'finance_transactions','invoice_payments','invoices','finance_accounts',
        'finance_categories','finance_permission_grants','agency_billing_profiles'
      )
    )
    or (select public.has_workspace_finance_permission('finance.read'))
  );

create or replace function public.grant_workspace_operational_permission(
  p_member_id uuid,
  p_permission text,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  grant_id uuid;
begin
  if not exists (
    select 1
      from public.agency_members m
     where m.id = actor_id
       and m.is_active
       and m.role = 'owner'
  ) then
    raise exception 'workspace_owner_required';
  end if;
  if p_permission is distinct from 'operational.archive.manage' then
    raise exception 'unsupported_operational_permission';
  end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 500 then
    raise exception 'operational_permission_reason_required';
  end if;
  if not exists (
    select 1
      from public.agency_members m
     where m.id = p_member_id
       and m.is_active
       and m.role = 'admin'
  ) then
    raise exception 'active_admin_required';
  end if;

  insert into public.workspace_operational_permission_grants(
    member_id, capability, granted_by, grant_reason
  ) values (
    p_member_id, p_permission, actor_id, trim(p_reason)
  )
  returning id into grant_id;

  return grant_id;
end;
$$;
revoke all on function public.grant_workspace_operational_permission(uuid, text, text) from public, anon;
grant execute on function public.grant_workspace_operational_permission(uuid, text, text) to authenticated;

create or replace function public.revoke_workspace_operational_permission(
  p_member_id uuid,
  p_permission text,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
begin
  if not exists (
    select 1
      from public.agency_members m
     where m.id = actor_id
       and m.is_active
       and m.role = 'owner'
  ) then
    raise exception 'workspace_owner_required';
  end if;
  if p_permission is distinct from 'operational.archive.manage' then
    raise exception 'unsupported_operational_permission';
  end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 500 then
    raise exception 'operational_permission_reason_required';
  end if;

  update public.workspace_operational_permission_grants
     set revoked_at = now(),
         revoked_by = actor_id,
         revoke_reason = trim(p_reason)
   where member_id = p_member_id
     and capability = p_permission
     and revoked_at is null;
  if not found then
    raise exception 'active_operational_permission_grant_not_found';
  end if;
end;
$$;
revoke all on function public.revoke_workspace_operational_permission(uuid, text, text) from public, anon;
grant execute on function public.revoke_workspace_operational_permission(uuid, text, text) to authenticated;

create or replace function public.guard_workspace_archive_transition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_value text;
  new_value text;
  is_archive_transition boolean := false;
begin
  new_value := to_jsonb(new) ->> tg_argv[0];
  if tg_op = 'INSERT' then
    old_value := null;
  else
    old_value := to_jsonb(old) ->> tg_argv[0];
  end if;

  if tg_op = 'INSERT' then
    if tg_argv[1] = 'timestamp' then
      is_archive_transition := new_value is not null;
    else
      is_archive_transition := new_value = tg_argv[1];
    end if;
  elsif old_value is not distinct from new_value then
    return new;
  else
    if tg_argv[1] = 'timestamp' then
      is_archive_transition := (old_value is null) <> (new_value is null);
    else
      is_archive_transition :=
        old_value = tg_argv[1] or new_value = tg_argv[1];
    end if;
  end if;

  if is_archive_transition
     and not coalesce((select public.can_manage_operational_archives()), false) then
    raise exception 'workspace_archive_permission_required';
  end if;

  return new;
end;
$$;

create or replace function public.audit_workspace_archive_transition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_value text;
  new_value text;
  event_action text;
  entity_id uuid;
begin
  new_value := to_jsonb(new) ->> tg_argv[0];
  if tg_op = 'INSERT' then
    old_value := null;
  else
    old_value := to_jsonb(old) ->> tg_argv[0];
  end if;

  if tg_op = 'INSERT' then
    if tg_argv[1] = 'timestamp' then
      if new_value is null then return new; end if;
      event_action := 'archived';
    elsif new_value = tg_argv[1] then
      event_action := 'archived';
    else
      return new;
    end if;
  elsif old_value is not distinct from new_value then
    return new;
  elsif tg_argv[1] = 'timestamp' then
    if old_value is null and new_value is not null then
      event_action := 'archived';
    elsif old_value is not null and new_value is null then
      event_action := 'restored';
    else
      return new;
    end if;
  else
    if new_value = tg_argv[1] then
      event_action := 'archived';
    elsif old_value = tg_argv[1] then
      event_action := 'restored';
    else
      return new;
    end if;
  end if;

  if tg_table_name = 'client_packages' and tg_argv[1] = 'cancelled' then
    event_action := case when new_value = 'cancelled' then 'cancelled' else 'reactivated' end;
  end if;

  entity_id := (to_jsonb(new) ->> 'id')::uuid;
  if (select auth.uid()) is null then
    raise exception 'authenticated_actor_required_for_archive';
  end if;

  insert into public.workspace_operation_audit_events(
    actor_id, action, entity_type, entity_id, reason, details
  ) values (
    (select auth.uid()),
    event_action,
    tg_table_name,
    entity_id,
    case event_action
      when 'cancelled' then 'Assignment cancelled through the authorized workspace workflow'
      when 'reactivated' then 'Assignment reactivated through the authorized workspace workflow'
      when 'archived' then 'Archived through the authorized workspace workflow'
      else 'Restored through the authorized workspace workflow'
    end,
    jsonb_build_object('field', tg_argv[0], 'previous_value', old_value, 'new_value', new_value)
  );

  return new;
end;
$$;

revoke all on function public.guard_workspace_archive_transition() from public, anon, authenticated;
revoke all on function public.audit_workspace_archive_transition() from public, anon, authenticated;

alter table public.content_storyboard_rows
  add column if not exists archived_at timestamptz,
  add column if not exists archived_by uuid references public.agency_members(id) on delete set null;

do $$
declare
  item record;
begin
  for item in
    select * from (values
      ('clients', 'status', 'archived'),
      ('clients', 'deleted_at', 'timestamp'),
      ('contents', 'deleted_at', 'timestamp'),
      ('tasks', 'archived_at', 'timestamp'),
      ('packages', 'status', 'archived'),
      ('client_packages', 'status', 'cancelled'),
      ('content_pillars', 'status', 'archived'),
      ('content_storyboard_rows', 'archived_at', 'timestamp'),
      ('agency_documents', 'archived_at', 'timestamp'),
      ('client_portfolio_projects', 'archived_at', 'timestamp'),
      ('client_portfolio_items', 'archived_at', 'timestamp')
    ) as archive_targets(table_name, archive_field, archive_marker)
  loop
    if to_regclass('public.' || item.table_name) is null then
      continue;
    end if;

    execute format('drop trigger if exists %I on public.%I', item.table_name || '_' || item.archive_field || '_archive_guard', item.table_name);
    execute format(
      'create trigger %I before insert or update on public.%I for each row execute function public.guard_workspace_archive_transition(%L, %L)',
      item.table_name || '_' || item.archive_field || '_archive_guard', item.table_name, item.archive_field, item.archive_marker
    );
    execute format('drop trigger if exists %I on public.%I', item.table_name || '_' || item.archive_field || '_archive_audit', item.table_name);
    execute format(
      'create trigger %I after insert or update on public.%I for each row execute function public.audit_workspace_archive_transition(%L, %L)',
      item.table_name || '_' || item.archive_field || '_archive_audit', item.table_name, item.archive_field, item.archive_marker
    );
  end loop;

  for item in
    select unnest(array[
      'clients','contents','content_schedules','tasks','performances','monthly_reports','social_reports',
      'social_report_items','client_briefs','packages','package_content_quotas','client_packages',
      'client_package_quotas','content_pillars','content_creative_briefs','content_storyboards',
      'content_storyboard_rows','client_portfolio_profiles','client_portfolio_projects','client_portfolio_items'
    ]) as table_name
  loop
    if to_regclass('public.' || item.table_name) is null then
      continue;
    end if;

    execute format('grant select, insert, update on public.%I to authenticated', item.table_name);
    execute format('revoke delete on public.%I from public, anon, authenticated', item.table_name);
  end loop;
end;
$$;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'agency_members','clients','contents','content_schedules','tasks','performances',
    'agency_settings','content_status_history',
    'monthly_reports','social_reports','social_report_items','client_briefs','packages',
    'package_content_quotas','client_packages','client_package_quotas','content_pillars',
    'content_creative_briefs','content_storyboards','content_storyboard_rows',
    'content_ideas','content_team_members','content_document_links','content_review_feedback',
    'client_portfolio_profiles','client_portfolio_projects','client_portfolio_items',
    'work_tasks','work_task_collaborators','work_task_checklists',
    'invoices','invoice_items','invoice_payments','invoice_revisions','invoice_activity_events',
    'agency_documents','agency_document_events','agency_billing_profiles','report_pdf_jobs',
    'monthly_report_versions','social_report_versions','content_approvals','content_approval_history',
    'client_brief_versions','content_revisions','task_activity_logs','work_task_activities',
    'work_task_notifications','invoice_number_sequences','agency_document_upload_orphans',
    'finance_accounts','finance_categories','finance_transactions',
    'finance_audit_logs','finance_reports','finance_report_versions',
    'finance_report_exports','finance_report_export_logs',
    'finance_permission_grants',
    'work_task_attachments'
  ] loop
    if to_regclass('public.' || table_name) is not null then
      execute format('revoke delete on table public.%I from public, anon, authenticated', table_name);
    end if;
  end loop;

  drop policy if exists agency_members_manager_delete on public.agency_members;
  drop policy if exists agency_members_active_members_delete on public.agency_members;
  drop policy if exists "Membership managers can remove members" on public.agency_members;
  drop policy if exists "Membership managers can delete agency settings" on public.agency_settings;
end;
$$;

drop policy if exists content_team_members_delete on public.content_team_members;
drop policy if exists "Active members can delete work tasks" on public.work_tasks;
drop policy if exists "Active members can delete collaborators" on public.work_task_collaborators;
drop policy if exists "Active members can delete checklists" on public.work_task_checklists;
drop policy if exists "Active members can delete attachments" on public.work_task_attachments;
drop policy if exists "Active members can delete notifications" on public.work_task_notifications;

drop policy if exists invoices_delete_own_draft on public.invoices;
drop policy if exists invoices_insert_own_draft on public.invoices;
drop policy if exists invoices_active_members_all on public.invoices;
revoke insert, update, delete on public.invoices from public, anon, authenticated;
grant select on public.invoices to authenticated;
drop policy if exists invoice_items_insert_draft on public.invoice_items;
drop policy if exists invoice_items_update_draft on public.invoice_items;
drop policy if exists invoice_items_delete_draft on public.invoice_items;
drop policy if exists invoice_items_active_members_all on public.invoice_items;
revoke insert, update, delete on public.invoice_items from public, anon, authenticated;
grant select on public.invoice_items to authenticated;

drop policy if exists invoice_number_sequences_active_members_all on public.invoice_number_sequences;
drop policy if exists invoice_sequences_read on public.invoice_number_sequences;
revoke all on public.invoice_number_sequences from public, anon, authenticated;

drop policy if exists invoices_read_active_members on public.invoices;
create policy invoices_finance_read on public.invoices
  for select to authenticated
  using ((select public.has_workspace_finance_permission('finance.read')));

drop policy if exists invoice_items_read_active_members on public.invoice_items;
create policy invoice_items_finance_read on public.invoice_items
  for select to authenticated
  using ((select public.has_workspace_finance_permission('finance.read')));

drop policy if exists invoice_payments_read_active_members on public.invoice_payments;
drop policy if exists invoice_payments_active_members_all on public.invoice_payments;
create policy invoice_payments_finance_read on public.invoice_payments
  for select to authenticated
  using ((select public.has_workspace_finance_permission('finance.read')));
drop policy if exists invoice_payments_insert_issued_invoice on public.invoice_payments;
revoke insert, update, delete on public.invoice_payments from public, anon, authenticated;
grant select on public.invoice_payments to authenticated;

drop policy if exists invoice_revisions_read_active_members on public.invoice_revisions;
drop policy if exists invoice_revisions_active_members_all on public.invoice_revisions;
create policy invoice_revisions_finance_read on public.invoice_revisions
  for select to authenticated
  using ((select public.has_workspace_finance_permission('finance.read')));

drop policy if exists invoice_activity_events_active_read on public.invoice_activity_events;
drop policy if exists invoice_activity_events_active_members_all on public.invoice_activity_events;
create policy invoice_activity_events_finance_read on public.invoice_activity_events
  for select to authenticated
  using ((select public.has_workspace_finance_permission('finance.read')));

drop policy if exists agency_documents_read_active_members on public.agency_documents;
drop policy if exists agency_documents_active_members_all on public.agency_documents;
create policy agency_documents_read_scoped on public.agency_documents
  for select to authenticated
  using (
    (select public.is_active_agency_member())
    and (invoice_id is null or (select public.has_workspace_finance_permission('finance.read')))
  );

drop policy if exists agency_document_events_active_read on public.agency_document_events;
drop policy if exists agency_document_events_active_members_all on public.agency_document_events;
create policy agency_document_events_read_scoped on public.agency_document_events
  for select to authenticated
  using (
    (select public.is_active_agency_member())
    and exists (
      select 1
        from public.agency_documents d
       where d.id = agency_document_events.document_id
         and (d.invoice_id is null or (select public.has_workspace_finance_permission('finance.read')))
    )
  );

drop policy if exists agency_billing_profiles_active_read on public.agency_billing_profiles;
drop policy if exists agency_billing_profiles_active_members_all on public.agency_billing_profiles;
create policy agency_billing_profiles_finance_read on public.agency_billing_profiles
  for select to authenticated
  using (
    (select public.has_workspace_finance_permission('finance.read'))
    or (select public.has_workspace_finance_permission('finance.access.manage'))
  );

drop policy if exists report_pdf_jobs_active_members_read on public.report_pdf_jobs;
drop policy if exists report_pdf_jobs_active_members_all on public.report_pdf_jobs;
create policy report_pdf_jobs_read_scoped on public.report_pdf_jobs
  for select to authenticated
  using (
    (select public.is_active_agency_member())
    and (invoice_id is null or (select public.has_workspace_finance_permission('finance.read')))
  );
drop policy if exists report_pdf_jobs_active_members_insert on public.report_pdf_jobs;
create policy report_pdf_jobs_insert_scoped on public.report_pdf_jobs
  for insert to authenticated
  with check (
    (select public.is_active_agency_member())
    and created_by = (select auth.uid())
    and (invoice_id is null or (select public.has_workspace_finance_permission('finance.report.export')))
  );

create or replace function public.requeue_report_pdf_job(p_job_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  job_row public.report_pdf_jobs%rowtype;
begin
  if not coalesce((select public.is_active_agency_member()), false) then
    raise exception 'active_agency_member_required';
  end if;

  select * into job_row
    from public.report_pdf_jobs
   where id = p_job_id
   for update;
  if not found or job_row.status <> 'failed' then
    raise exception 'failed_report_pdf_job_not_found';
  end if;
  if job_row.invoice_id is not null
     and not coalesce((select public.has_workspace_finance_permission('finance.report.export')), false) then
    raise exception 'finance_report_export_permission_required';
  end if;

  update public.report_pdf_jobs
     set status = 'queued',
         attempt_count = 0,
         next_attempt_at = now(),
         locked_until = null,
         file_path = null,
         last_error = null,
         updated_at = now()
   where id = p_job_id;
end;
$$;
revoke all on function public.requeue_report_pdf_job(uuid) from public, anon;
grant execute on function public.requeue_report_pdf_job(uuid) to authenticated;

drop policy if exists "Active members can read agency report PDFs" on storage.objects;
create policy agency_report_pdfs_read_scoped on storage.objects
  for select to authenticated
  using (
    bucket_id = 'agency-reports'
    and (select public.is_active_agency_member())
    and exists (
      select 1
        from public.report_pdf_jobs j
       where j.file_path = name
         and (j.invoice_id is null or (select public.has_workspace_finance_permission('finance.read')))
    )
  );

create or replace function public.guard_invoice_finance_permission()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  required_permission text;
begin
  if (select auth.uid()) is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    required_permission := 'finance.transaction.write';
  elsif new.status is distinct from old.status then
    required_permission := case
      when new.status = 'issued' then 'finance.transaction.post'
      when new.status = 'cancelled' and old.status = 'draft' then 'finance.transaction.write'
      when new.status = 'cancelled' then 'finance.transaction.void'
      when new.status in ('paid', 'partially_paid', 'overdue') then 'finance.transaction.write'
      else 'finance.transaction.write'
    end;
  else
    required_permission := 'finance.transaction.write';
  end if;

  if not coalesce((select public.has_workspace_finance_permission(required_permission)), false) then
    raise exception 'finance_permission_required';
  end if;

  return new;
end;
$$;

create or replace function public.guard_invoice_payment_permission()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
     and not coalesce((select public.has_workspace_finance_permission('finance.transaction.write')), false) then
    raise exception 'finance_permission_required';
  end if;
  return new;
end;
$$;

create or replace function public.audit_workspace_sensitive_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_data jsonb;
  row_id uuid;
  event_action text;
  event_reason text;
begin
  row_data := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  row_id := (row_data ->> 'id')::uuid;
  event_action := case
    when tg_op = 'INSERT' then 'created'
    when tg_op = 'DELETE' then 'deleted'
    else 'updated'
  end;
  if tg_table_name = 'invoice_payments' then
    event_action := 'payment_recorded';
  elsif tg_table_name = 'finance_transactions' and row_data ->> 'status' = 'voided' then
    event_action := 'voided';
  elsif tg_table_name = 'finance_permission_grants' then
    event_action := case when tg_op = 'INSERT' then 'granted' else 'revoked' end;
  elsif tg_table_name = 'workspace_operational_permission_grants' then
    event_action := case when tg_op = 'INSERT' then 'capability_granted' else 'capability_revoked' end;
  end if;
  event_reason := coalesce(
    nullif(trim(row_data ->> 'reason'), ''),
    nullif(trim(row_data ->> 'void_reason'), ''),
    nullif(trim(row_data ->> 'notes'), ''),
    nullif(trim(row_data ->> 'description'), ''),
    case when tg_table_name = 'workspace_operational_permission_grants'
      then coalesce(row_data ->> 'revoke_reason', row_data ->> 'grant_reason')
    end,
    case when tg_table_name = 'finance_permission_grants'
      then 'Finance capability ' || coalesce(row_data ->> 'capability', 'unknown') || ' ' || event_action
      when tg_table_name in ('finance_accounts', 'finance_categories')
      then 'Finance configuration updated: ' || coalesce(row_data ->> 'name', 'unnamed')
      when tg_table_name = 'agency_billing_profiles'
      then 'Agency billing profile updated'
    end,
    case when tg_table_name = 'invoice_payments' then 'Invoice payment recorded'
         when tg_table_name = 'finance_transactions' and row_data ->> 'status' = 'voided' then 'Finance transaction voided'
         else 'State change recorded through an authorized finance workflow'
    end
  );

  if (select auth.uid()) is null then
    raise exception 'authenticated_actor_required_for_audit';
  end if;

  insert into public.workspace_operation_audit_events(
    actor_id, action, entity_type, entity_id, reason, details
  ) values (
    (select auth.uid()),
    event_action,
    tg_table_name,
    row_id,
    left(event_reason, 500),
    case when tg_table_name = 'finance_permission_grants'
      then jsonb_build_object(
        'operation', tg_op,
        'member_id', row_data ->> 'member_id',
        'capability', row_data ->> 'capability',
        'revoked_at', row_data ->> 'revoked_at'
      )
      when tg_table_name = 'workspace_operational_permission_grants'
      then jsonb_build_object(
        'operation', tg_op,
        'member_id', row_data ->> 'member_id',
        'capability', row_data ->> 'capability',
        'granted_at', row_data ->> 'granted_at',
        'revoked_at', row_data ->> 'revoked_at'
      )
      else jsonb_build_object(
        'operation', tg_op,
        'status', row_data ->> 'status',
        'transaction_date', row_data ->> 'transaction_date'
      )
    end
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.guard_invoice_finance_permission() from public, anon, authenticated;
revoke all on function public.guard_invoice_payment_permission() from public, anon, authenticated;
revoke all on function public.audit_workspace_sensitive_change() from public, anon, authenticated;

drop trigger if exists invoices_finance_permission_guard on public.invoices;
create trigger invoices_finance_permission_guard
  before insert or update on public.invoices
  for each row execute function public.guard_invoice_finance_permission();
drop trigger if exists invoice_payments_finance_permission_guard on public.invoice_payments;
create trigger invoice_payments_finance_permission_guard
  before insert on public.invoice_payments
  for each row execute function public.guard_invoice_payment_permission();
drop trigger if exists invoice_payments_operation_audit on public.invoice_payments;
create trigger invoice_payments_operation_audit
  after insert on public.invoice_payments
  for each row execute function public.audit_workspace_sensitive_change();
create or replace function public.record_invoice_payment(
  p_invoice_id uuid, p_paid_at date, p_amount numeric, p_method text, p_notes text, p_proof_document_id uuid
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  i public.invoices%rowtype;
  payment_id uuid;
  remaining numeric;
begin
  if not coalesce((select public.is_active_agency_member()), false) then
    raise exception 'active_agency_member_required';
  end if;
  if not coalesce((select public.has_workspace_finance_permission('finance.transaction.write')), false) then
    raise exception 'finance_permission_required';
  end if;

  select * into i from public.invoices where id = p_invoice_id for update;
  if not found or i.status not in ('issued','partially_paid','overdue') then raise exception 'invoice_not_payable'; end if;
  remaining := greatest(0, coalesce((i.totals_snapshot->>'total')::numeric,0) - coalesce((i.payment_snapshot->>'amount_paid')::numeric,0));
  if p_amount is null or p_amount <= 0 or p_amount > remaining or length(trim(coalesce(p_method,''))) not between 1 and 80 then
    raise exception 'invalid_payment_amount_or_method';
  end if;
  if p_proof_document_id is not null and not exists(
    select 1 from public.agency_documents where id = p_proof_document_id and invoice_id = p_invoice_id and archived_at is null
  ) then raise exception 'payment_proof_mismatch'; end if;

  insert into public.invoice_payments(invoice_id,paid_at,amount,method,notes,proof_document_id,recorded_by)
  values(p_invoice_id,p_paid_at,p_amount,trim(p_method),coalesce(p_notes,''),p_proof_document_id,(select auth.uid()))
  returning id into payment_id;
  return payment_id;
end;
$$;
revoke all on function public.record_invoice_payment(uuid,date,numeric,text,text,uuid) from public, anon;
grant execute on function public.record_invoice_payment(uuid,date,numeric,text,text,uuid) to authenticated;

create or replace function public.cancel_invoice_draft(p_invoice_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  invoice_row public.invoices%rowtype;
begin
  if not coalesce((select public.is_active_agency_member()), false) then
    raise exception 'active_agency_member_required';
  end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 500 then
    raise exception 'invoice_cancellation_reason_required';
  end if;
  if not coalesce((select public.has_workspace_finance_permission('finance.transaction.write')), false) then
    raise exception 'finance_permission_required';
  end if;

  select * into invoice_row from public.invoices where id = p_invoice_id for update;
  if not found or invoice_row.status <> 'draft' then raise exception 'editable_draft_invoice_not_found'; end if;
  if invoice_row.created_by <> (select auth.uid())
     and not coalesce((select public.has_workspace_finance_permission('finance.transaction.void')), false) then
    raise exception 'invoice_draft_owner_or_void_permission_required';
  end if;

  update public.invoices set status = 'cancelled', updated_at = now() where id = p_invoice_id;
  insert into public.invoice_activity_events(invoice_id,event_type,actor_id,details)
  values(p_invoice_id,'cancelled',(select auth.uid()),jsonb_build_object('reason',trim(p_reason),'draft_cancelled',true));
end;
$$;
revoke all on function public.cancel_invoice_draft(uuid,text) from public, anon;
grant execute on function public.cancel_invoice_draft(uuid,text) to authenticated;

create or replace function public.allocate_invoice_number()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  sequence_row public.invoice_number_sequences%rowtype;
begin
  if not coalesce((select public.is_active_agency_member()), false) then raise exception 'active_agency_member_required'; end if;
  if not coalesce((select public.has_workspace_finance_permission('finance.transaction.write')), false) then
    raise exception 'finance_permission_required';
  end if;
  update public.invoice_number_sequences
     set next_value = next_value + 1, updated_at = now()
   where sequence_key = 'default'
   returning * into sequence_row;
  if not found then raise exception 'invoice_sequence_unavailable'; end if;
  return sequence_row.prefix || lpad((sequence_row.next_value - 1)::text, 3, '0');
end;
$$;
revoke all on function public.allocate_invoice_number() from public, anon;
grant execute on function public.allocate_invoice_number() to authenticated;

create or replace function public.get_dashboard_finance_summary()
returns table(issued_invoice_count bigint, unpaid_invoice_count bigint, payments_received numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not coalesce((select public.is_active_agency_member()), false) then raise exception 'active_agency_member_required'; end if;
  if not coalesce((select public.has_workspace_finance_permission('finance.read')), false) then
    raise exception 'finance_permission_required';
  end if;
  return query
    select
      count(i.id) filter(where i.status not in ('draft','cancelled')),
      count(i.id) filter(where i.status in ('issued','partially_paid','overdue')),
      coalesce((select sum(p.amount) from public.invoice_payments p),0)
    from public.invoices i;
end;
$$;
revoke all on function public.get_dashboard_finance_summary() from public, anon;
grant execute on function public.get_dashboard_finance_summary() to authenticated;

do $$
declare
  function_signature text;
  function_oid regprocedure;
begin
  foreach function_signature in array array[
    'public.get_finance_overview(date,date,text)',
    'public.get_finance_cash_flow(date,date,uuid,uuid,uuid,text,text)',
    'public.get_finance_report(date,date,uuid,uuid,uuid)'
  ] loop
    function_oid := to_regprocedure(function_signature);
    if function_oid is not null then
      execute format('alter function %s security invoker', function_oid);
    end if;
  end loop;
end;
$$;

do $$
begin
  if to_regclass('public.finance_accounts') is not null then
    execute 'drop policy if exists finance_accounts_read on public.finance_accounts';
    execute 'create policy finance_accounts_read on public.finance_accounts for select to authenticated using (
      (select public.has_workspace_finance_permission(''finance.account.read''))
      or (select public.has_workspace_finance_permission(''finance.account.manage''))
      or (select public.has_workspace_finance_permission(''finance.read''))
      or (select public.has_workspace_finance_permission(''finance.transaction.write''))
      or (select public.has_workspace_finance_permission(''finance.report.read''))
    )';
    execute 'drop policy if exists finance_accounts_create on public.finance_accounts';
    execute 'create policy finance_accounts_create on public.finance_accounts for insert to authenticated with check (
      (select public.has_workspace_finance_permission(''finance.account.manage'')) and created_by = (select auth.uid())
    )';
    execute 'drop policy if exists finance_accounts_update on public.finance_accounts';
    execute 'create policy finance_accounts_update on public.finance_accounts for update to authenticated
      using ((select public.has_workspace_finance_permission(''finance.account.manage'')))
      with check ((select public.has_workspace_finance_permission(''finance.account.manage'')))';
  end if;

  if to_regclass('public.finance_categories') is not null then
    execute 'drop policy if exists finance_categories_read on public.finance_categories';
    execute 'create policy finance_categories_read on public.finance_categories for select to authenticated using (
      (select public.has_workspace_finance_permission(''finance.account.read''))
      or (select public.has_workspace_finance_permission(''finance.account.manage''))
      or (select public.has_workspace_finance_permission(''finance.read''))
      or (select public.has_workspace_finance_permission(''finance.transaction.write''))
      or (select public.has_workspace_finance_permission(''finance.report.read''))
    )';
    execute 'drop policy if exists finance_categories_create on public.finance_categories';
    execute 'create policy finance_categories_create on public.finance_categories for insert to authenticated with check (
      (select public.has_workspace_finance_permission(''finance.account.manage'')) and created_by = (select auth.uid())
    )';
    execute 'drop policy if exists finance_categories_update on public.finance_categories';
    execute 'create policy finance_categories_update on public.finance_categories for update to authenticated
      using ((select public.has_workspace_finance_permission(''finance.account.manage'')))
      with check ((select public.has_workspace_finance_permission(''finance.account.manage'')))';
  end if;

  if to_regclass('public.finance_transactions') is not null then
    execute 'drop policy if exists finance_transactions_read on public.finance_transactions';
    execute 'create policy finance_transactions_read on public.finance_transactions for select to authenticated using (
      (select public.has_workspace_finance_permission(''finance.read''))
      or (select public.has_workspace_finance_permission(''finance.report.read''))
      or (status = ''draft'' and created_by = (select auth.uid())
          and (select public.has_workspace_finance_permission(''finance.transaction.write'')))
      or (status = ''draft'' and (select public.has_workspace_finance_permission(''finance.transaction.edit_draft'')))
      or (status = ''draft'' and (select public.has_workspace_finance_permission(''finance.transaction.post'')))
    )';
    execute 'drop policy if exists finance_transactions_create on public.finance_transactions';
    execute 'create policy finance_transactions_create on public.finance_transactions for insert to authenticated with check (
      (select public.has_workspace_finance_permission(''finance.transaction.write''))
      and created_by = (select auth.uid()) and status = ''draft''
    )';
    execute 'drop policy if exists finance_transactions_edit_draft on public.finance_transactions';
    execute 'create policy finance_transactions_edit_draft on public.finance_transactions for update to authenticated
      using ((select public.has_workspace_finance_permission(''finance.transaction.edit_draft'')) and status = ''draft'')
      with check ((select public.has_workspace_finance_permission(''finance.transaction.edit_draft'')) and status = ''draft'')';
    execute 'drop policy if exists finance_transactions_post on public.finance_transactions';
    execute 'create policy finance_transactions_post on public.finance_transactions for update to authenticated
      using ((select public.has_workspace_finance_permission(''finance.transaction.post'')) and status = ''draft'')
      with check ((select public.has_workspace_finance_permission(''finance.transaction.post'')) and status = ''posted'' and posted_by = (select auth.uid()))';
    execute 'drop policy if exists finance_transactions_void on public.finance_transactions';
    execute 'create policy finance_transactions_void on public.finance_transactions for update to authenticated
      using ((select public.has_workspace_finance_permission(''finance.transaction.void'')) and status = ''posted'')
      with check ((select public.has_workspace_finance_permission(''finance.transaction.void'')) and status = ''voided'' and voided_by = (select auth.uid()))';
  end if;

  if to_regclass('public.finance_audit_logs') is not null then
    execute 'drop policy if exists finance_audit_logs_read on public.finance_audit_logs';
    execute 'create policy finance_audit_logs_read on public.finance_audit_logs for select to authenticated
      using ((select public.has_workspace_finance_permission(''finance.read'')))';
  end if;
end;
$$;

-- These validated workflows need owner privileges to replace child association rows after direct DELETE is revoked.
alter function public.save_content_production(uuid, text, uuid, date, smallint, smallint, text, uuid[])
  security definer;
alter function public.replace_work_task_collaborators(uuid, uuid[])
  security definer;
alter function public.set_work_task_assignee(uuid, uuid)
  security definer;
alter function public.save_scheduled_work_task(
  uuid, uuid, uuid, text, text, uuid, uuid[], timestamptz, timestamptz, date, text, text, text, text
)
  security definer;

create or replace function public.replace_social_report_items(
  p_report_id uuid,
  p_performance_ids uuid[],
  p_platform text,
  p_period_start date,
  p_period_end date
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  report_client uuid;
  selected_count integer;
  selected_schedule_count integer;
  requested_ids uuid[] := coalesce(p_performance_ids, '{}'::uuid[]);
begin
  if not coalesce((select public.is_active_agency_member()), false) then
    raise exception 'active_agency_member_required';
  end if;

  if p_platform is null or length(trim(p_platform)) = 0
    or p_period_start is null or p_period_end is null or p_period_start > p_period_end
    or cardinality(requested_ids) > 5000
    or (select count(*) from unnest(requested_ids) item(id)) <> (select count(distinct id) from unnest(requested_ids) item(id))
    or exists (select 1 from unnest(requested_ids) item(id) where id is null) then
    raise exception 'invalid_social_report_source_selection';
  end if;

  select client_id into report_client
    from public.social_reports
   where id = p_report_id
     and latest_version = 0
   for update;
  if report_client is null then
    raise exception 'social_report_draft_not_found';
  end if;

  select count(*), count(distinct p.content_schedule_id)
    into selected_count, selected_schedule_count
    from unnest(requested_ids) requested(id)
    join public.performances p on p.id = requested.id and p.client_id = report_client
    join public.content_schedules cs on cs.id = p.content_schedule_id and cs.client_id = p.client_id
   where cs.publication_status = 'published'
     and cs.published_at is not null
     and (p_platform = 'All platforms' or cs.platform = p_platform)
     and cs.published_at >= (p_period_start::timestamp at time zone 'Asia/Jakarta')
     and cs.published_at < ((p_period_end + 1)::timestamp at time zone 'Asia/Jakarta');

  if selected_count <> cardinality(requested_ids) or selected_schedule_count <> selected_count then
    raise exception 'social_report_source_records_out_of_scope';
  end if;

  if cardinality(requested_ids) = 0 and exists (
    select 1
      from public.performances p
      join public.content_schedules cs on cs.id = p.content_schedule_id and cs.client_id = p.client_id
     where p.client_id = report_client
       and cs.publication_status = 'published'
       and cs.published_at is not null
       and (p_platform = 'All platforms' or cs.platform = p_platform)
       and cs.published_at >= (p_period_start::timestamp at time zone 'Asia/Jakarta')
       and cs.published_at < ((p_period_end + 1)::timestamp at time zone 'Asia/Jakarta')
  ) then
    raise exception 'social_report_performance_selection_required';
  end if;

  delete from public.social_report_items
   where social_report_id = p_report_id
     and client_id = report_client;

  insert into public.social_report_items(social_report_id, client_id, performance_id, content_schedule_id)
  select p_report_id, report_client, p.id, p.content_schedule_id
    from unnest(requested_ids) requested(id)
    join public.performances p on p.id = requested.id and p.client_id = report_client
    join public.content_schedules cs on cs.id = p.content_schedule_id and cs.client_id = p.client_id
   where cs.publication_status = 'published'
     and cs.published_at is not null
     and (p_platform = 'All platforms' or cs.platform = p_platform)
     and cs.published_at >= (p_period_start::timestamp at time zone 'Asia/Jakarta')
     and cs.published_at < ((p_period_end + 1)::timestamp at time zone 'Asia/Jakarta');
end;
$$;
revoke all on function public.replace_social_report_items(uuid, uuid[], text, date, date) from public, anon;
grant execute on function public.replace_social_report_items(uuid, uuid[], text, date, date) to authenticated;

do $$
declare
  table_name text;
begin
  -- Optional Finance objects remain guarded; this migration does not create their schema.
  foreach table_name in array array[
    'finance_transactions','finance_accounts','finance_categories',
    'workspace_operational_permission_grants',
    'finance_permission_grants','agency_billing_profiles'
  ] loop
    if to_regclass('public.' || table_name) is not null then
      execute format('drop trigger if exists %I on public.%I', table_name || '_operation_audit', table_name);
      execute format(
        'create trigger %I after insert or update on public.%I for each row execute function public.audit_workspace_sensitive_change()',
        table_name || '_operation_audit', table_name
      );
    end if;
  end loop;
end;
$$;

revoke all on function public.audit_workspace_sensitive_change() from public, anon, authenticated;

commit;
