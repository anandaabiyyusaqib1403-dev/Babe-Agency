do $$
declare
  owner_id constant uuid := '10000000-0000-0000-0000-000000000001';
  second_owner_id constant uuid := '10000000-0000-0000-0000-000000000002';
  manager_admin_id constant uuid := '20000000-0000-0000-0000-000000000001';
  granted_admin_id constant uuid := '20000000-0000-0000-0000-000000000002';
  inactive_admin_id constant uuid := '20000000-0000-0000-0000-000000000003';
  member_id constant uuid := '30000000-0000-0000-0000-000000000001';
  nonmember_id constant uuid := '40000000-0000-0000-0000-000000000001';
begin
  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  if not public.can_manage_operational_archives() then
    raise exception 'owner_archive_permission_missing';
  end if;

  insert into public.agency_members(id, role, is_active, can_manage_members)
  values (second_owner_id, 'owner', true, true);
  if (select count(*) from public.agency_members where role = 'owner' and is_active) <> 2 then
    raise exception 'multiple_active_owners_not_supported';
  end if;

  update public.agency_members
     set role = 'member', can_manage_members = false
   where id = second_owner_id;

  perform set_config('request.jwt.claim.sub', '', true);
  begin
    delete from public.agency_members where id = owner_id;
    raise exception 'last_active_owner_removal_unexpectedly_succeeded';
  exception
    when others then
      if sqlerrm = 'last_active_owner_removal_unexpectedly_succeeded' then raise; end if;
      if sqlerrm <> 'last_active_owner_cannot_be_removed' then raise; end if;
  end;

  perform set_config('request.jwt.claim.sub', manager_admin_id::text, true);
  if not public.can_manage_agency_members() then
    raise exception 'manager_fixture_is_not_membership_manager';
  end if;
  if public.can_manage_operational_archives() then
    raise exception 'membership_management_improperly_grants_archive';
  end if;

  begin
    insert into public.agency_members(id, role, is_active, can_manage_members)
    values ('20000000-0000-0000-0000-000000000004', 'admin', true, true);
    raise exception 'non_owner_admin_assignment_unexpectedly_succeeded';
  exception
    when others then
      if sqlerrm = 'non_owner_admin_assignment_unexpectedly_succeeded' then raise; end if;
      if sqlerrm <> 'workspace_owner_required_to_assign_admin' then raise; end if;
  end;

  begin
    insert into public.agency_members(id, role, is_active, can_manage_members)
    values ('20000000-0000-0000-0000-000000000005', 'member', true, true);
    raise exception 'legacy_admin_assignment_unexpectedly_succeeded';
  exception
    when others then
      if sqlerrm = 'legacy_admin_assignment_unexpectedly_succeeded' then raise; end if;
      if sqlerrm <> 'workspace_owner_required_to_assign_admin' then raise; end if;
  end;

  perform set_config('request.jwt.claim.sub', granted_admin_id::text, true);
  if not public.can_manage_operational_archives() then
    raise exception 'explicit_admin_archive_grant_not_honored';
  end if;

  perform set_config('request.jwt.claim.sub', member_id::text, true);
  if public.can_manage_operational_archives() then
    raise exception 'member_archive_grant_must_not_override_member_role';
  end if;

  perform set_config('request.jwt.claim.sub', inactive_admin_id::text, true);
  if public.can_manage_operational_archives() then
    raise exception 'inactive_admin_archive_grant_must_be_denied';
  end if;

  perform set_config('request.jwt.claim.sub', nonmember_id::text, true);
  if public.can_manage_operational_archives() then
    raise exception 'nonmember_archive_permission_must_be_denied';
  end if;

  perform set_config('request.jwt.claim.sub', '', true);
  if public.can_manage_operational_archives() then
    raise exception 'unauthenticated_archive_permission_must_be_denied';
  end if;

  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  perform public.grant_workspace_operational_permission(
    manager_admin_id, 'operational.archive.manage', 'Approved archive delegation'
  );
  perform set_config('request.jwt.claim.sub', manager_admin_id::text, true);
  if not public.can_manage_operational_archives() then
    raise exception 'owner_granted_admin_archive_permission_missing';
  end if;

  begin
    perform public.grant_workspace_operational_permission(
      granted_admin_id, 'operational.archive.manage', 'Unauthorized delegation attempt'
    );
    raise exception 'admin_grant_unexpectedly_succeeded';
  exception
    when others then
      if sqlerrm = 'admin_grant_unexpectedly_succeeded' then raise; end if;
      if sqlerrm <> 'workspace_owner_required' then raise; end if;
  end;

  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  perform public.revoke_workspace_operational_permission(
    manager_admin_id, 'operational.archive.manage', 'Delegation ended'
  );
  perform set_config('request.jwt.claim.sub', manager_admin_id::text, true);
  if public.can_manage_operational_archives() then
    raise exception 'revoked_admin_archive_permission_still_active';
  end if;
  if not exists (
    select 1
      from public.workspace_operation_audit_events e
      join public.workspace_operational_permission_grants g on g.id = e.entity_id
     where e.actor_id = owner_id
       and e.action = 'capability_granted'
       and e.entity_type = 'workspace_operational_permission_grants'
       and e.occurred_at is not null
       and e.reason = 'Approved archive delegation'
       and e.details ->> 'member_id' = manager_admin_id::text
  ) then
    raise exception 'operational_permission_grant_audit_incomplete';
  end if;
  if not exists (
    select 1
      from public.workspace_operation_audit_events e
      join public.workspace_operational_permission_grants g on g.id = e.entity_id
     where e.actor_id = owner_id
       and e.action = 'capability_revoked'
       and e.entity_type = 'workspace_operational_permission_grants'
       and e.occurred_at is not null
       and e.reason = 'Delegation ended'
       and e.details ->> 'member_id' = manager_admin_id::text
       and g.revoked_at is not null
  ) then
    raise exception 'operational_permission_revoke_audit_incomplete';
  end if;

  perform set_config('request.jwt.claim.sub', member_id::text, true);
  insert into public.social_reports(id, client_id, latest_version) values
    ('80000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 0),
    ('80000000-0000-0000-0000-000000000002', '60000000-0000-0000-0000-000000000001', 1);
  insert into public.content_schedules(id, client_id, publication_status, published_at, platform)
  values ('50000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001',
    'published', '2026-01-15T00:00:00Z', 'Instagram');
  insert into public.performances(id, client_id, content_schedule_id) values
    ('70000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001',
      '50000000-0000-0000-0000-000000000001'),
    ('70000000-0000-0000-0000-000000000002', '60000000-0000-0000-0000-000000000001',
      '50000000-0000-0000-0000-000000000001');
  insert into public.social_report_items(social_report_id, client_id, performance_id, content_schedule_id)
  values
    ('80000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001',
      '70000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001'),
    ('80000000-0000-0000-0000-000000000002', '60000000-0000-0000-0000-000000000001',
      '70000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001');

  perform public.replace_social_report_items(
    '80000000-0000-0000-0000-000000000001',
    array['70000000-0000-0000-0000-000000000002'::uuid],
    'Instagram',
    date '2026-01-01',
    date '2026-01-31'
  );
  if (select count(*) from public.social_report_items
      where social_report_id = '80000000-0000-0000-0000-000000000001'
        and performance_id = '70000000-0000-0000-0000-000000000002') <> 1 then
    raise exception 'draft_social_report_source_replacement_failed';
  end if;

  begin
    perform public.replace_social_report_items(
      '80000000-0000-0000-0000-000000000002',
      array['70000000-0000-0000-0000-000000000001'::uuid],
      'Instagram',
      date '2026-01-01',
      date '2026-01-31'
    );
    raise exception 'finalized_social_report_unexpectedly_mutated';
  exception
    when others then
      if sqlerrm = 'finalized_social_report_unexpectedly_mutated' then raise; end if;
      if sqlerrm <> 'social_report_draft_not_found' then raise; end if;
  end;
  if (select count(*) from public.social_report_items
      where social_report_id = '80000000-0000-0000-0000-000000000002') <> 1 then
    raise exception 'finalized_social_report_sources_changed';
  end if;
end;
$$;

select 'phase 1 permission hardening assertions passed' as result;
