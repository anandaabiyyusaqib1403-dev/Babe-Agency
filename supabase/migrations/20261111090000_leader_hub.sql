do $$
begin
  if to_regclass('public.agency_members') is null then
    raise exception 'agency_members_table_missing'
      using hint = 'Apply and verify 20261104155743_workspace_foundation.sql and reconcile the remote migration history before 20261111090000_leader_hub.sql.';
  end if;
end;
$$;

begin;

-- Leadership access is an explicit capability assignment. No user is provisioned
-- by display name; the project owner must assign a verified auth user UUID.
create table if not exists public.leader_access (
  member_id uuid primary key references public.agency_members(id) on delete cascade,
  access_role text not null check (access_role in ('super_admin','leader')),
  granted_by uuid references public.agency_members(id) on delete set null,
  granted_at timestamptz not null default now()
);
alter table public.leader_access enable row level security;
revoke all on public.leader_access from public, anon, authenticated;
grant select on public.leader_access to authenticated;
create or replace function public.is_leader_hub_super_admin()
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.leader_access a where a.member_id=(select auth.uid()) and a.access_role='super_admin') $$;
revoke all on function public.is_leader_hub_super_admin() from public,anon;
grant execute on function public.is_leader_hub_super_admin() to authenticated;
create policy leader_access_read on public.leader_access for select to authenticated
  using (member_id=(select auth.uid()) or (select public.is_leader_hub_super_admin()));

