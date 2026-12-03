begin;

do $$
begin
  if to_regclass('public.leader_access') is null then
    raise exception 'leader_access_table_missing'
      using hint = 'Apply and verify 20261111090000_leader_hub.sql before 20261111130000_leader_access_rls_fix.sql.';
  end if;
end;
$$;

create or replace function public.is_leader_hub_super_admin()
returns boolean
language sql
stable
security definer
set search_path=''
as $$
  select exists (
    select 1
    from public.leader_access a
    where a.member_id=(select auth.uid())
      and a.access_role='super_admin'
  );
$$;

revoke all on function public.is_leader_hub_super_admin() from public, anon;
grant execute on function public.is_leader_hub_super_admin() to authenticated;

drop policy if exists leader_access_read on public.leader_access;
create policy leader_access_read on public.leader_access
  for select to authenticated
  using (member_id=(select auth.uid()) or (select public.is_leader_hub_super_admin()));

commit;
