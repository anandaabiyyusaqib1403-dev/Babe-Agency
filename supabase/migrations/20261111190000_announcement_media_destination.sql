-- Announcement media and safe destination links.
-- Proposal only: review against the target Staging catalog before applying.
-- This migration keeps media private and does not alter existing RLS policies.

begin;

do $$
begin
  if to_regclass('public.announcements') is null
     or to_regclass('public.push_notification_queue') is null
     or to_regclass('public.leader_audit_logs') is null
     or to_regprocedure('public.leader_announcement_target_allowed(uuid,jsonb)') is null then
    raise exception 'announcement_media_prerequisite_missing'
      using hint = 'Reconcile the Staging Leader Hub and push notification migrations before applying.';
  end if;
  if to_regclass('storage.buckets') is null then
    raise exception 'announcement_media_storage_unavailable';
  end if;
end;
$$;

alter table public.announcements
  add column if not exists image_path text,
  add column if not exists destination_url text,
  add column if not exists cta_label text;

alter table public.push_notification_queue
  add column if not exists image_path text;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.announcements'::regclass and conname='announcements_image_path_format_check') then
    alter table public.announcements add constraint announcements_image_path_format_check
      check (image_path is null or image_path ~ '^[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}\.(jpg|png|webp)$');
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.announcements'::regclass and conname='announcements_destination_url_safe_check') then
    alter table public.announcements add constraint announcements_destination_url_safe_check
      check (destination_url is null or (
        length(destination_url) between 1 and 1000
        and destination_url !~ '[[:cntrl:]]'
        and ((left(destination_url,1)='/' and left(destination_url,2)<>'//')
          or destination_url ~* '^https://[a-z0-9.-]+(:[0-9]{1,5})?([/?#][^[:space:]]*)?$')
      ));
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.announcements'::regclass and conname='announcements_cta_consistency_check') then
    alter table public.announcements add constraint announcements_cta_consistency_check
      check ((destination_url is null and cta_label is null)
        or (destination_url is not null and cta_label is not null and length(trim(cta_label)) between 1 and 50));
  end if;