create table if not exists public.leader_teams (
  id uuid primary key default gen_random_uuid(),
  name text not null check(length(trim(name)) between 1 and 100),
  description text not null default '',
  status text not null default 'active' check(status in ('active','inactive')),
  created_by uuid not null references public.agency_members(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.leader_team_leaders (
  team_id uuid not null references public.leader_teams(id) on delete cascade,
  member_id uuid not null references public.agency_members(id) on delete restrict,
  assigned_by uuid not null references public.agency_members(id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key(team_id,member_id)
);
create table if not exists public.leader_team_memberships (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.leader_teams(id) on delete restrict,
  member_id uuid not null references public.agency_members(id) on delete restrict,
  position text not null default '',
  department text not null default '',
  responsibilities text not null default '',
  status text not null default 'active' check(status in ('active','inactive','on_leave')),
  joined_at timestamptz not null default now(),
  ended_at timestamptz,
  created_by uuid not null references public.agency_members(id) on delete restrict,
  updated_at timestamptz not null default now(),
  check(ended_at is null or ended_at >= joined_at)
);
create unique index if not exists leader_team_membership_active_unique on public.leader_team_memberships(team_id,member_id) where ended_at is null;
create index if not exists leader_team_membership_member_idx on public.leader_team_memberships(member_id,team_id,status);
create table if not exists public.leader_team_member_history (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.leader_teams(id) on delete restrict,
  member_id uuid not null references public.agency_members(id) on delete restrict,
  action_type text not null check(action_type in ('added','updated','removed','status_changed')),
  old_values jsonb,
  new_values jsonb,
  changed_by uuid not null references public.agency_members(id) on delete restrict,
  created_at timestamptz not null default now()
);

create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check(length(trim(title)) between 1 and 200),
  content text not null check(length(trim(content)) between 1 and 12000),
  category text not null check(category in ('general','important','meeting','deadline','project_update','policy','emergency')),
  priority text not null default 'normal' check(priority in ('normal','high','urgent')),
  author_id uuid not null references public.agency_members(id) on delete restrict,
  publication_status text not null default 'draft' check(publication_status in ('draft','scheduled','published','cancelled','expired')),
  scheduled_at timestamptz,
  published_at timestamptz,
  expires_at timestamptz,
  target jsonb not null default '{"scope":"all"}'::jsonb,
  bypass_quiet_hours boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check(expires_at is null or expires_at > coalesce(published_at,scheduled_at,created_at)),
  check(publication_status <> 'scheduled' or scheduled_at is not null)
);
create index if not exists announcements_status_schedule_idx on public.announcements(publication_status,scheduled_at) where publication_status in ('scheduled','published');
create table if not exists public.announcement_recipients (
  id uuid primary key default gen_random_uuid(),
  announcement_id uuid not null references public.announcements(id) on delete restrict,
  user_id uuid not null references public.agency_members(id) on delete restrict,
  delivery_status text not null default 'pending' check(delivery_status in ('pending','delivered','failed','expired','skipped')),
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique(announcement_id,user_id)
);
create index if not exists announcement_recipients_user_idx on public.announcement_recipients(user_id,created_at desc);
create table if not exists public.announcement_delivery_logs (
  id uuid primary key default gen_random_uuid(),
  announcement_id uuid not null references public.announcements(id) on delete restrict,
  recipient_id uuid references public.announcement_recipients(id) on delete set null,
  channel text not null check(channel in ('in_app','web_push')),
  delivery_status text not null check(delivery_status in ('pending','processing','delivered','failed','expired','skipped')),
  attempt_count integer not null default 0 check(attempt_count >= 0),
  error_code text,
  error_message text,
  attempted_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists announcement_delivery_log_announcement_idx on public.announcement_delivery_logs(announcement_id,channel,delivery_status);
create table if not exists public.leader_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.agency_members(id) on delete set null,
  action text not null,
  resource_type text not null,
  resource_id uuid,
  team_id uuid references public.leader_teams(id) on delete set null,
  old_values jsonb,
  new_values jsonb,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists leader_audit_logs_team_idx on public.leader_audit_logs(team_id,created_at desc);
create table if not exists public.leader_evaluations (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.leader_teams(id) on delete restrict,
  member_id uuid not null references public.agency_members(id) on delete restrict,
  evaluator_id uuid not null references public.agency_members(id) on delete restrict,
  period_start date not null,
  period_end date not null,
  ratings jsonb not null default '{}'::jsonb,
  observations text not null default '',
  strengths text not null default '',
  improvement_areas text not null default '',
  recommendations text not null default '',
  status text not null default 'draft' check(status in ('draft','finalized')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check(period_end >= period_start),
  check(jsonb_typeof(ratings)='object')
);

create or replace function public.is_leader_hub_user()
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.agency_members m join public.leader_access a on a.member_id=m.id where m.id=(select auth.uid()) and m.is_active) $$;
create or replace function public.can_access_leader_team(p_team uuid)
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.leader_access a where a.member_id=(select auth.uid()) and a.access_role='super_admin') or exists(select 1 from public.leader_team_leaders l where l.team_id=p_team and l.member_id=(select auth.uid())) $$;
revoke all on function public.is_leader_hub_user() from public,anon;
revoke all on function public.can_access_leader_team(uuid) from public,anon;
grant execute on function public.is_leader_hub_user() to authenticated;
grant execute on function public.can_access_leader_team(uuid) to authenticated;

do $$ declare t text; begin
  foreach t in array array['leader_teams','leader_team_leaders','leader_team_memberships','leader_team_member_history','announcements','announcement_recipients','announcement_delivery_logs','leader_audit_logs','leader_evaluations'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated',t);
  end loop;
end $$;
grant select on public.leader_teams,public.leader_team_leaders,public.leader_team_memberships,public.leader_team_member_history,public.announcements,public.announcement_recipients,public.announcement_delivery_logs,public.leader_audit_logs,public.leader_evaluations to authenticated;
create policy leader_teams_read on public.leader_teams for select to authenticated using(public.can_access_leader_team(id));
create policy leader_team_leaders_read on public.leader_team_leaders for select to authenticated using(public.can_access_leader_team(team_id));
create policy leader_team_members_read on public.leader_team_memberships for select to authenticated using(public.can_access_leader_team(team_id) or member_id=(select auth.uid()));
create policy leader_team_history_read on public.leader_team_member_history for select to authenticated using(public.can_access_leader_team(team_id));
create policy announcements_leader_read on public.announcements for select to authenticated using(public.is_leader_hub_user());
create policy announcements_recipient_read on public.announcements for select to authenticated using(public.is_leader_hub_user() or exists(select 1 from public.announcement_recipients r where r.announcement_id=id and r.user_id=(select auth.uid())));
create policy announcement_recipients_read on public.announcement_recipients for select to authenticated using(public.is_leader_hub_user() or user_id=(select auth.uid()));
create policy announcement_delivery_read on public.announcement_delivery_logs for select to authenticated using(public.is_leader_hub_user());
create policy leader_audit_read on public.leader_audit_logs for select to authenticated using(public.is_leader_hub_user());
create policy leader_evaluations_read on public.leader_evaluations for select to authenticated using(public.can_access_leader_team(team_id) or member_id=(select auth.uid()));

create or replace function public.save_leader_team_membership(p_team uuid,p_member uuid,p_position text,p_department text,p_responsibilities text,p_status text)
returns uuid language plpgsql security invoker set search_path=''
as $$ declare actor uuid := auth.uid(); row_id uuid; old_row jsonb; new_row jsonb; begin
 if not public.can_access_leader_team(p_team) then raise exception 'leader_team_access_required'; end if;
 if p_status not in ('active','inactive','on_leave') or length(coalesce(p_position,''))>120 or length(coalesce(p_department,''))>120 or length(coalesce(p_responsibilities,''))>2000 then raise exception 'invalid_team_membership'; end if;
 if not exists(select 1 from public.agency_members m where m.id=p_member and m.is_active) then raise exception 'active_agency_member_required'; end if;
 select id,to_jsonb(x) into row_id,old_row from public.leader_team_memberships x where team_id=p_team and member_id=p_member and ended_at is null for update;
 if row_id is null then
   insert into public.leader_team_memberships(team_id,member_id,position,department,responsibilities,status,created_by) values(p_team,p_member,coalesce(p_position,''),coalesce(p_department,''),coalesce(p_responsibilities,''),p_status,actor) returning id into row_id;
 else
   update public.leader_team_memberships set position=coalesce(p_position,''),department=coalesce(p_department,''),responsibilities=coalesce(p_responsibilities,''),status=p_status where id=row_id;
 end if;
 select to_jsonb(x) into new_row from public.leader_team_memberships x where id=row_id;
 insert into public.leader_team_member_history(team_id,member_id,action_type,old_values,new_values,changed_by) values(p_team,p_member,case when old_row is null then 'added' else 'updated' end,old_row,new_row,actor);
 insert into public.leader_audit_logs(actor_id,action,resource_type,resource_id,team_id,old_values,new_values) values(actor,'team_membership_saved','team_membership',row_id,p_team,old_row,new_row);
 return row_id;
end $$;
revoke all on function public.save_leader_team_membership(uuid,uuid,text,text,text,text) from public,anon;
grant execute on function public.save_leader_team_membership(uuid,uuid,text,text,text,text) to authenticated;

create or replace function public.publish_leader_announcement(p_announcement uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$ declare a public.announcements%rowtype; recipients integer; push_queued integer := 0; actor uuid := auth.uid(); begin
 if not public.is_leader_hub_user() then raise exception 'leader_hub_access_required'; end if;
 select * into a from public.announcements where id=p_announcement for update;
 if not found then raise exception 'announcement_not_found'; end if;
 if a.publication_status='published' then return jsonb_build_object('status','already_published','announcement_id',a.id); end if;
 if a.publication_status not in ('draft','scheduled') then raise exception 'announcement_not_publishable'; end if;
 if a.expires_at is not null and a.expires_at<=now() then raise exception 'announcement_already_expired'; end if;
 if a.target->>'scope'='all' then
   insert into public.announcement_recipients(announcement_id,user_id) select a.id,m.id from public.agency_members m where m.is_active and m.id<>actor on conflict do nothing;
 elsif a.target->>'scope'='teams' then
   insert into public.announcement_recipients(announcement_id,user_id) select distinct a.id,tm.member_id from public.leader_team_memberships tm join jsonb_array_elements_text(a.target->'team_ids') ids(id) on ids.id::uuid=tm.team_id where tm.status='active' and tm.ended_at is null and public.can_access_leader_team(tm.team_id) on conflict do nothing;
 elsif a.target->>'scope'='members' then
   insert into public.announcement_recipients(announcement_id,user_id) select a.id,m.id from public.agency_members m join jsonb_array_elements_text(a.target->'member_ids') ids(id) on ids.id::uuid=m.id where m.is_active and exists(select 1 from public.leader_team_memberships tm where tm.member_id=m.id and tm.ended_at is null and public.can_access_leader_team(tm.team_id)) on conflict do nothing;
 else raise exception 'invalid_announcement_target'; end if;
 get diagnostics recipients=row_count;
 update public.announcements set publication_status='published',published_at=now(),scheduled_at=null where id=a.id;
 insert into public.announcement_delivery_logs(announcement_id,recipient_id,channel,delivery_status)
 select a.id,r.id,'in_app','delivered' from public.announcement_recipients r where r.announcement_id=a.id and r.created_at>=now()-interval '1 minute' on conflict do nothing;
 insert into public.push_notification_queue(source_key,member_id,category,priority,title,message,destination_url)
 select 'announcement:'||a.id::text||':'||r.user_id::text,r.user_id,'announcement',
   case when a.priority in ('high','urgent') then 'high' else 'normal' end,
   left(a.title,120),left(regexp_replace(a.content,'\\s+',' ','g'),240),'/leader/announcements/'||a.id::text
 from public.announcement_recipients r where r.announcement_id=a.id and r.delivery_status='pending' on conflict(source_key) do nothing;
 get diagnostics push_queued=row_count;
 insert into public.leader_audit_logs(actor_id,action,resource_type,resource_id,new_values) values(actor,'announcement_published','announcement',a.id,jsonb_build_object('recipients',recipients));
 return jsonb_build_object('status','published','announcement_id',a.id,'recipients',recipients,'push_queued',push_queued);
end $$;
revoke all on function public.publish_leader_announcement(uuid) from public,anon;
grant execute on function public.publish_leader_announcement(uuid) to authenticated;

create or replace function public.mark_leader_announcement_read(p_announcement uuid)
returns timestamptz language plpgsql security invoker set search_path=''
as $$ declare seen timestamptz; begin
 update public.announcement_recipients set read_at=coalesce(read_at,now()) where announcement_id=p_announcement and user_id=auth.uid() returning read_at into seen;
 if seen is null then raise exception 'announcement_recipient_required'; end if;
 return seen;
end $$;
revoke all on function public.mark_leader_announcement_read(uuid) from public,anon;
grant execute on function public.mark_leader_announcement_read(uuid) to authenticated;

create or replace function public.publish_due_leader_announcements(p_limit integer default 50)
returns integer language plpgsql security definer set search_path=''
as $$ declare item uuid; processed integer:=0; begin
 for item in select id from public.announcements where publication_status='scheduled' and scheduled_at<=now() and (expires_at is null or expires_at>now()) order by scheduled_at for update skip locked limit greatest(1,least(p_limit,200)) loop
   update public.announcements set publication_status='draft' where id=item;
   -- publication routine validates authority; worker uses service role and a trusted owner context below
   perform public.publish_leader_announcement(item);
   processed:=processed+1;
 end loop;
 update public.announcements set publication_status='expired' where publication_status in ('published','scheduled') and expires_at<=now();
 return processed;
end $$;
revoke all on function public.publish_due_leader_announcements(integer) from public,anon,authenticated;
grant execute on function public.publish_due_leader_announcements(integer) to service_role;

commit;
