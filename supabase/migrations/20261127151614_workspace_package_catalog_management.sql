create or replace function public.save_workspace_package(
  p_package_id uuid default null,
  p_package_name text default null,
  p_description text default '',
  p_base_price numeric default 0,
  p_quotas jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_member_id uuid := auth.uid();
  v_package_id uuid;
  v_item jsonb;
  v_content_type text;
  v_quota_numeric numeric;
begin
  if v_member_id is null or not public.is_active_agency_member() then
    raise exception 'Active workspace membership required'
      using errcode = '42501';
  end if;

  if p_package_name is null or length(btrim(p_package_name)) = 0 then
    raise exception 'Package name is required' using errcode = '22023';
  end if;

  if p_base_price is null or p_base_price < 0 then
    raise exception 'Base price must be zero or greater' using errcode = '22023';
  end if;

  if p_quotas is null or jsonb_typeof(p_quotas) <> 'array' then
    raise exception 'Quotas must be a JSON array' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_quotas) as q(item)
    where jsonb_typeof(q.item) <> 'object'
       or jsonb_typeof(q.item -> 'content_type') <> 'string'
       or length(btrim(coalesce(q.item ->> 'content_type', ''))) = 0
       or jsonb_typeof(q.item -> 'quota') <> 'number'
       or (q.item ->> 'quota') !~ '^[0-9]+([.][0-9]+)?$'
       or (q.item ->> 'quota')::numeric < 0
       or trunc((q.item ->> 'quota')::numeric) <> (q.item ->> 'quota')::numeric
  ) then
    raise exception 'Each quota requires a content_type and a non-negative integer quota'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_quotas) as q(item)
    group by lower(btrim(q.item ->> 'content_type'))
    having count(*) > 1
  ) then
    raise exception 'Duplicate content_type values are not allowed'
      using errcode = '22023';
  end if;

  if p_package_id is null then
    insert into public.packages (
      package_name, description, base_price, status, created_by
    )
    values (
      btrim(p_package_name), coalesce(p_description, ''),
      p_base_price, 'active', v_member_id
    )
    returning id into v_package_id;
  else
    update public.packages
    set package_name = btrim(p_package_name),
        description = coalesce(p_description, ''),
        base_price = p_base_price
    where id = p_package_id
    returning id into v_package_id;

    if v_package_id is null then
      raise exception 'Package not found or not accessible'
        using errcode = 'P0002';
    end if;
  end if;

  update public.package_content_quotas
  set quota = 0
  where package_id = v_package_id;

  for v_item in
    select value from jsonb_array_elements(p_quotas)
  loop
    v_content_type := btrim(v_item ->> 'content_type');
    v_quota_numeric := (v_item ->> 'quota')::numeric;

    insert into public.package_content_quotas (
      package_id, content_type, quota
    )
    values (
      v_package_id, v_content_type, v_quota_numeric::integer
    )
    on conflict (package_id, content_type)
    do update set quota = excluded.quota;
  end loop;

  return v_package_id;
end;
$function$;

revoke all on function public.save_workspace_package(uuid, text, text, numeric, jsonb) from public;
revoke all on function public.save_workspace_package(uuid, text, text, numeric, jsonb) from anon;
grant execute on function public.save_workspace_package(uuid, text, text, numeric, jsonb) to authenticated;
