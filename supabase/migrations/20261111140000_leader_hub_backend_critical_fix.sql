-- Leader Hub backend hardening.
-- Apply only after a read-only staging catalog/ledger comparison and explicit approval.
-- Rollback: restore prior function/policy definitions from the approved staging snapshot;
-- drop only the objects introduced here after confirming no dependent callers/data. Do not
-- delete delivery rows or drop RLS as part of rollback.
do $$
begin
  if to_regclass('public.agency_members') is null
    or to_regclass('public.leader_access') is null
    or to_regclass('public.leader_teams') is null
    or to_regclass('public.leader_team_leaders') is null
    or to_regclass('public.leader_team_memberships') is null
    or to_regclass('public.leader_team_member_history') is null
    or to_regclass('public.announcements') is null
    or to_regclass('public.announcement_recipients') is null
    or to_regclass('public.announcement_delivery_logs') is null
    or to_regclass('public.leader_audit_logs') is null
    or to_regclass('public.push_notification_queue') is null then
    raise exception 'leader_hub_remediation_prerequisite_missing'
      using hint = 'Verify the staging project and reconcile the existing Leader Hub and Web Push migrations before applying this migration.';
  end if;

  if to_regprocedure('public.enqueue_web_push(text,uuid,text,text,text,text,text)') is null then
    raise exception 'leader_hub_notification_engine_missing'
      using hint = 'The existing enqueue_web_push function is required; this migration does not create a second notification system.';
  end if;

  if exists (
    select 1
    from pg_policies policy
    where policy.schemaname = 'public'
      and (
        (policy.tablename = 'announcements'
          and policy.policyname not in ('announcements_leader_read', 'announcements_recipient_read'))
        or (policy.tablename = 'announcement_recipients'
          and policy.policyname <> 'announcement_recipients_read')
        or (policy.tablename = 'announcement_delivery_logs'
          and policy.policyname <> 'announcement_delivery_read')
      )
      and policy.cmd in ('SELECT', 'ALL')
  ) then
    raise exception 'unexpected_leader_announcement_read_policy'
      using hint = 'Review the complete staging policy catalog before replacing announcement read policies.';
  end if;

  if exists (
    select 1
    from public.announcement_delivery_logs
    where recipient_id is not null
    group by announcement_id, recipient_id, channel
    having count(*) > 1
  ) then
    raise exception 'duplicate_announcement_delivery_logs'
      using hint = 'Review existing duplicate delivery records before applying; this migration does not delete or merge data.';
  end if;
end;
$$;

begin;

alter table public.announcement_delivery_logs
  add column if not exists push_queue_id uuid;

revoke insert, update, delete
  on public.announcements,
     public.announcement_recipients,
     public.announcement_delivery_logs,
     public.leader_team_memberships,
     public.leader_team_member_history,
     public.leader_audit_logs,
     public.push_notification_queue
  from public, anon, authenticated;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.announcement_delivery_logs'::regclass
      and conname = 'announcement_delivery_logs_push_queue_id_fkey'
  ) then
    alter table public.announcement_delivery_logs
      add constraint announcement_delivery_logs_push_queue_id_fkey
      foreign key (push_queue_id) references public.push_notification_queue(id)
      on delete set null;
  end if;
end;
$$;

create unique index if not exists announcement_delivery_logs_recipient_channel_unique
  on public.announcement_delivery_logs(announcement_id, recipient_id, channel)
  where recipient_id is not null;
create unique index if not exists announcement_delivery_logs_push_queue_unique
  on public.announcement_delivery_logs(push_queue_id)
  where push_queue_id is not null;

