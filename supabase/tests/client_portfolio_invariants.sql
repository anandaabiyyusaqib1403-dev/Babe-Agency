-- Read-only catalog checks after applying the portfolio migration to an isolated database.
do $$
declare t text;
begin
  foreach t in array array['client_portfolio_profiles','client_portfolio_projects','client_portfolio_items'] loop
    if not exists(select 1 from pg_class where oid=to_regclass('public.'||t) and relrowsecurity) then
      raise exception 'RLS missing for %',t;
    end if;
    if has_table_privilege('anon','public.'||t,'SELECT') or has_table_privilege('anon','public.'||t,'INSERT') then
      raise exception 'Anonymous privilege on %',t;
    end if;
    if not exists(select 1 from pg_policies where schemaname='public' and tablename=t and policyname='active_members' and qual like '%is_active_agency_member%' and with_check like '%is_active_agency_member%') then
      raise exception 'Active member policy missing for %',t;
    end if;
  end loop;
  if not exists(select 1 from pg_class where oid='public.client_portfolio_directory'::regclass and reloptions @> array['security_invoker=true']) then
    raise exception 'Directory must preserve RLS';
  end if;
  if (select count(*) from pg_constraint where conrelid='public.client_portfolio_items'::regclass and contype='f' and array_length(conkey,1)=2)<>2 then
    raise exception 'Content/project composite client foreign keys missing';
  end if;
  if not exists(select 1 from pg_trigger where tgrelid='public.client_portfolio_items'::regclass and tgname='portfolio_item_media' and tgenabled='O') then
    raise exception 'Media ownership trigger missing';
  end if;
  if not exists(select 1 from pg_trigger where tgrelid='public.agency_documents'::regclass and tgname='protect_portfolio_document' and tgenabled='O') then
    raise exception 'Document reference protection missing';
  end if;
end $$;
select 'client portfolio catalog assertions passed' as result;
