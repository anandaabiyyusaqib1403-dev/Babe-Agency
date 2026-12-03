alter table public.agency_documents
  add column if not exists tags text[] not null default '{}';

alter table public.agency_documents
  drop constraint if exists agency_documents_tags_check;

alter table public.agency_documents
  add constraint agency_documents_tags_check
  check (
    cardinality(tags) <= 20
    and array_position(tags, null) is null
    and array_position(tags, '') is null
  );

drop function if exists public.update_agency_document_metadata(uuid,text,text,uuid,uuid);

create function public.update_agency_document_metadata(
  p_document_id uuid,
  p_name text,
  p_description text,
  p_client_id uuid,
  p_invoice_id uuid,
  p_category_id text,
  p_tags text[],
  p_archived boolean
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actual_client uuid;
  clean_tags text[];
begin
  if not coalesce((select public.is_active_agency_member()),false) then
    raise exception 'active_agency_member_required';
  end if;
  if length(trim(coalesce(p_name,''))) not between 1 and 255
    or length(coalesce(p_description,'')) > 2000
    or p_category_id is null
    or p_archived is null then
    raise exception 'invalid_document_metadata';
  end if;
  if not exists(select 1 from public.document_categories where id=p_category_id and id<>'archive') then
    raise exception 'invalid_document_category';
  end if;

  select coalesce(array_agg(tag order by tag), '{}'::text[])
    into clean_tags
    from (
      select distinct trim(value) as tag
      from unnest(coalesce(p_tags, '{}'::text[])) as value
      where trim(value)<>''
    ) normalized;
  if cardinality(clean_tags)>20
    or exists(select 1 from unnest(clean_tags) as tag where length(tag)>40) then
    raise exception 'invalid_document_tags';
  end if;

  if p_invoice_id is not null then
    select client_id into actual_client from public.invoices where id=p_invoice_id;
    if not found or (p_client_id is not null and p_client_id is distinct from actual_client) then
      raise exception 'invoice_client_mismatch';
    end if;
    p_client_id:=actual_client;
  elsif p_client_id is not null and not exists(select 1 from public.clients where id=p_client_id) then
    raise exception 'client_not_found';
  end if;

  update public.agency_documents
  set name=trim(p_name),
      description=coalesce(p_description,''),
      category_id=p_category_id,
      client_id=p_client_id,
      invoice_id=p_invoice_id,
      tags=clean_tags,
      archived_at=case when p_archived then coalesce(archived_at,now()) else null end,
      archived_by=case when p_archived then coalesce(archived_by,(select auth.uid())) else null end,
      updated_at=now()
  where id=p_document_id;
  if not found then raise exception 'document_not_found'; end if;
end
$$;

revoke all on function public.update_agency_document_metadata(uuid,text,text,uuid,uuid,text,text[],boolean) from public,anon;
grant execute on function public.update_agency_document_metadata(uuid,text,text,uuid,uuid,text,text[],boolean) to authenticated;

create or replace function public.log_agency_document_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op='INSERT' then
    insert into public.agency_document_events(document_id,event_type,actor_id,details)
    values(new.id,'uploaded',new.uploaded_by,jsonb_build_object('name',new.name,'category_id',new.category_id));
    return new;
  end if;

  if old.archived_at is null and new.archived_at is not null then
    insert into public.agency_document_events(document_id,event_type,actor_id)
    values(new.id,'archived',new.archived_by);
  elsif old.archived_at is not null and new.archived_at is null then
    insert into public.agency_document_events(document_id,event_type,actor_id)
    values(new.id,'restored',(select auth.uid()));
  end if;

  if (new.name,new.category_id,new.client_id,new.invoice_id,new.description,new.tags)
    is distinct from (old.name,old.category_id,old.client_id,old.invoice_id,old.description,old.tags) then
    insert into public.agency_document_events(document_id,event_type,actor_id,details)
    values(new.id,'metadata_updated',(select auth.uid()),jsonb_build_object(
      'name',new.name,'category_id',new.category_id,'tag_count',cardinality(new.tags)
    ));
  end if;
  return new;
end
$$;

revoke all on function public.log_agency_document_event() from public,anon,authenticated;
