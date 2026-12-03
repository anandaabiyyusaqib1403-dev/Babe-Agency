begin;

do $$
begin
  if to_regclass('public.agency_members') is null
    or to_regclass('public.leader_access') is null
    or to_regclass('public.leader_teams') is null
    or to_regclass('public.leader_team_leaders') is null
    or to_regclass('public.leader_team_memberships') is null
    or to_regclass('public.leader_team_member_history') is null
    or to_regclass('public.leader_audit_logs') is null
    or to_regprocedure('public.can_access_leader_team(uuid)') is null
    or to_regprocedure('public.is_agency_scoped_leader()') is null
    or to_regprocedure('public.is_leader_hub_super_admin()') is null
    or to_regprocedure('public.is_leader_hub_user()') is null
    or to_regprocedure('public.get_leader_team_members(uuid,integer,integer)') is null
    or not exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'leader_access' and column_name = 'access_scope'
    ) then
    raise exception 'leader_team_workflow_schema_incomplete'
      using hint = 'Apply and verify the Leader Hub foundation and agency-scope migrations first.';
  end if;

  if exists (
    select 1 from public.leader_teams
    group by lower(btrim(name))
    having count(*) > 1
  ) then
    raise exception 'duplicate_leader_team_names_exist'
      using hint = 'Resolve duplicate normalized team names before enabling unique team names.';
  end if;
end;
$$;

create unique index if not exists leader_teams_normalized_name_key
  on public.leader_teams (lower(btrim(name)));

create or replace function public.get_leader_team_management_directory(
  p_search text default '',
  p_status text default null,
  p_sort text default 'name_asc',
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  normalized_search text := lower(btrim(coalesce(p_search, '')));
  result_data jsonb;
  total_count bigint;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if not public.is_leader_hub_user() then raise exception 'leader_hub_access_required'; end if;
  if p_limit is null or p_limit not between 1 and 100
    or p_offset is null or p_offset not between 0 and 1000000
    or length(normalized_search) > 100
    or (p_status is not null and p_status not in ('active', 'inactive'))
    or p_sort is null or p_sort not in ('name_asc', 'name_desc', 'newest', 'oldest', 'members') then
    raise exception 'invalid_team_directory_query';
  end if;

  with accessible_teams as (
    select team.id, team.name, team.description, team.status, team.created_at, team.updated_at,
      coalesce(member_counts.member_count, 0)::integer as active_member_count,
      coalesce(team_leaders.leaders, '[]'::jsonb) as leaders
    from public.leader_teams team
    left join lateral (
      select count(distinct membership.member_id) as member_count
      from public.leader_team_memberships membership
      join public.agency_members member on member.id = membership.member_id and member.is_active
      where membership.team_id = team.id and membership.status = 'active' and membership.ended_at is null
    ) member_counts on true
    left join lateral (
      select jsonb_agg(jsonb_build_object(
        'id', member.id,
        'fullName', member.full_name
      ) order by member.full_name, member.id) as leaders
      from public.leader_team_leaders assignment
      join public.agency_members member on member.id = assignment.member_id and member.is_active
      where assignment.team_id = team.id
    ) team_leaders on true
    where public.can_access_leader_team(team.id)
      and (p_status is null or team.status = p_status)
  ), filtered_teams as (
    select team.*
    from accessible_teams team
    where normalized_search = ''
      or strpos(lower(team.name), normalized_search) > 0
      or strpos(lower(team.description), normalized_search) > 0
      or exists (
        select 1
        from public.leader_team_leaders assignment
        join public.agency_members member on member.id = assignment.member_id and member.is_active
        where assignment.team_id = team.id
          and public.can_access_leader_team(team.id)
          and strpos(lower(member.full_name), normalized_search) > 0
      )
  )
  select count(*) into total_count from filtered_teams;

  with accessible_teams as (
    select team.id, team.name, team.description, team.status, team.created_at, team.updated_at,
      coalesce(member_counts.member_count, 0)::integer as active_member_count,
      coalesce(team_leaders.leaders, '[]'::jsonb) as leaders
    from public.leader_teams team
    left join lateral (
      select count(distinct membership.member_id) as member_count
      from public.leader_team_memberships membership
      join public.agency_members member on member.id = membership.member_id and member.is_active
      where membership.team_id = team.id and membership.status = 'active' and membership.ended_at is null
    ) member_counts on true
    left join lateral (
      select jsonb_agg(jsonb_build_object(
        'id', member.id,
        'fullName', member.full_name
      ) order by member.full_name, member.id) as leaders
      from public.leader_team_leaders assignment
      join public.agency_members member on member.id = assignment.member_id and member.is_active
      where assignment.team_id = team.id
    ) team_leaders on true
    where public.can_access_leader_team(team.id)
      and (p_status is null or team.status = p_status)
  ), filtered_teams as (
    select team.*
    from accessible_teams team
    where normalized_search = ''
      or strpos(lower(team.name), normalized_search) > 0
      or strpos(lower(team.description), normalized_search) > 0
      or exists (
        select 1
        from public.leader_team_leaders assignment
        join public.agency_members member on member.id = assignment.member_id and member.is_active
        where assignment.team_id = team.id
          and public.can_access_leader_team(team.id)
          and strpos(lower(member.full_name), normalized_search) > 0
      )
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', page.id,
    'name', page.name,
    'description', page.description,
    'status', page.status,
    'created_at', page.created_at,
    'updated_at', page.updated_at,
    'membershipCount', page.active_member_count,
    'leaders', page.leaders
  ) order by
    case when p_sort = 'name_asc' then lower(page.name) end asc,
    case when p_sort = 'name_desc' then lower(page.name) end desc,
    case when p_sort = 'newest' then page.created_at end desc,
    case when p_sort = 'oldest' then page.created_at end asc,
    case when p_sort = 'members' then page.active_member_count end desc,
    lower(page.name) asc,
    page.id asc
  ), '[]'::jsonb)
  into result_data
  from (
    select * from filtered_teams
    order by
      case when p_sort = 'name_asc' then lower(name) end asc,
      case when p_sort = 'name_desc' then lower(name) end desc,
      case when p_sort = 'newest' then created_at end desc,
      case when p_sort = 'oldest' then created_at end asc,
      case when p_sort = 'members' then active_member_count end desc,
      lower(name) asc,
      id asc
    limit p_limit offset p_offset
  ) page;

  return jsonb_build_object('data', coalesce(result_data, '[]'::jsonb), 'total', total_count);
