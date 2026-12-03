create or replace function public.require_active_leader_announcement_audience()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  has_active_target boolean := false;
begin
  if new.publication_status = 'scheduled'
    and old.publication_status is distinct from 'scheduled' then
    if new.target ->> 'scope' = 'all' then
      select exists (
        select 1
        from public.agency_members member
        where member.is_active
          and member.id <> new.author_id
      ) into has_active_target;
    elsif new.target ->> 'scope' = 'teams'
      and jsonb_typeof(new.target -> 'team_ids') = 'array' then
      select exists (
        select 1
        from jsonb_array_elements_text(new.target -> 'team_ids') selected(team_id)
        join public.leader_teams team
          on team.id::text = selected.team_id and team.status = 'active'
        join public.leader_team_memberships membership
          on membership.team_id = team.id
          and membership.status = 'active'
          and membership.ended_at is null
        join public.agency_members member
          on member.id = membership.member_id
          and member.is_active
          and member.id <> new.author_id
      ) into has_active_target;
    elsif new.target ->> 'scope' = 'members'
      and jsonb_typeof(new.target -> 'member_ids') = 'array' then
      select exists (
        select 1
        from jsonb_array_elements_text(new.target -> 'member_ids') selected(member_id)
        join public.agency_members member
          on member.id::text = selected.member_id
          and member.is_active
          and member.id <> new.author_id
      ) into has_active_target;
    end if;

    if not has_active_target then
      raise exception using
        errcode = 'P0001',
        message = 'announcement_no_active_recipients';
    end if;
  elsif new.publication_status = 'published'
    and old.publication_status is distinct from 'published'
    and not exists (
      select 1
      from public.announcement_recipients recipient
      join public.agency_members member
        on member.id = recipient.user_id
        and member.is_active
        and member.id <> new.author_id
      where recipient.announcement_id = new.id
    ) then
    raise exception using
      errcode = 'P0001',
      message = 'announcement_no_active_recipients';
  end if;

  return new;
end;
$$;

alter function public.require_active_leader_announcement_audience() owner to postgres;
revoke all on function public.require_active_leader_announcement_audience()
  from public, anon, authenticated, service_role;

drop trigger if exists announcements_require_active_audience on public.announcements;
create trigger announcements_require_active_audience
  after update of publication_status on public.announcements
  for each row
  execute function public.require_active_leader_announcement_audience();