create or replace function public.can_read_leader_announcement(p_announcement_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.announcements a
    join public.agency_members actor
      on actor.id = (select auth.uid())
     and actor.is_active
    where a.id = p_announcement_id
      and (
        exists (
          select 1
          from public.leader_access access
          where access.member_id = actor.id
            and access.access_role = 'super_admin'
        )
        or (
          a.publication_status in ('published', 'expired')
          and (
            exists (
              select 1
              from public.announcement_recipients recipient
              where recipient.announcement_id = a.id
                and recipient.user_id = actor.id
            )
            or a.target ->> 'scope' = 'all'
            or (
              a.target ->> 'scope' = 'members'
              and case
                when jsonb_typeof(a.target -> 'member_ids') = 'array'
                  then (a.target -> 'member_ids') ? actor.id::text
                else false
              end
            )
            or (
              a.target ->> 'scope' = 'teams'
              and case
                when jsonb_typeof(a.target -> 'team_ids') = 'array'
                  then exists (
                    select 1
                    from jsonb_array_elements_text(a.target -> 'team_ids') team_id(value)
                    where exists (
                      select 1
                      from public.leader_team_memberships membership
                      where membership.team_id = team_id.value::uuid
                        and membership.member_id = actor.id
                        and membership.status = 'active'
                        and membership.ended_at is null
                    )
                    or exists (
                      select 1
                      from public.leader_access leader_access
                      join public.leader_team_leaders assignment
                        on assignment.member_id = leader_access.member_id
                      where leader_access.member_id = actor.id
                        and leader_access.access_role = 'leader'
                        and assignment.team_id = team_id.value::uuid
                    )
                  )
                else false
              end
            )
          )
        )
      )
  );
$$;

revoke all on function public.can_read_leader_announcement(uuid) from public, anon;
grant execute on function public.can_read_leader_announcement(uuid) to authenticated;

drop policy if exists announcements_leader_read on public.announcements;
drop policy if exists announcements_recipient_read on public.announcements;
create policy announcements_scoped_read on public.announcements
  for select to authenticated
  using ((select public.can_read_leader_announcement(announcements.id)));

drop policy if exists announcement_recipients_read on public.announcement_recipients;
create policy announcement_recipients_scoped_read on public.announcement_recipients
  for select to authenticated
  using ((select public.can_read_leader_announcement(announcement_id)));

drop policy if exists announcement_delivery_read on public.announcement_delivery_logs;
create policy announcement_delivery_scoped_read on public.announcement_delivery_logs
  for select to authenticated
  using ((select public.can_read_leader_announcement(announcement_id)));

