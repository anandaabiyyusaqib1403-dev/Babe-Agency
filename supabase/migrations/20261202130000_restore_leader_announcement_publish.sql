-- Restore only the publication RPC dependencies missing from Production.
-- Do not apply the broader Leader Hub migrations to a drifted Production schema.
begin;

do $$
begin
  if to_regclass('public.agency_members') is null
    or to_regclass('public.leader_access') is null
    or to_regclass('public.leader_teams') is null
    or to_regclass('public.leader_team_leaders') is null
    or to_regclass('public.leader_team_memberships') is null
    or to_regclass('public.announcements') is null
    or to_regclass('public.announcement_recipients') is null
    or to_regclass('public.announcement_delivery_logs') is null
    or to_regclass('public.leader_audit_logs') is null
    or to_regclass('public.push_notification_queue') is null then
    raise exception 'leader_announcement_publish_prerequisite_missing';
  end if;

  if to_regprocedure('public.enqueue_web_push(text,uuid,text,text,text,text,text)') is null then
    raise exception 'leader_announcement_push_queue_function_missing';
  end if;
end;
$$;

alter table public.announcement_delivery_logs
  add column if not exists push_queue_id uuid;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.announcement_delivery_logs'::regclass
      and conname = 'announcement_delivery_logs_push_queue_id_fkey'
  ) then
    alter table public.announcement_delivery_logs
      add constraint announcement_delivery_logs_push_queue_id_fkey
      foreign key (push_queue_id) references public.push_notification_queue(id)
      on delete set null;
  end if;

  if exists (
    select 1
    from public.announcement_delivery_logs
    where recipient_id is not null
    group by announcement_id, recipient_id, channel
    having count(*) > 1
  ) then
    raise exception 'duplicate_announcement_delivery_logs'
      using hint = 'Resolve existing duplicate delivery records before applying; this migration does not delete or merge data.';
  end if;

  if exists (
    select 1
    from public.announcement_delivery_logs
    where push_queue_id is not null
    group by push_queue_id
    having count(*) > 1
  ) then
    raise exception 'duplicate_announcement_push_queue_logs'
      using hint = 'Resolve existing duplicate queue references before applying; this migration does not delete or merge data.';
  end if;
end;
$$;

create unique index if not exists announcement_delivery_logs_recipient_channel_unique
  on public.announcement_delivery_logs(announcement_id, recipient_id, channel)
  where recipient_id is not null;
create unique index if not exists announcement_delivery_logs_push_queue_unique
  on public.announcement_delivery_logs(push_queue_id)
  where push_queue_id is not null;

