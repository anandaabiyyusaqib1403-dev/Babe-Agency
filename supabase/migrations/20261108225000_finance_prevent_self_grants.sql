drop policy if exists finance_permission_grants_create on public.finance_permission_grants;

create policy finance_permission_grants_create on public.finance_permission_grants
  for insert to authenticated
  with check (
    (select public.can_manage_finance_permissions())
    and granted_by = (select auth.uid())
    and member_id <> (select auth.uid())
    and exists (
      select 1
      from public.agency_members m
      where m.id = member_id
        and m.is_active
    )
  );
