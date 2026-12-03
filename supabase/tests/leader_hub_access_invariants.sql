do $$
declare
  policy_expression text;
begin
  if not exists (
    select 1
    from pg_class c
    where c.oid='public.leader_access'::regclass
      and c.relrowsecurity
  ) then
    raise exception 'Leader access must keep row-level security enabled';
  end if;

  if not exists (
    select 1
    from pg_proc p
    where p.oid='public.is_leader_hub_super_admin()'::regprocedure
      and p.prosecdef
      and has_function_privilege('authenticated', p.oid, 'EXECUTE')
      and not has_function_privilege('anon', p.oid, 'EXECUTE')
  ) then
    raise exception 'Leader access policy helper must remain security-definer and authenticated-only';
  end if;

  select qual into policy_expression
  from pg_policies
  where schemaname='public'
    and tablename='leader_access'
    and policyname='leader_access_read';

  if policy_expression is null
    or policy_expression not ilike '%is_leader_hub_super_admin%'
    or policy_expression ilike '%from leader_access%' then
    raise exception 'Leader access policy must not recursively query its own RLS table';
  end if;
end;
$$;

select 'leader hub access invariants passed' as result;
