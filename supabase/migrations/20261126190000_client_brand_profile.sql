alter table public.client_portfolio_profiles
  add column if not exists tagline text not null default '',
  add column if not exists website text not null default '',
  add column if not exists whatsapp text not null default '',
  add column if not exists city text not null default '',
  add column if not exists province text not null default '',
  add column if not exists country text not null default 'Indonesia',
  add column if not exists social_accounts jsonb not null default '[]'::jsonb,
  add column if not exists heading_font text not null default '',
  add column if not exists body_font text not null default '',
  add column if not exists typography_notes text not null default '';

alter table public.client_portfolio_profiles
  add constraint client_portfolio_profiles_social_accounts_array
  check (jsonb_typeof(social_accounts) = 'array');

update public.client_portfolio_profiles
   set typography_notes = typography
 where typography_notes = ''
   and typography <> '';

create table public.client_brand_assets (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete restrict,
  asset_type text not null check (asset_type in (
    'primary_logo',
    'secondary_logo',
    'monochrome_logo',
    'favicon',
    'cover',
    'profile_image',
    'additional'
  )),
  storage_path text not null unique,
  file_name text not null check (length(trim(file_name)) between 1 and 255),
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes bigint not null check (size_bytes between 1 and 5242880),
  status text not null default 'active' check (status in ('active', 'deleting')),
  uploaded_by uuid not null references public.agency_members(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (storage_path ~* ('^' || client_id::text || '/brand-[a-f0-9-]+\.(jpg|png|webp)$'))
);

create unique index client_brand_assets_active_slot_idx
  on public.client_brand_assets(client_id, asset_type)
  where asset_type <> 'additional' and status = 'active';
create index client_brand_assets_client_created_idx
  on public.client_brand_assets(client_id, created_at desc);

alter table public.client_brand_assets enable row level security;
revoke all on public.client_brand_assets from public, anon;
grant select, insert, update, delete on public.client_brand_assets to authenticated;

create policy client_brand_assets_read_active_members
  on public.client_brand_assets for select to authenticated
  using (
    (select public.is_active_agency_member())
    and exists (
      select 1 from public.clients c
       where c.id = client_brand_assets.client_id
         and c.deleted_at is null
    )
  );
create policy client_brand_assets_insert_active_members
  on public.client_brand_assets for insert to authenticated
  with check (
    (select public.is_active_agency_member())
    and uploaded_by = (select auth.uid())
    and status = 'active'
    and exists (
      select 1 from public.clients c
       where c.id = client_brand_assets.client_id
         and c.deleted_at is null
         and c.status <> 'archived'
    )
  );
create policy client_brand_assets_update_active_members
  on public.client_brand_assets for update to authenticated
  using (
    (select public.is_active_agency_member())
    and exists (
      select 1 from public.clients c
       where c.id = client_brand_assets.client_id
         and c.deleted_at is null
    )
  )
  with check (
    (select public.is_active_agency_member())
    and status in ('active', 'deleting')
    and exists (
      select 1 from public.clients c
       where c.id = client_brand_assets.client_id
         and c.deleted_at is null
    )
  );
create policy client_brand_assets_delete_active_members
  on public.client_brand_assets for delete to authenticated
  using (
    (select public.is_active_agency_member())
    and exists (
      select 1 from public.clients c
       where c.id = client_brand_assets.client_id
         and c.deleted_at is null
    )
  );
create trigger set_updated_at before update on public.client_brand_assets
  for each row execute function public.set_updated_at();

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values (
  'client-brand-assets',
  'client-brand-assets',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

create policy client_brand_assets_storage_read
  on storage.objects for select to authenticated
  using (
    bucket_id = 'client-brand-assets'
    and (select public.is_active_agency_member())
    and name ~* '^[a-f0-9-]{36}/brand-[a-f0-9-]{36}\.(jpg|png|webp)$'
    and exists (
      select 1 from public.clients c
       where c.id::text = (storage.foldername(name))[1]
         and c.deleted_at is null
    )
  );
create policy client_brand_assets_storage_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'client-brand-assets'
    and (select public.is_active_agency_member())
    and name ~* '^[a-f0-9-]{36}/brand-[a-f0-9-]{36}\.(jpg|png|webp)$'
    and exists (
      select 1 from public.clients c
       where c.id::text = (storage.foldername(name))[1]
         and c.deleted_at is null
         and c.status <> 'archived'
    )
  );
create policy client_brand_assets_storage_delete
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'client-brand-assets'
    and (select public.is_active_agency_member())
    and name ~* '^[a-f0-9-]{36}/brand-[a-f0-9-]{36}\.(jpg|png|webp)$'
    and exists (
      select 1 from public.clients c
       where c.id::text = (storage.foldername(name))[1]
         and c.deleted_at is null
    )
  );

