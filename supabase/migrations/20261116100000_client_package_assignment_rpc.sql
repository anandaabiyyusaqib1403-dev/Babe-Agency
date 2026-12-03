create or replace function public.assign_client_package(
  p_client_id uuid,
  p_package_id uuid,
  p_start_date date,
  p_end_date date default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  selected_package public.packages%rowtype;
  assignment_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'authenticated_actor_required';
  end if;

  if p_client_id is null or p_package_id is null or p_start_date is null
    or (p_end_date is not null and p_end_date < p_start_date) then
    raise exception 'invalid_package_assignment_period';
  end if;

  perform 1
  from public.clients
  where id = p_client_id and deleted_at is null
  for update;
  if not found then
    raise exception 'client_not_found';
  end if;

  select *
  into selected_package
  from public.packages
  where id = p_package_id and status = 'active'
  for share;
  if not found then
    raise exception 'active_package_not_found';
  end if;

  if exists (
    select 1
    from public.client_packages
    where client_id = p_client_id and status = 'active'
  ) then
    raise exception 'active_client_package_exists';
  end if;

  if exists (
    select 1
    from public.client_packages
    where client_id = p_client_id
      and status = 'paused'
      and start_date <= coalesce(p_end_date, 'infinity'::date)
      and coalesce(end_date, 'infinity'::date) >= p_start_date
  ) then
    raise exception 'client_package_period_overlap';
  end if;

  insert into public.client_packages (
    client_id,
    package_id,
    start_date,
    end_date,
    package_name_snapshot,
    package_description_snapshot,
    package_price_snapshot,
    status,
    created_by
  )
  values (
    p_client_id,
    selected_package.id,
    p_start_date,
    p_end_date,
    selected_package.package_name,
    selected_package.description,
    selected_package.base_price,
    'active',
    (select auth.uid())
  )
  returning id into assignment_id;

  insert into public.client_package_quotas (client_package_id, content_type, quota)
  select assignment_id, content_type, quota
  from public.package_content_quotas
  where package_id = selected_package.id;

  return assignment_id;
end
$$;

revoke all on function public.assign_client_package(uuid, uuid, date, date) from public, anon;
grant execute on function public.assign_client_package(uuid, uuid, date, date) to authenticated;