end;
$$;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('announcement-media','announcement-media',false,5242880,array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

do $$
declare
  bucket_public boolean;
  bucket_limit bigint;
  bucket_types text[];
begin
  select public,file_size_limit,allowed_mime_types into bucket_public,bucket_limit,bucket_types
  from storage.buckets where id='announcement-media';
  if not found or bucket_public is distinct from false
    or (bucket_limit is not null and bucket_limit < 5242880)
    or (bucket_types is not null and not (array['image/jpeg','image/png','image/webp'] <@ bucket_types)) then
    raise exception 'announcement_media_bucket_configuration_incompatible';
  end if;
end;
$$;

create or replace function public.create_leader_announcement_draft_with_media(
  p_title text, p_content text, p_category text, p_priority text, p_target jsonb,
  p_expires_at timestamptz, p_image_path text, p_destination_url text, p_cta_label text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  announcement_id uuid;
begin
  if actor is null then raise exception 'authentication_required'; end if;
  if not public.leader_announcement_target_allowed(actor,p_target) then
    raise exception 'announcement_target_access_required';
  end if;
  if p_title is null or length(trim(p_title)) not between 1 and 200
    or p_content is null or length(trim(p_content)) not between 1 and 12000
    or p_category not in ('general','important','meeting','deadline','project_update','policy','emergency')
    or p_priority not in ('normal','high','urgent')
    or (p_expires_at is not null and p_expires_at <= now())
    or (p_image_path is not null and (p_image_path !~ '^[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}\.(jpg|png|webp)$' or split_part(p_image_path,'/',1) <> actor::text))
    or (p_destination_url is not null and (length(p_destination_url) not between 1 and 1000 or p_destination_url ~ '[[:cntrl:]]'
      or not ((left(p_destination_url,1)='/' and left(p_destination_url,2)<>'//')
        or p_destination_url ~* '^https://[a-z0-9.-]+(:[0-9]{1,5})?([/?#][^[:space:]]*)?$')))
    or ((p_destination_url is null) <> (p_cta_label is null))
    or (p_cta_label is not null and length(trim(p_cta_label)) not between 1 and 50) then
    raise exception 'invalid_announcement';
  end if;
  insert into public.announcements(title,content,category,priority,author_id,publication_status,target,expires_at,image_path,destination_url,cta_label)
  values (trim(p_title),p_content,p_category,p_priority,actor,'draft',p_target,p_expires_at,p_image_path,p_destination_url,nullif(trim(p_cta_label),''))
  returning id into announcement_id;
  insert into public.leader_audit_logs(actor_id,action,resource_type,resource_id,new_values)
  values(actor,'announcement_created','announcement',announcement_id,
    jsonb_build_object('publication_status','draft','target',p_target,'image_attached',p_image_path is not null,'destination_url',p_destination_url));
  return announcement_id;
end;
$$;

alter function public.create_leader_announcement_draft_with_media(text,text,text,text,jsonb,timestamptz,text,text,text) owner to postgres;
revoke all on function public.create_leader_announcement_draft_with_media(text,text,text,text,jsonb,timestamptz,text,text,text) from public,anon,service_role;
grant execute on function public.create_leader_announcement_draft_with_media(text,text,text,text,jsonb,timestamptz,text,text,text) to authenticated;

create or replace function public.update_leader_announcement_draft_with_media(
  p_announcement uuid, p_title text, p_content text, p_category text, p_priority text,
  p_target jsonb, p_expires_at timestamptz, p_image_path text, p_destination_url text, p_cta_label text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  announcement public.announcements%rowtype;
  old_values jsonb;
begin
  if actor is null then raise exception 'authentication_required'; end if;
  select * into announcement from public.announcements where id=p_announcement for update;
  if not found then raise exception 'announcement_not_found'; end if;
  if announcement.publication_status <> 'draft' then raise exception 'announcement_not_editable'; end if;
  if announcement.author_id <> actor and not public.is_leader_hub_super_admin() then raise exception 'announcement_author_required'; end if;
  if not public.leader_announcement_target_allowed(actor,p_target)
    or p_title is null or length(trim(p_title)) not between 1 and 200
    or p_content is null or length(trim(p_content)) not between 1 and 12000
    or p_category not in ('general','important','meeting','deadline','project_update','policy','emergency')
    or p_priority not in ('normal','high','urgent')
    or (p_expires_at is not null and p_expires_at <= now())
    or (p_image_path is not null and (p_image_path !~ '^[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}\.(jpg|png|webp)$'
      or (split_part(p_image_path,'/',1) <> actor::text and p_image_path <> announcement.image_path)))
    or (p_destination_url is not null and (length(p_destination_url) not between 1 and 1000 or p_destination_url ~ '[[:cntrl:]]'
      or not ((left(p_destination_url,1)='/' and left(p_destination_url,2)<>'//')
        or p_destination_url ~* '^https://[a-z0-9.-]+(:[0-9]{1,5})?([/?#][^[:space:]]*)?$')))
    or ((p_destination_url is null) <> (p_cta_label is null))
    or (p_cta_label is not null and length(trim(p_cta_label)) not between 1 and 50) then
    raise exception 'invalid_announcement';
  end if;
  old_values := to_jsonb(announcement);
  update public.announcements set title=trim(p_title),content=p_content,category=p_category,priority=p_priority,
    target=p_target,expires_at=p_expires_at,image_path=p_image_path,destination_url=p_destination_url,
    cta_label=nullif(trim(p_cta_label),''),updated_at=now()
  where id=p_announcement;
  insert into public.leader_audit_logs(actor_id,action,resource_type,resource_id,old_values,new_values)
  values(actor,'announcement_edited','announcement',p_announcement,old_values,
    jsonb_build_object('title',trim(p_title),'publication_status','draft','target',p_target,
      'image_attached',p_image_path is not null,'destination_url',p_destination_url));
end;
$$;

alter function public.update_leader_announcement_draft_with_media(uuid,text,text,text,text,jsonb,timestamptz,text,text,text) owner to postgres;
revoke all on function public.update_leader_announcement_draft_with_media(uuid,text,text,text,text,jsonb,timestamptz,text,text,text) from public,anon,service_role;
grant execute on function public.update_leader_announcement_draft_with_media(uuid,text,text,text,text,jsonb,timestamptz,text,text,text) to authenticated;

create or replace function public.route_announcement_push_to_detail()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare announcement_id uuid;
begin
  if new.category = 'announcement'
    and new.source_key ~ '^announcement:[0-9a-fA-F-]{36}:[0-9a-fA-F-]{36}$' then
    announcement_id := split_part(new.source_key,':',2)::uuid;
    select announcement.image_path into new.image_path
    from public.announcements announcement where announcement.id=announcement_id;
    new.destination_url := '/announcements/' || announcement_id::text;
  end if;
  return new;
end;
$$;

alter function public.route_announcement_push_to_detail() owner to postgres;
revoke all on function public.route_announcement_push_to_detail() from public,anon,authenticated,service_role;
drop trigger if exists announcement_push_detail_route on public.push_notification_queue;
create trigger announcement_push_detail_route
  before insert on public.push_notification_queue
  for each row execute function public.route_announcement_push_to_detail();

commit;
