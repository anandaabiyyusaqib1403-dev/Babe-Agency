-- Additive access-manager delegation: the active workspace owner plus one
-- explicitly designated active member can manage membership and permissions.
begin;

alter table public.agency_settings
  add column if not exists access_manager_member_id uuid references public.agency_members(id) on delete set null;

create table if not exists public.workspace_access_audit (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.agency_members(id) on delete restrict,
  subject_id uuid references public.agency_members(id) on delete set null,
  action text not null check (action in (
    'second_manager_designated', 'second_manager_removed', 'member_role_changed',
    'member_deactivated', 'member_reactivated'
  )),
  created_at timestamptz not null default now()
);
alter table public.workspace_access_audit enable row level security;
revoke all on public.workspace_access_audit from public, anon, authenticated;
grant select on public.workspace_access_audit to authenticated;
drop policy if exists workspace_access_audit_manager_read on public.workspace_access_audit;
create policy workspace_access_audit_manager_read on public.workspace_access_audit
  for select to authenticated using ((select public.can_manage_agency_members()));

create or replace function public.can_manage_agency_members()
returns boolean language sql stable security definer set search_path=''
as $$
  select exists (
    select 1 from public.agency_members m
    where m.id = (select auth.uid()) and m.is_active and m.role = 'owner'
  ) or exists (
    select 1 from public.agency_members m
    join public.agency_settings s on s.is_singleton
    where m.id = (select auth.uid()) and m.is_active and m.id = s.access_manager_member_id
  );
$$;
revoke all on function public.can_manage_agency_members() from public, anon;
grant execute on function public.can_manage_agency_members() to authenticated;

create or replace function public.can_manage_finance_permissions()
returns boolean language sql stable security definer set search_path=''
as $$ select (select public.can_manage_agency_members()) $$;
revoke all on function public.can_manage_finance_permissions() from public, anon;
grant execute on function public.can_manage_finance_permissions() to authenticated, service_role;

create or replace function public.designate_workspace_access_manager(p_member_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare
  actor uuid := (select auth.uid());
  previous_id uuid;
begin
  if not exists (
    select 1 from public.agency_members m where m.id = actor and m.is_active and m.role = 'owner'
  ) then raise exception 'workspace_owner_required'; end if;
  if p_member_id is not null and not exists (
    select 1 from public.agency_members m where m.id = p_member_id and m.is_active and m.role <> 'owner'
  ) then raise exception 'active_non_owner_member_required'; end if;
  select access_manager_member_id into previous_id from public.agency_settings where is_singleton for update;
  if not found then raise exception 'workspace_settings_missing'; end if;
  update public.agency_settings set access_manager_member_id = p_member_id where is_singleton;
  insert into public.workspace_access_audit(actor_id, subject_id, action)
  values (actor, coalesce(p_member_id, previous_id), case when p_member_id is null then 'second_manager_removed' else 'second_manager_designated' end);
end;
$$;
revoke all on function public.designate_workspace_access_manager(uuid) from public, anon;
grant execute on function public.designate_workspace_access_manager(uuid) to authenticated;

create or replace function public.enforce_agency_member_role()
returns trigger language plpgsql security definer set search_path=''
as $$
declare actor_role text; active_owners bigint;
begin
  if tg_op = 'DELETE' then
    if auth.uid() is not null then
      if not (select public.can_manage_agency_members()) then raise exception 'membership_manager_required'; end if;
      if auth.uid() = old.id then raise exception 'self_membership_removal_forbidden'; end if;
      select m.role into actor_role from public.agency_members m where m.id = (select auth.uid());
      if actor_role <> 'owner' and old.role = 'owner' then raise exception 'owner_role_required'; end if;
    end if;
    if old.role = 'owner' then
      select count(*) into active_owners from public.agency_members m where m.role = 'owner' and m.is_active and m.id <> old.id;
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
        select count(*) into active_owners from public.agency_members m where m.role = 'owner' and m.is_active and m.id <> old.id;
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

create or replace function public.audit_workspace_member_access_change()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  if auth.uid() is null then return new; end if;
  if new.role is distinct from old.role then
    insert into public.workspace_access_audit(actor_id, subject_id, action)
    values ((select auth.uid()), new.id, 'member_role_changed');
  elsif new.is_active is distinct from old.is_active then
    insert into public.workspace_access_audit(actor_id, subject_id, action)
    values ((select auth.uid()), new.id, case when new.is_active then 'member_reactivated' else 'member_deactivated' end);
  end if;
  return new;
end;
$$;
revoke all on function public.audit_workspace_member_access_change() from public, anon, authenticated;
drop trigger if exists agency_member_access_audit on public.agency_members;
create trigger agency_member_access_audit
  after update of role, is_active on public.agency_members
  for each row execute function public.audit_workspace_member_access_change();

commit;
