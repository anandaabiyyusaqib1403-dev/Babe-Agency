-- Private profile photos are readable by active workspace members and
-- writable only under the authenticated member's own storage folder.
alter table public.agency_members
  add column if not exists avatar_path text not null default '';

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('profile-photos', 'profile-photos', false, 5242880, array['image/jpeg'])
on conflict (id) do update set
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg'];

drop policy if exists member_profile_photos_read on storage.objects;
create policy member_profile_photos_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'profile-photos'
    and exists (
      select 1 from public.agency_members viewer
      where viewer.id = (select auth.uid()) and viewer.is_active
    )
    and exists (
      select 1 from public.agency_members subject
      where subject.avatar_path = name and subject.is_active
    )
  );

drop policy if exists member_profile_photos_insert_own on storage.objects;
create policy member_profile_photos_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'profile-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and name ~ ('^' || (select auth.uid())::text || '/avatar-[a-f0-9-]+\.jpg$')
    and exists (select 1 from public.agency_members m where m.id = (select auth.uid()) and m.is_active)
  );

drop policy if exists member_profile_photos_update_own on storage.objects;
create policy member_profile_photos_update_own on storage.objects
  for update to authenticated
  using (
    bucket_id = 'profile-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (select 1 from public.agency_members m where m.id = (select auth.uid()) and m.is_active)
  )
  with check (
    bucket_id = 'profile-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and name ~ ('^' || (select auth.uid())::text || '/avatar-[a-f0-9-]+\.jpg$')
  );

drop policy if exists member_profile_photos_delete_own on storage.objects;
create policy member_profile_photos_delete_own on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'profile-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (select 1 from public.agency_members m where m.id = (select auth.uid()) and m.is_active)
  );

create or replace function public.update_own_agency_member_avatar(p_avatar_path text)
returns void language plpgsql security definer set search_path=''
as $$
begin
  if auth.uid() is null or not public.is_active_agency_member() then
    raise exception 'active_agency_member_required';
  end if;
  if p_avatar_path is not null and p_avatar_path <> ''
    and p_avatar_path !~ ('^' || (select auth.uid())::text || '/avatar-[a-f0-9-]+\.jpg$') then
    raise exception 'invalid_profile_photo_path';
  end if;
  update public.agency_members set avatar_path = coalesce(p_avatar_path, '') where id = (select auth.uid());
end;
$$;
revoke all on function public.update_own_agency_member_avatar(text) from public, anon;
grant execute on function public.update_own_agency_member_avatar(text) to authenticated;
