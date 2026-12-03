alter table public.agency_documents
  add column if not exists asset_category text not null default 'other_files';

alter table public.agency_documents
  drop constraint if exists agency_documents_asset_category_check;

alter table public.agency_documents
  add constraint agency_documents_asset_category_check
  check (asset_category in (
    'photography',
    'videography',
    'graphic_design',
    'production_assets',
    'social_media_content',
    'campaign_assets',
    'branding_assets',
    'other_files'
  ));

create index if not exists agency_documents_asset_category_uploaded_idx
  on public.agency_documents(asset_category, uploaded_at desc);

create or replace function public.get_agency_asset_storage_bytes()
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  total_bytes bigint;
begin
  if not coalesce((select public.is_active_agency_member()), false) then
    raise exception 'active_agency_member_required';
  end if;
  select coalesce(sum(size_bytes), 0)::bigint
    into total_bytes
    from public.agency_documents
   where archived_at is null;
  return total_bytes;
end
$$;

create or replace function public.update_agency_document_asset_category(
  p_document_id uuid,
  p_asset_category text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not coalesce((select public.is_active_agency_member()), false) then
    raise exception 'active_agency_member_required';
  end if;
  if p_asset_category is null or p_asset_category not in (
    'photography',
    'videography',
    'graphic_design',
    'production_assets',
    'social_media_content',
    'campaign_assets',
    'branding_assets',
    'other_files'
  ) then
    raise exception 'invalid_asset_category';
  end if;

  update public.agency_documents
  set asset_category = p_asset_category,
      updated_at = now()
  where id = p_document_id
    and asset_category is distinct from p_asset_category;
  if not found then
    if not exists(select 1 from public.agency_documents where id = p_document_id) then
      raise exception 'document_not_found';
    end if;
    return;
  end if;

  update public.content_document_links
     set asset_category = p_asset_category
   where document_id = p_document_id
     and archived_at is null
     and asset_category is distinct from p_asset_category;
  update public.content_idea_document_links
     set asset_category = p_asset_category
   where document_id = p_document_id
     and asset_category is distinct from p_asset_category;

  insert into public.agency_document_events(document_id, event_type, actor_id, details)
  values (
    p_document_id,
    'metadata_updated',
    (select auth.uid()),
    jsonb_build_object('asset_category', p_asset_category)
  );
end
$$;

alter table public.content_document_links
  drop constraint if exists content_document_links_asset_category_check;

alter table public.content_document_links
  add constraint content_document_links_asset_category_check
  check (asset_category in (
    'photography',
    'videography',
    'graphic_design',
    'production_assets',
    'social_media_content',
    'campaign_assets',
    'branding_assets',
    'other_files'
  ));

create table if not exists public.content_idea_document_links (
  id uuid primary key default gen_random_uuid(),
  idea_id uuid not null references public.content_ideas(id) on delete restrict,
  document_id uuid not null references public.agency_documents(id) on delete restrict,
  asset_category text not null check (asset_category in (
    'photography',
    'videography',
    'graphic_design',
    'production_assets',
    'social_media_content',
    'campaign_assets',
    'branding_assets',
    'other_files'
  )),
  description text not null default '' check (length(description) <= 2000),
  created_by uuid not null references public.agency_members(id),
  created_at timestamptz not null default now(),
  unique(idea_id, document_id)
);

create index if not exists content_idea_document_links_document_idx
  on public.content_idea_document_links(document_id);

alter table public.content_idea_document_links enable row level security;
revoke all on public.content_idea_document_links from public, anon, authenticated;
grant select, insert on public.content_idea_document_links to authenticated;
grant all on public.content_idea_document_links to service_role;

drop policy if exists content_idea_document_links_read_active on public.content_idea_document_links;
create policy content_idea_document_links_read_active
  on public.content_idea_document_links for select to authenticated
  using ((select public.is_active_agency_member()));

drop policy if exists content_idea_document_links_insert_active on public.content_idea_document_links;
create policy content_idea_document_links_insert_active
  on public.content_idea_document_links for insert to authenticated
  with check ((select public.is_active_agency_member()) and created_by = (select auth.uid()));

create or replace function public.guard_content_idea_document_link()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1
      from public.content_ideas i
      join public.agency_documents d on d.id = new.document_id
     where i.id = new.idea_id
       and i.status <> 'archived'
       and d.archived_at is null
       and d.storage_provider = 'google_drive'
       and d.drive_file_id is not null
       and d.client_id = i.client_id
  ) then
    raise exception 'idea_document_client_mismatch';
  end if;
  return new;
end
$$;

drop trigger if exists content_idea_document_links_guard on public.content_idea_document_links;
create trigger content_idea_document_links_guard
  before insert or update on public.content_idea_document_links
  for each row execute function public.guard_content_idea_document_link();

revoke all on function public.guard_content_idea_document_link() from public, anon, authenticated;

revoke all on function public.update_agency_document_asset_category(uuid, text) from public, anon;
revoke all on function public.get_agency_asset_storage_bytes() from public, anon;
grant execute on function public.update_agency_document_asset_category(uuid, text) to authenticated;
grant execute on function public.get_agency_asset_storage_bytes() to authenticated;

comment on column public.agency_documents.asset_category is
  'Creative asset classification; agency_documents remains the shared file record used by Document Center.';