create or replace function public.save_client_brand_profile(p_client_id uuid, p_data jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  client_data jsonb := p_data -> 'client';
  profile_data jsonb := p_data -> 'profile';
  brief_data jsonb := p_data -> 'brief';
  field_name text;
begin
  if not coalesce((select public.is_active_agency_member()), false)
     or (select auth.uid()) is null then
    raise exception 'active_agency_member_required';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object'
     or jsonb_typeof(client_data) is distinct from 'object'
     or jsonb_typeof(profile_data) is distinct from 'object'
     or jsonb_typeof(brief_data) is distinct from 'object' then
    raise exception 'invalid_client_brand_profile';
  end if;
  foreach field_name in array array['brandName', 'industry', 'email', 'phone', 'address', 'contactPerson'] loop
    if jsonb_typeof(client_data -> field_name) is distinct from 'string' then
      raise exception 'invalid_client_brand_profile';
    end if;
  end loop;
  foreach field_name in array array[
    'tagline', 'website', 'whatsapp', 'city', 'province', 'country',
    'description', 'headingFont', 'bodyFont', 'typographyNotes'
  ] loop
    if jsonb_typeof(profile_data -> field_name) is distinct from 'string' then
      raise exception 'invalid_client_brand_profile';
    end if;
  end loop;
  foreach field_name in array array[
    'positioning', 'targetAudience', 'usp', 'toneOfVoice', 'visualDirection'
  ] loop
    if jsonb_typeof(brief_data -> field_name) is distinct from 'string' then
      raise exception 'invalid_client_brand_profile';
    end if;
  end loop;
  if not exists (
    select 1 from public.clients c
     where c.id = p_client_id and c.deleted_at is null
  ) then
    raise exception 'client_not_found';
  end if;
  if jsonb_typeof(profile_data -> 'socialAccounts') is distinct from 'array'
     or jsonb_typeof(brief_data -> 'competitors') is distinct from 'array'
     or jsonb_typeof(profile_data -> 'services') is distinct from 'array'
     or jsonb_typeof(profile_data -> 'colors') is distinct from 'array' then
    raise exception 'invalid_client_brand_profile';
  end if;
  if jsonb_array_length(profile_data -> 'socialAccounts') > 60
     or jsonb_array_length(brief_data -> 'competitors') > 30
     or jsonb_array_length(profile_data -> 'services') > 30
     or jsonb_array_length(profile_data -> 'colors') > 12 then
    raise exception 'invalid_client_brand_profile';
  end if;
  if exists (
    select 1
      from jsonb_array_elements(profile_data -> 'socialAccounts') as rows(account)
     where jsonb_typeof(account) is distinct from 'object'
        or jsonb_typeof(account -> 'id') is distinct from 'string'
        or coalesce(account ->> 'id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
        or jsonb_typeof(account -> 'platform') is distinct from 'string'
        or coalesce(account ->> 'platform', '') not in (
          'Instagram', 'TikTok', 'Facebook', 'YouTube', 'LinkedIn', 'Website', 'Other'
        )
        or jsonb_typeof(account -> 'otherPlatform') is distinct from 'string'
        or jsonb_typeof(account -> 'username') is distinct from 'string'
        or length(coalesce(account ->> 'username', '')) > 120
        or length(coalesce(account ->> 'otherPlatform', '')) > 80
        or (account ->> 'platform' = 'Other' and length(trim(coalesce(account ->> 'otherPlatform', ''))) = 0)
        or jsonb_typeof(account -> 'url') is distinct from 'string'
        or (coalesce(account ->> 'url', '') <> '' and account ->> 'url' !~* '^https?://[^/:?#[:space:]]+(:[0-9]{1,5})?([/?#][^[:space:]]*)?$')
        or (jsonb_typeof(account -> 'followers') is distinct from 'number'
            and jsonb_typeof(account -> 'followers') is distinct from 'null')
        or (account ->> 'followers' is not null and account ->> 'followers' !~ '^[0-9]{1,9}$')
        or jsonb_typeof(account -> 'notes') is distinct from 'string'
        or length(coalesce(account ->> 'notes', '')) > 500
        or jsonb_typeof(account -> 'isActive') is distinct from 'boolean'
  ) then
    raise exception 'invalid_client_brand_social_account';
  end if;
  if exists (
    select 1
      from jsonb_array_elements(profile_data -> 'socialAccounts') as rows(account)
     where account ->> 'followers' is not null
       and (account ->> 'followers')::numeric > 100000000
  ) then
    raise exception 'invalid_client_brand_social_account';
  end if;
  if exists (
    select 1
      from jsonb_array_elements(profile_data -> 'services') as rows(service)
     where jsonb_typeof(service) is distinct from 'string'
        or length(trim(service #>> '{}')) not between 1 and 120
  ) then
    raise exception 'invalid_client_brand_service';
  end if;
  if exists (
    select 1
      from jsonb_array_elements(profile_data -> 'colors') as rows(color)
     where jsonb_typeof(color) is distinct from 'string'
        or color #>> '{}' !~* '^#[0-9a-f]{6}$'
  ) then
    raise exception 'invalid_client_brand_color';
  end if;
  if exists (
    select 1
      from jsonb_array_elements(brief_data -> 'competitors') as rows(competitor)
     where jsonb_typeof(competitor) is distinct from 'string'
        or length(trim(competitor #>> '{}')) not between 1 and 300
  ) then
    raise exception 'invalid_client_brand_competitor';
  end if;
  if length(trim(coalesce(client_data ->> 'brandName', ''))) not between 1 and 160
     or length(coalesce(client_data ->> 'industry', '')) > 120
     or length(coalesce(client_data ->> 'email', '')) > 254
     or (coalesce(client_data ->> 'email', '') <> ''
         and client_data ->> 'email' !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')
     or length(coalesce(client_data ->> 'phone', '')) > 80
     or length(coalesce(client_data ->> 'address', '')) > 500
     or length(coalesce(client_data ->> 'contactPerson', '')) > 160
     or length(coalesce(profile_data ->> 'tagline', '')) > 240
     or length(coalesce(profile_data ->> 'website', '')) > 2048
     or (coalesce(profile_data ->> 'website', '') <> ''
         and profile_data ->> 'website' !~* '^https?://[^/:?#[:space:]]+(:[0-9]{1,5})?([/?#][^[:space:]]*)?$')
     or length(coalesce(profile_data ->> 'whatsapp', '')) > 80
     or length(coalesce(profile_data ->> 'city', '')) > 120
     or length(coalesce(profile_data ->> 'province', '')) > 120
     or length(coalesce(profile_data ->> 'country', '')) > 120
     or length(coalesce(profile_data ->> 'description', '')) > 4000
     or length(coalesce(profile_data ->> 'headingFont', '')) > 120
     or length(coalesce(profile_data ->> 'bodyFont', '')) > 120
     or length(coalesce(profile_data ->> 'typographyNotes', '')) > 2000
     or length(coalesce(brief_data ->> 'positioning', '')) > 4000
     or length(coalesce(brief_data ->> 'targetAudience', '')) > 4000
     or length(coalesce(brief_data ->> 'usp', '')) > 4000
     or length(coalesce(brief_data ->> 'toneOfVoice', '')) > 1000
     or length(coalesce(brief_data ->> 'visualDirection', '')) > 4000 then
    raise exception 'invalid_client_brand_profile';
  end if;

  update public.clients
     set brand_name = client_data ->> 'brandName',
         industry = nullif(client_data ->> 'industry', ''),
         email = nullif(client_data ->> 'email', ''),
         phone = nullif(client_data ->> 'phone', ''),
         address = nullif(client_data ->> 'address', ''),
         contact_person = nullif(client_data ->> 'contactPerson', '')
   where id = p_client_id and deleted_at is null;
  if not found then
    raise exception 'client_not_found';
  end if;

  insert into public.client_portfolio_profiles(
    client_id, description, services, colors, tagline, website, whatsapp,
    city, province, country, social_accounts, heading_font, body_font,
    typography_notes, visual_direction
  )
  values (
    p_client_id,
    profile_data ->> 'description',
    array(select jsonb_array_elements_text(profile_data -> 'services')),
    array(select jsonb_array_elements_text(profile_data -> 'colors')),
    profile_data ->> 'tagline',
    profile_data ->> 'website',
    profile_data ->> 'whatsapp',
    profile_data ->> 'city',
    profile_data ->> 'province',
    profile_data ->> 'country',
    profile_data -> 'socialAccounts',
    profile_data ->> 'headingFont',
    profile_data ->> 'bodyFont',
    profile_data ->> 'typographyNotes',
    brief_data ->> 'visualDirection'
  )
  on conflict (client_id) do update set
    description = excluded.description,
    services = excluded.services,
    colors = excluded.colors,
    tagline = excluded.tagline,
    website = excluded.website,
    whatsapp = excluded.whatsapp,
    city = excluded.city,
    province = excluded.province,
    country = excluded.country,
    social_accounts = excluded.social_accounts,
    heading_font = excluded.heading_font,
    body_font = excluded.body_font,
    typography_notes = excluded.typography_notes,
    visual_direction = excluded.visual_direction;

  insert into public.client_briefs(
    client_id, created_by, brand_positioning, target_audience, brand_voice,
    differentiation, competitors
  )
  values (
    p_client_id,
    (select auth.uid()),
    brief_data ->> 'positioning',
    brief_data ->> 'targetAudience',
    brief_data ->> 'toneOfVoice',
    brief_data ->> 'usp',
    brief_data -> 'competitors'
  )
  on conflict (client_id) do update set
    brand_positioning = excluded.brand_positioning,
    target_audience = excluded.target_audience,
    brand_voice = excluded.brand_voice,
    differentiation = excluded.differentiation,
    competitors = excluded.competitors;
end
$$;

revoke all on function public.save_client_brand_profile(uuid, jsonb) from public, anon;
grant execute on function public.save_client_brand_profile(uuid, jsonb) to authenticated;
