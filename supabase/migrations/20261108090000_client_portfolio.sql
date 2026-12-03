-- Curated presentation metadata; source content and Drive documents remain canonical.
-- Drive imports reference existing large videos; the upload endpoint retains its 4 MB limit.
alter table public.agency_documents drop constraint agency_documents_size_bytes_check;
alter table public.agency_documents add constraint agency_documents_size_bytes_check check(size_bytes>=0);
create table public.client_portfolio_profiles (
  client_id uuid primary key references public.clients(id) on delete restrict,
  updated_at timestamptz not null default now(),
  description text not null default '' check(length(description)<=4000),
  services text[] not null default '{}',
  colors text[] not null default '{}',
  typography text not null default '' check(length(typography)<=500),
  visual_direction text not null default '' check(length(visual_direction)<=4000),
  links text[] not null default '{}',
  references_text text not null default '' check(length(references_text)<=4000),
  logo_document_id uuid references public.agency_documents(id) on delete restrict,
  cover_document_id uuid references public.agency_documents(id) on delete restrict
);
create table public.client_portfolio_projects (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete restrict,
  name text not null check(length(trim(name)) between 1 and 160),
  description text not null default '' check(length(description)<=4000),
  objective text not null default '' check(length(objective)<=4000),
  concept text not null default '' check(length(concept)<=4000),
  deliverables text not null default '' check(length(deliverables)<=4000),
  starts_on date, ends_on date,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,client_id),
  check(ends_on is null or starts_on is null or ends_on>=starts_on)
);
create table public.client_portfolio_items (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete restrict,
  project_id uuid,
  content_id uuid,
  title text not null check(length(trim(title)) between 1 and 160),
  description text not null default '' check(length(description)<=4000),
  category text not null check(category in ('Photography','Videography','Social Media Content','Campaign','Graphic Design','Branding','Other Projects')),
  completed_on date,
  platform text not null default '' check(length(platform)<=120),
  publication_status text not null default 'draft' check(publication_status in ('draft','published')),
  document_ids uuid[] not null default '{}',
  featured boolean not null default false,
  sort_order integer not null default 0 check(sort_order between 0 and 99999),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key(content_id,client_id) references public.contents(id,client_id) on delete restrict,
  foreign key(project_id,client_id) references public.client_portfolio_projects(id,client_id) on delete restrict,
  check(cardinality(document_ids)<=30)
);
create index portfolio_items_client_order_idx on public.client_portfolio_items(client_id,featured desc,sort_order,created_at desc);
create index portfolio_items_content_idx on public.client_portfolio_items(content_id);
create index portfolio_items_project_idx on public.client_portfolio_items(project_id);
create index portfolio_projects_client_idx on public.client_portfolio_projects(client_id);

-- Enforce client ownership for every media reference, including direct API writes.
create function public.validate_portfolio_media() returns trigger language plpgsql set search_path='' as $$
declare media_ids uuid[];
begin
  if tg_table_name='client_portfolio_profiles' then
    if tg_op='UPDATE' then
      if new.client_id=old.client_id and new.logo_document_id is not distinct from old.logo_document_id and new.cover_document_id is not distinct from old.cover_document_id then return new; end if;
    end if;
    media_ids:=array_remove(array[new.logo_document_id,new.cover_document_id],null);
    if exists(select 1 from public.agency_documents where id=any(media_ids) and mime_type not like 'image/%') then raise exception 'brand_identity_requires_image'; end if;
  else
    if tg_op='UPDATE' then
      if new.client_id=old.client_id and new.document_ids=old.document_ids then return new; end if;
    end if;
    media_ids:=new.document_ids;
  end if;
  if exists(select 1 from unnest(media_ids) as media(id) where not exists(
    select 1 from public.agency_documents d where d.id=media.id and d.client_id=new.client_id
      and d.archived_at is null and d.drive_file_id is not null
      and (d.mime_type like 'image/%' or d.mime_type like 'video/%')
  )) then raise exception 'portfolio_media_client_mismatch'; end if;
  return new;
end $$;
revoke all on function public.validate_portfolio_media() from public,anon,authenticated;

-- A document may be archived, but must not be reassigned or deleted while portfolio references exist.
create function public.protect_portfolio_document_reference() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' then
    if new.client_id is not distinct from old.client_id then return new; end if;
  end if;
  if exists(select 1 from public.client_portfolio_items where old.id=any(document_ids))
    or exists(select 1 from public.client_portfolio_profiles where logo_document_id=old.id or cover_document_id=old.id)
  then raise exception 'remove_portfolio_references_before_reassigning_document'; end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function public.protect_portfolio_document_reference() from public,anon,authenticated;
create trigger protect_portfolio_document before update of client_id or delete on public.agency_documents for each row execute function public.protect_portfolio_document_reference();

create view public.client_portfolio_directory with(security_invoker=true) as
select c.id,c.client_name,c.brand_name,c.contact_person,c.email,c.phone,c.industry,c.status,c.created_at,c.deleted_at,
  coalesce(nullif(p.description,''),b.brand_description,'') as description,
  cover.id as cover_document_id,logo.id as logo_document_id,
  coalesce(work.published_count,0) as published_count,
  greatest(c.updated_at,p.updated_at,content.last_activity,work.last_activity,project.last_activity) as last_activity
from public.clients c
left join public.client_portfolio_profiles p on p.client_id=c.id
left join public.agency_documents cover on cover.id=p.cover_document_id and cover.client_id=c.id and cover.archived_at is null
left join public.agency_documents logo on logo.id=p.logo_document_id and logo.client_id=c.id and logo.archived_at is null
left join public.client_briefs b on b.client_id=c.id
left join lateral(select max(updated_at) as last_activity from public.contents where client_id=c.id and deleted_at is null) content on true
left join lateral(select count(*) filter(where publication_status='published' and archived_at is null) as published_count,max(updated_at) as last_activity from public.client_portfolio_items where client_id=c.id) work on true
left join lateral(select max(updated_at) as last_activity from public.client_portfolio_projects where client_id=c.id) project on true;
revoke all on public.client_portfolio_directory from public,anon;
grant select on public.client_portfolio_directory to authenticated;
create trigger portfolio_profile_media before insert or update on public.client_portfolio_profiles for each row execute function public.validate_portfolio_media();
create trigger portfolio_item_media before insert or update on public.client_portfolio_items for each row execute function public.validate_portfolio_media();
do $$ declare t text; begin
  foreach t in array array['client_portfolio_profiles','client_portfolio_projects','client_portfolio_items'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from anon',t);
    execute format('grant select,insert,update,delete on public.%I to authenticated',t);
    execute format('create policy active_members on public.%I for all to authenticated using ((select public.is_active_agency_member())) with check ((select public.is_active_agency_member()))',t);
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()',t);
  end loop;
end $$;