create or replace function public.save_leader_team_membership(
  p_team uuid,
  p_member uuid,
  p_position text,
  p_department text,
  p_responsibilities text,
  p_status text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  actor_role text;
  row_id uuid;
  old_row jsonb;
  new_row jsonb;
  action_name text;
begin
  if actor is null then
    raise exception 'authentication_required';
  end if;

  select access.access_role into actor_role
  from public.agency_members member
  join public.leader_access access on access.member_id = member.id
  where member.id = actor
    and member.is_active;

  if actor_role is null then
    raise exception 'leader_hub_access_required';
  end if;

  if not exists (
    select 1 from public.leader_teams team
    where team.id = p_team
      and team.status = 'active'
      and (
        actor_role = 'super_admin'
        or exists (
          select 1 from public.leader_team_leaders assignment
          where assignment.team_id = team.id
            and assignment.member_id = actor
        )
      )
  ) then
    raise exception 'leader_team_access_required';
  end if;

  if p_member is null
    or p_status is null
    or p_status not in ('active', 'inactive', 'on_leave')
    or length(coalesce(p_position, '')) > 120
    or length(coalesce(p_department, '')) > 120
    or length(coalesce(p_responsibilities, '')) > 2000 then
    raise exception 'invalid_team_membership';
  end if;

  if not exists (
    select 1 from public.agency_members member
    where member.id = p_member
      and member.is_active
  ) then
    raise exception 'active_agency_member_required';
  end if;

  select membership.id, to_jsonb(membership)
    into row_id, old_row
  from public.leader_team_memberships membership
  where membership.team_id = p_team
    and membership.member_id = p_member
    and membership.ended_at is null
  for update;

  if row_id is null then
    insert into public.leader_team_memberships(
      team_id, member_id, position, department, responsibilities, status, created_by
    )
    values (
      p_team, p_member, coalesce(p_position, ''), coalesce(p_department, ''),
      coalesce(p_responsibilities, ''), p_status, actor
    )
    returning id into row_id;
    action_name := 'added';
  else
    update public.leader_team_memberships
    set position = coalesce(p_position, ''),
        department = coalesce(p_department, ''),
        responsibilities = coalesce(p_responsibilities, ''),
        status = p_status
    where id = row_id;
    action_name := case
      when old_row ->> 'status' is distinct from p_status then 'status_changed'
      else 'updated'
    end;
  end if;

  select to_jsonb(membership) into new_row
  from public.leader_team_memberships membership
  where membership.id = row_id;

  insert into public.leader_team_member_history(
    team_id, member_id, action_type, old_values, new_values, changed_by
  )
  values (p_team, p_member, action_name, old_row, new_row, actor);

  insert into public.leader_audit_logs(
    actor_id, action, resource_type, resource_id, team_id, old_values, new_values
  )
  values (
    actor, 'team_membership_saved', 'team_membership', row_id,
    p_team, old_row, new_row
  );

  return row_id;
end;
$$;

revoke all on function public.save_leader_team_membership(uuid, uuid, text, text, text, text)
  from public, anon, service_role;
grant execute on function public.save_leader_team_membership(uuid, uuid, text, text, text, text)
  to authenticated;

create or replace function public.mark_leader_announcement_read(p_announcement uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  seen timestamptz;
begin
  if actor is null then
    raise exception 'authentication_required';
  end if;

  if not exists (
    select 1 from public.agency_members member
    where member.id = actor
      and member.is_active
  ) then
    raise exception 'active_agency_member_required';
  end if;

  update public.announcement_recipients recipient
  set read_at = coalesce(recipient.read_at, now())
  from public.announcements announcement
  where recipient.announcement_id = p_announcement
    and recipient.user_id = actor
    and announcement.id = recipient.announcement_id
    and announcement.publication_status in ('published', 'expired')
  returning recipient.read_at into seen;

  if seen is null then
    raise exception 'announcement_recipient_required';
  end if;

  return seen;
end;
$$;

revoke all on function public.mark_leader_announcement_read(uuid) from public, anon, service_role;
grant execute on function public.mark_leader_announcement_read(uuid) to authenticated;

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

revoke all on function public.publish_leader_announcement_internal(uuid, uuid, boolean)
  from public, anon, authenticated, service_role;

create or replace function public.publish_leader_announcement(p_announcement uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if auth.uid() is null then
    raise exception 'authentication_required';
  end if;

  result := public.publish_leader_announcement_internal(p_announcement, auth.uid(), false);
  return result;
end;
$$;

revoke all on function public.publish_leader_announcement(uuid) from public, anon, service_role;
grant execute on function public.publish_leader_announcement(uuid) to authenticated;

create or replace function public.publish_due_leader_announcements(p_limit integer default 50)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  item uuid;
  result jsonb;
  processed integer := 0;
  error_code text;
begin
  update public.announcements
  set publication_status = 'expired'
  where publication_status in ('published', 'scheduled')
    and expires_at <= now();

  for item in
    select announcement.id
    from public.announcements announcement
    where announcement.publication_status = 'scheduled'
      and announcement.scheduled_at <= now()
      and (announcement.expires_at is null or announcement.expires_at > now())
    order by announcement.scheduled_at, announcement.id
    for update skip locked
    limit greatest(1, least(coalesce(p_limit, 50), 200))
  loop
    begin
      result := public.publish_leader_announcement_internal(item, null, true);
      if result ->> 'status' in ('published', 'already_published', 'expired') then
        processed := processed + 1;
      end if;
    exception when others then
      get stacked diagnostics error_code = returned_sqlstate;
      insert into public.leader_audit_logs(
        actor_id, action, resource_type, resource_id, metadata
      )
      values (
        null, 'scheduled_announcement_publish_failed', 'announcement', item,
        jsonb_build_object('sqlstate', error_code, 'publisher', 'service_worker')
      );
    end;
  end loop;

  return processed;
end;
$$;

revoke all on function public.publish_due_leader_announcements(integer)
  from public, anon, authenticated;
grant execute on function public.publish_due_leader_announcements(integer) to service_role;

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