create or replace function public.publish_leader_announcement_internal(
  p_announcement uuid,
  p_actor uuid,
  p_worker boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  announcement public.announcements%rowtype;
  publishing_member uuid;
  publishing_role text;
  recipient_count integer;
  queue_id uuid;
  queue_status text;
  v_source_key text;
  recipient_item record;
begin
  if p_worker then
    if p_actor is not null then
      raise exception 'invalid_worker_actor';
    end if;
  elsif p_actor is null or p_actor is distinct from auth.uid() then
    raise exception 'authentication_required';
  end if;

  select * into announcement
  from public.announcements
  where id = p_announcement
  for update;

  if not found then
    raise exception 'announcement_not_found';
  end if;

  if announcement.publication_status = 'published' then
    return jsonb_build_object(
      'status', 'already_published',
      'announcement_id', announcement.id
    );
  end if;

  if announcement.publication_status not in ('draft', 'scheduled') then
    raise exception 'announcement_not_publishable';
  end if;

  if announcement.expires_at is not null and announcement.expires_at <= now() then
    if p_worker then
      update public.announcements
      set publication_status = 'expired'
      where id = announcement.id;
      return jsonb_build_object('status', 'expired', 'announcement_id', announcement.id);
    end if;
    raise exception 'announcement_already_expired';
  end if;

  if p_worker then
    if announcement.publication_status <> 'scheduled'
      or announcement.scheduled_at is null
      or announcement.scheduled_at > now() then
      raise exception 'announcement_not_due';
    end if;
    publishing_member := announcement.author_id;
  else
    publishing_member := p_actor;
    if announcement.publication_status = 'scheduled'
      and announcement.scheduled_at is not null
      and announcement.scheduled_at > now() then
      raise exception 'announcement_not_due';
    end if;
  end if;

  select access.access_role into publishing_role
  from public.agency_members member
  join public.leader_access access on access.member_id = member.id
  where member.id = publishing_member
    and member.is_active;

  if publishing_role is null then
    raise exception 'leader_hub_access_required';
  end if;

  if not p_worker
    and publishing_role <> 'super_admin'
    and announcement.author_id <> publishing_member then
    raise exception 'announcement_author_required';
  end if;

  if announcement.target ->> 'scope' = 'all' then
    if publishing_role <> 'super_admin' then
      raise exception 'super_admin_required_for_workspace_announcement';
    end if;
  elsif announcement.target ->> 'scope' = 'teams' then
    if jsonb_typeof(announcement.target -> 'team_ids') is distinct from 'array' then
      raise exception 'invalid_announcement_target';
    end if;
    if jsonb_array_length(announcement.target -> 'team_ids') = 0 then
      raise exception 'invalid_announcement_target';
    end if;

    if exists (
      select 1
      from jsonb_array_elements_text(announcement.target -> 'team_ids') team_id(value)
      where not exists (
        select 1 from public.leader_teams team
        where team.id = team_id.value::uuid
          and team.status = 'active'
          and (
            publishing_role = 'super_admin'
            or exists (
              select 1 from public.leader_team_leaders assignment
              where assignment.team_id = team.id
                and assignment.member_id = publishing_member
            )
          )
      )
    ) then
      raise exception 'announcement_team_access_required';
    end if;
  elsif announcement.target ->> 'scope' = 'members' then
    if jsonb_typeof(announcement.target -> 'member_ids') is distinct from 'array' then
      raise exception 'invalid_announcement_target';
    end if;
    if jsonb_array_length(announcement.target -> 'member_ids') = 0 then
      raise exception 'invalid_announcement_target';
    end if;

    if exists (
      select 1
      from jsonb_array_elements_text(announcement.target -> 'member_ids') member_id(value)
      where not exists (
        select 1
        from public.agency_members member
        where member.id = member_id.value::uuid
          and member.is_active
          and (
            publishing_role = 'super_admin'
            or exists (
              select 1
              from public.leader_team_memberships membership
              join public.leader_team_leaders assignment
                on assignment.team_id = membership.team_id
               and assignment.member_id = publishing_member
              where membership.member_id = member.id
                and membership.status = 'active'
                and membership.ended_at is null
            )
          )
      )
    ) then
      raise exception 'announcement_member_scope_required';
    end if;
  else
    raise exception 'invalid_announcement_target';
  end if;

  if announcement.target ->> 'scope' = 'all' then
    insert into public.announcement_recipients(announcement_id, user_id)
    select announcement.id, member.id
    from public.agency_members member
    where member.is_active
      and member.id <> announcement.author_id
    on conflict (announcement_id, user_id) do nothing;
  elsif announcement.target ->> 'scope' = 'teams' then
    insert into public.announcement_recipients(announcement_id, user_id)
    select distinct announcement.id, membership.member_id
    from public.leader_team_memberships membership
    join jsonb_array_elements_text(announcement.target -> 'team_ids') team_id(value)
      on membership.team_id = team_id.value::uuid
    join public.agency_members active_member
      on active_member.id = membership.member_id
     and active_member.is_active
    where membership.status = 'active'
      and membership.ended_at is null
    on conflict (announcement_id, user_id) do nothing;
  else
    insert into public.announcement_recipients(announcement_id, user_id)
    select announcement.id, member.id
    from public.agency_members member
    join jsonb_array_elements_text(announcement.target -> 'member_ids') member_id(value)
      on member.id = member_id.value::uuid
    where member.is_active
    on conflict (announcement_id, user_id) do nothing;
  end if;

  select count(*) into recipient_count
  from public.announcement_recipients
  where announcement_id = announcement.id;

  update public.announcements
  set publication_status = 'published',
      published_at = coalesce(published_at, now()),
      scheduled_at = null
  where id = announcement.id;

  insert into public.announcement_delivery_logs(
    announcement_id, recipient_id, channel, delivery_status
  )
  select announcement.id, recipient_row.id, 'in_app', 'delivered'
  from public.announcement_recipients recipient_row
  where recipient_row.announcement_id = announcement.id
  on conflict (announcement_id, recipient_id, channel)
    where recipient_id is not null do nothing;

  insert into public.announcement_delivery_logs(
    announcement_id, recipient_id, channel, delivery_status
  )
  select announcement.id, recipient_row.id, 'web_push', 'pending'
  from public.announcement_recipients recipient_row
  where recipient_row.announcement_id = announcement.id
  on conflict (announcement_id, recipient_id, channel)
    where recipient_id is not null do nothing;

  for recipient_item in
    select recipient_row.id, recipient_row.user_id
    from public.announcement_recipients recipient_row
    where recipient_row.announcement_id = announcement.id
  loop
    v_source_key := 'announcement:' || announcement.id::text || ':' || recipient_item.user_id::text;

    perform public.enqueue_web_push(
      v_source_key,
      recipient_item.user_id,
      'announcement',
      case when announcement.priority in ('high', 'urgent') then 'high' else 'normal' end,
      left(announcement.title, 120),
      left(regexp_replace(announcement.content, '\s+', ' ', 'g'), 240),
      '/leader/announcements'
    );

    select queue.id, queue.status into queue_id, queue_status
    from public.push_notification_queue queue
    where queue.source_key = v_source_key;

    if not found then
      update public.announcement_delivery_logs
      set delivery_status = 'skipped',
          push_queue_id = null
      where announcement_id = announcement.id
        and recipient_id = recipient_item.id
        and channel = 'web_push';
    else
      update public.announcement_delivery_logs
      set push_queue_id = queue_id,
          delivery_status = case queue_status
            when 'sending' then 'processing'
            when 'delivered' then 'delivered'
            when 'cancelled' then 'skipped'
            when 'failed' then 'failed'
            else 'pending'
          end
      where announcement_id = announcement.id
        and recipient_id = recipient_item.id
        and channel = 'web_push';
    end if;
  end loop;

  insert into public.leader_audit_logs(
    actor_id, action, resource_type, resource_id, new_values, metadata
  )
  values (
    case when p_worker then null else publishing_member end,
    'announcement_published',
    'announcement',
    announcement.id,
    jsonb_build_object('publication_status', 'published'),
    jsonb_build_object(
      'publisher', case when p_worker then 'service_worker' else 'leader_hub_user' end,
      'author_id', announcement.author_id,
      'recipients', recipient_count
    )
  );

  return jsonb_build_object(
    'status', 'published',
    'announcement_id', announcement.id,
    'recipients', recipient_count
  );
end;
$$;

alter function public.publish_leader_announcement_internal(uuid, uuid, boolean) owner to postgres;
revoke all on function public.publish_leader_announcement_internal(uuid, uuid, boolean)
  from public, anon, authenticated, service_role;

create or replace function public.sync_leader_announcement_delivery_log()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.announcement_delivery_logs
  set delivery_status = case new.status
        when 'sending' then 'processing'
        when 'delivered' then 'delivered'
        when 'cancelled' then 'skipped'
        when 'failed' then 'failed'
        else 'pending'
      end
  where push_queue_id = new.id
    and channel = 'web_push';

  return new;
end;
$$;

alter function public.sync_leader_announcement_delivery_log() owner to postgres;
revoke all on function public.sync_leader_announcement_delivery_log()
  from public, anon, authenticated, service_role;

drop trigger if exists push_queue_sync_leader_announcement_delivery
  on public.push_notification_queue;
create trigger push_queue_sync_leader_announcement_delivery
  after update of status on public.push_notification_queue
  for each row
  when (old.status is distinct from new.status)
  execute function public.sync_leader_announcement_delivery_log();

commit;