end;
$$;

revoke all on function public.get_leader_team_management_directory(text, text, text, integer, integer)
  from public, anon, service_role;
grant execute on function public.get_leader_team_management_directory(text, text, text, integer, integer)
  to authenticated;

create or replace function public.get_leader_team_management_members(
  p_search text default '',
  p_member_status text default 'active',
  p_assignment text default 'all',
  p_team uuid default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  agency_scope boolean;
  normalized_search text := lower(btrim(coalesce(p_search, '')));
  result_data jsonb;
  total_count bigint;
  summary_data jsonb;
begin
  if actor is null then raise exception 'authentication_required'; end if;
  if not public.is_leader_hub_user() then raise exception 'leader_hub_access_required'; end if;
  select exists (
    select 1 from public.agency_members member
    join public.leader_access access on access.member_id = member.id
    where member.id = actor and member.is_active
      and (access.access_role = 'super_admin'
        or (access.access_role = 'leader' and access.access_scope = 'agency'))
  ) into agency_scope;
  if p_limit is null or p_limit not between 1 and 100
    or p_offset is null or p_offset not between 0 and 1000000
    or length(normalized_search) > 100
    or p_member_status is null or p_member_status not in ('active', 'inactive', 'all')
    or p_assignment is null or p_assignment not in ('all', 'assigned', 'unassigned') then
    raise exception 'invalid_member_directory_query';
  end if;
  if not agency_scope and (p_assignment = 'unassigned' or p_member_status <> 'active') then
    raise exception 'agency_leader_access_required';
  end if;
  if p_team is not null and not public.can_access_leader_team(p_team) then
    raise exception 'leader_team_access_required';
  end if;

  with scoped_members as (
    select member.id, member.full_name, member.role, member.is_active, member.joined_at
    from public.agency_members member
    where (p_member_status = 'all' or (p_member_status = 'active' and member.is_active)
      or (p_member_status = 'inactive' and not member.is_active))
      and (agency_scope or (member.is_active and exists (
        select 1 from public.leader_team_memberships membership
        where membership.member_id = member.id and membership.ended_at is null
          and public.can_access_leader_team(membership.team_id)
      )))
  ), member_rows as (
    select member.*,
      exists (
        select 1 from public.leader_team_memberships membership
        join public.leader_teams team on team.id = membership.team_id
        where membership.member_id = member.id and membership.status = 'active'
          and membership.ended_at is null and team.status = 'active'
          and (agency_scope or public.can_access_leader_team(team.id))
          and (p_team is null or team.id = p_team)
      ) as is_assigned,
      exists (
        select 1 from public.leader_access leader_access
        where leader_access.member_id = member.id and leader_access.access_role = 'leader'
      ) as leader_eligible,
      coalesce(assignment_data.teams, '[]'::jsonb) as teams
    from scoped_members member
    left join lateral (
      select jsonb_agg(jsonb_build_object(
        'id', membership.id,
        'teamId', team.id,
        'teamName', team.name,
        'teamStatus', team.status,
        'position', membership.position,
        'department', membership.department,
        'status', membership.status,
        'joinedAt', membership.joined_at
      ) order by team.name, membership.joined_at desc) as teams
      from public.leader_team_memberships membership
      join public.leader_teams team on team.id = membership.team_id
      where membership.member_id = member.id and membership.ended_at is null
        and (agency_scope or public.can_access_leader_team(team.id))
    ) assignment_data on true
  ), filtered_members as (
    select member.*
    from member_rows member
    where (p_team is null or exists (
      select 1 from public.leader_team_memberships membership
      where membership.member_id = member.id and membership.team_id = p_team
        and membership.ended_at is null
    ))
      and (p_assignment = 'all'
        or (p_assignment = 'assigned' and member.is_assigned)
        or (p_assignment = 'unassigned' and not member.is_assigned))
      and (normalized_search = ''
        or strpos(lower(member.full_name), normalized_search) > 0
        or strpos(lower(coalesce(member.role, '')), normalized_search) > 0
        or exists (
          select 1 from public.leader_team_memberships membership
          join public.leader_teams team on team.id = membership.team_id
          where membership.member_id = member.id and membership.ended_at is null
            and (agency_scope or public.can_access_leader_team(team.id))
            and (strpos(lower(team.name), normalized_search) > 0
              or strpos(lower(membership.position), normalized_search) > 0
              or strpos(lower(membership.department), normalized_search) > 0)
        ))
  )
  select count(*) into total_count from filtered_members;

  with scoped_members as (
    select member.id, member.full_name, member.role, member.is_active, member.joined_at
    from public.agency_members member
    where (agency_scope or (member.is_active and exists (
      select 1 from public.leader_team_memberships membership
      where membership.member_id = member.id and membership.ended_at is null
        and public.can_access_leader_team(membership.team_id)
    )))
  ), member_rows as (
    select member.*,
      exists (
        select 1 from public.leader_team_memberships membership
        join public.leader_teams team on team.id = membership.team_id
        where membership.member_id = member.id and membership.status = 'active'
          and membership.ended_at is null and team.status = 'active'
          and (agency_scope or public.can_access_leader_team(team.id))
      ) as is_assigned
    from scoped_members member
  )
  select jsonb_build_object(
    'activeMembers', count(*) filter (where member.is_active),
    'inactiveMembers', count(*) filter (where not member.is_active),
    'assignedMembers', count(*) filter (where member.is_active and member.is_assigned),
    'unassignedMembers', count(*) filter (where member.is_active and not member.is_assigned)
  ) into summary_data
  from member_rows member;

  with scoped_members as (
    select member.id, member.full_name, member.role, member.is_active, member.joined_at
    from public.agency_members member
    where (p_member_status = 'all' or (p_member_status = 'active' and member.is_active)
      or (p_member_status = 'inactive' and not member.is_active))
      and (agency_scope or (member.is_active and exists (
        select 1 from public.leader_team_memberships membership
        where membership.member_id = member.id and membership.ended_at is null
          and public.can_access_leader_team(membership.team_id)
      )))
  ), member_rows as (
    select member.*,
      exists (
        select 1 from public.leader_team_memberships membership
        join public.leader_teams team on team.id = membership.team_id
        where membership.member_id = member.id and membership.status = 'active'
          and membership.ended_at is null and team.status = 'active'
          and (agency_scope or public.can_access_leader_team(team.id))
          and (p_team is null or team.id = p_team)
      ) as is_assigned,
      exists (
        select 1 from public.leader_access leader_access
        where leader_access.member_id = member.id and leader_access.access_role = 'leader'
      ) as leader_eligible,
      coalesce(assignment_data.teams, '[]'::jsonb) as teams
    from scoped_members member
    left join lateral (
      select jsonb_agg(jsonb_build_object(
        'id', membership.id,
        'teamId', team.id,
        'teamName', team.name,
        'teamStatus', team.status,
        'position', membership.position,
        'department', membership.department,
        'status', membership.status,
        'joinedAt', membership.joined_at
      ) order by team.name, membership.joined_at desc) as teams
      from public.leader_team_memberships membership
      join public.leader_teams team on team.id = membership.team_id
      where membership.member_id = member.id and membership.ended_at is null
        and (agency_scope or public.can_access_leader_team(team.id))
    ) assignment_data on true
  ), filtered_members as (
    select member.*
    from member_rows member
    where (p_team is null or exists (
      select 1 from public.leader_team_memberships membership
      where membership.member_id = member.id and membership.team_id = p_team
        and membership.ended_at is null
    ))
      and (p_assignment = 'all'
        or (p_assignment = 'assigned' and member.is_assigned)
        or (p_assignment = 'unassigned' and not member.is_assigned))
      and (normalized_search = ''
        or strpos(lower(member.full_name), normalized_search) > 0
        or strpos(lower(coalesce(member.role, '')), normalized_search) > 0
        or exists (
          select 1 from public.leader_team_memberships membership
          join public.leader_teams team on team.id = membership.team_id
          where membership.member_id = member.id and membership.ended_at is null
            and (agency_scope or public.can_access_leader_team(team.id))
            and (strpos(lower(team.name), normalized_search) > 0
              or strpos(lower(membership.position), normalized_search) > 0
              or strpos(lower(membership.department), normalized_search) > 0)
        ))
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', page.id,
    'fullName', page.full_name,
    'role', page.role,
    'leaderEligible', page.leader_eligible,
    'isActive', page.is_active,
    'joinedAt', page.joined_at,
    'teams', page.teams
  ) order by lower(page.full_name), page.id), '[]'::jsonb)
  into result_data
  from (
    select * from filtered_members
    order by lower(full_name), id
    limit p_limit offset p_offset
  ) page;

  return jsonb_build_object(
    'data', coalesce(result_data, '[]'::jsonb),
    'total', total_count,
    'summary', coalesce(summary_data, '{}'::jsonb)
  );
end;
$$;

revoke all on function public.get_leader_team_management_members(text, text, text, uuid, integer, integer)
  from public, anon, service_role;
grant execute on function public.get_leader_team_management_members(text, text, text, uuid, integer, integer)
  to authenticated;

create or replace function public.get_leader_team_members(
  p_team uuid,
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  members_json jsonb;
  total bigint;
  agency_manager boolean := public.is_agency_scoped_leader() or public.is_leader_hub_super_admin();
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if p_team is null or not public.can_access_leader_team(p_team) then
    raise exception 'leader_team_access_required';
  end if;
  if not exists (
    select 1 from public.leader_teams team
    where team.id = p_team and (team.status = 'active' or agency_manager)
  ) then raise exception 'leader_team_access_required'; end if;
  if p_limit is null or p_limit not between 1 and 100
    or p_offset is null or p_offset not between 0 and 1000000 then
    raise exception 'invalid_member_directory_query';
  end if;
  select count(*) into total from public.leader_team_memberships membership
  where membership.team_id = p_team and membership.ended_at is null;
  select coalesce(jsonb_agg(to_jsonb(page)), '[]'::jsonb) into members_json
  from (
    select membership.id as membership_id, membership.member_id, member.full_name, member.is_active,
      membership.position, membership.department, membership.status, membership.joined_at
    from public.leader_team_memberships membership
    join public.agency_members member on member.id = membership.member_id
    where membership.team_id = p_team and membership.ended_at is null
    order by member.full_name, membership.id
    limit p_limit offset p_offset
  ) page;
  return jsonb_build_object('data', members_json, 'total', total);
end;
$$;

revoke all on function public.get_leader_team_members(uuid, integer, integer) from public, anon, service_role;
grant execute on function public.get_leader_team_members(uuid, integer, integer) to authenticated;

create or replace function public.set_leader_team_leader(p_team uuid, p_member uuid, p_assigned boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null then raise exception 'authentication_required'; end if;
  if p_team is null or p_member is null or p_assigned is null then
    raise exception 'invalid_team_leader';
  end if;
  if not public.can_manage_leader_team(p_team) then
    raise exception 'leader_team_access_required';
  end if;
  if not exists (select 1 from public.leader_teams team where team.id = p_team and team.status = 'active') then
    raise exception 'active_leader_team_required';
  end if;
  if p_assigned and not exists (
    select 1 from public.agency_members member
    join public.leader_access access on access.member_id = member.id
    join public.leader_team_memberships membership on membership.member_id = member.id
    where member.id = p_member and member.is_active and access.access_role = 'leader'
      and membership.team_id = p_team and membership.status = 'active' and membership.ended_at is null
  ) then raise exception 'active_leader_required'; end if;

  if p_assigned then
    insert into public.leader_team_leaders(team_id, member_id, assigned_by)
    values (p_team, p_member, actor) on conflict (team_id, member_id) do nothing;
  else
    delete from public.leader_team_leaders where team_id = p_team and member_id = p_member;
  end if;

  insert into public.leader_audit_logs(actor_id, action, resource_type, resource_id, team_id, new_values)
  values (actor, case when p_assigned then 'team_leader_assigned' else 'team_leader_removed' end,
    'team_leader', p_member, p_team, jsonb_build_object('member_id', p_member, 'team_id', p_team));
end;
$$;

revoke all on function public.set_leader_team_leader(uuid, uuid, boolean) from public, anon, service_role;
grant execute on function public.set_leader_team_leader(uuid, uuid, boolean) to authenticated;

create or replace function public.create_leader_team_with_members(
  p_name text,
  p_description text default '',
  p_team_leader uuid default null,
  p_initial_members uuid[] default array[]::uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  new_team_id uuid;
  selected_member_ids uuid[];
  normalized_name text := btrim(coalesce(p_name, ''));
  team_row public.leader_teams%rowtype;
begin
  if actor is null then raise exception 'authentication_required'; end if;
  if not exists (
    select 1 from public.agency_members member
    join public.leader_access access on access.member_id = member.id
    where member.id = actor and member.is_active
      and (access.access_role = 'super_admin'
        or (access.access_role = 'leader' and access.access_scope = 'agency'))
  ) then raise exception 'agency_leader_access_required'; end if;
  if normalized_name = '' or length(normalized_name) > 100
    or length(coalesce(p_description, '')) > 2000 then
    raise exception 'invalid_team';
  end if;
  if cardinality(coalesce(p_initial_members, array[]::uuid[])) > 100 then
    raise exception 'invalid_team_membership';
  end if;

  select coalesce(array_agg(distinct selected.member_id), array[]::uuid[])
    into selected_member_ids
  from unnest(coalesce(p_initial_members, array[]::uuid[])
    || case when p_team_leader is null then array[]::uuid[] else array[p_team_leader] end) selected(member_id)
  where selected.member_id is not null;

  if exists (
    select 1 from unnest(selected_member_ids) selected(member_id)
    where not exists (
      select 1 from public.agency_members member
      where member.id = selected.member_id and member.is_active
    )
  ) then raise exception 'active_agency_member_required'; end if;
  if p_team_leader is not null and not exists (
    select 1 from public.leader_access leader_access
    where leader_access.member_id = p_team_leader and leader_access.access_role = 'leader'
  ) then raise exception 'active_leader_required'; end if;

  insert into public.leader_teams(name, description, created_by)
  values (normalized_name, coalesce(p_description, ''), actor)
  returning * into team_row;
  new_team_id := team_row.id;

  insert into public.leader_team_memberships(team_id, member_id, created_by)
  select new_team_id, selected.member_id, actor
  from unnest(selected_member_ids) selected(member_id)
  order by selected.member_id;

  insert into public.leader_team_member_history(team_id, member_id, action_type, new_values, changed_by)
  select membership.team_id, membership.member_id, 'added', to_jsonb(membership), actor
  from public.leader_team_memberships membership
  where membership.team_id = new_team_id and membership.member_id = any(selected_member_ids);

  if p_team_leader is not null then
    insert into public.leader_team_leaders(team_id, member_id, assigned_by)
    values (new_team_id, p_team_leader, actor);
    insert into public.leader_audit_logs(actor_id, action, resource_type, resource_id, team_id, new_values)
    values (actor, 'team_leader_assigned', 'team_leader', p_team_leader, new_team_id,
      jsonb_build_object('team_id', new_team_id, 'member_id', p_team_leader));
  end if;

  insert into public.leader_audit_logs(actor_id, action, resource_type, resource_id, team_id, new_values)
  values (actor, 'team_created', 'team', new_team_id, new_team_id, to_jsonb(team_row));
  return new_team_id;
end;
$$;

revoke all on function public.create_leader_team_with_members(text, text, uuid, uuid[])
  from public, anon, service_role;
grant execute on function public.create_leader_team_with_members(text, text, uuid, uuid[])
  to authenticated;

commit;
