begin;

alter table public.contents
  add column if not exists priority smallint not null default 2 check (priority between 1 and 3),
  add column if not exists deadline date,
  add column if not exists progress smallint not null default 0 check (progress between 0 and 100);
alter table public.contents drop constraint contents_workflow_status_check;
alter table public.contents add constraint contents_workflow_status_check check(workflow_status in
 ('planned','idea','brief','pre_production','in_production','production','post_production','review','internal_review','client_review','revision','approved','completed','published','cancelled'));

create table public.content_ideas (
 id uuid primary key default gen_random_uuid(),
 client_id uuid not null references public.clients(id) on delete restrict,
 pillar_id uuid, title text not null check(length(trim(title)) between 2 and 160),
 content_type text not null check(length(trim(content_type)) between 1 and 80),
 objective text not null default '' check(length(objective)<=4000),
 concept text not null default '' check(length(concept)<=8000),
 creative_reference text not null default '' check(length(creative_reference)<=4000),
 inspiration_link text not null default '' check(inspiration_link='' or inspiration_link ~ '^https?://'),
 platform text not null check(length(trim(platform)) between 1 and 80),
 priority smallint not null default 2 check(priority between 1 and 3),
 status text not null default 'new_idea' check(status in ('new_idea','selected','in_development','converted','archived')),
 content_id uuid unique,
 created_by uuid not null references public.agency_members(id),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 foreign key(pillar_id,client_id) references public.content_pillars(id,client_id),
 foreign key(content_id,client_id) references public.contents(id,client_id),
 check((content_id is null and status<>'converted') or (content_id is not null and status in ('converted','archived')))
);
create index content_ideas_filter_idx on public.content_ideas(client_id,status,created_at desc);
create index content_ideas_pillar_idx on public.content_ideas(pillar_id,client_id);
create table public.content_team_members (
 content_id uuid not null references public.contents(id) on delete cascade,
 member_id uuid not null references public.agency_members(id) on delete restrict,
 primary key(content_id,member_id)
);
create index content_team_members_member_idx on public.content_team_members(member_id);
create table public.content_document_links (
 id uuid primary key default gen_random_uuid(),
 content_id uuid not null references public.contents(id) on delete restrict,
 document_id uuid not null references public.agency_documents(id) on delete restrict,
 asset_category text not null check(asset_category in ('photography','videography','graphic_design','social_media_content','campaign_assets','branding_assets','other_files')),
 description text not null default '' check(length(description)<=2000),
 archived_at timestamptz, created_by uuid not null references public.agency_members(id),
 created_at timestamptz not null default now(), unique(content_id,document_id)
);
create index content_document_links_category_idx on public.content_document_links(asset_category,created_at desc);
create index content_document_links_document_idx on public.content_document_links(document_id);
create or replace function public.guard_content_document_link() returns trigger
language plpgsql set search_path='' as $$
begin
 if not exists(select 1 from public.contents c join public.agency_documents d on d.id=new.document_id
   where c.id=new.content_id and c.deleted_at is null and d.archived_at is null and d.storage_provider='google_drive'
   and d.drive_file_id is not null and (d.client_id is null or d.client_id=c.client_id)) then
   raise exception 'content_document_client_mismatch';
 end if;
 return new;
end $$;
create trigger content_document_links_guard before insert or update on public.content_document_links
 for each row execute function public.guard_content_document_link();
alter table public.agency_documents drop constraint if exists agency_documents_size_bytes_check;
alter table public.agency_documents add constraint agency_documents_size_bytes_check check(size_bytes>=0);

alter table public.content_approvals add column review_stage text not null default 'internal' check(review_stage in ('internal','client'));
-- Historical pending duplicates remain visible; submission locks content to serialize future requests.
create index content_approvals_pending_idx on public.content_approvals(content_id,review_stage) where approval_status='pending';
create table public.content_review_feedback (
 id uuid primary key default gen_random_uuid(), approval_id uuid not null references public.content_approvals(id) on delete restrict,
 body text not null check(length(trim(body)) between 1 and 4000),
 created_by uuid not null references public.agency_members(id), created_at timestamptz not null default now()
);
create index content_review_feedback_approval_idx on public.content_review_feedback(approval_id,created_at);

do $$ declare t text; begin
 foreach t in array array['content_ideas','content_team_members','content_document_links','content_review_feedback'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select,insert on public.%I to authenticated',t);
  execute format('grant all on public.%I to service_role',t);
  execute format('create policy %I on public.%I for select to authenticated using((select public.is_active_agency_member()))',t||'_read',t);
  execute format('create policy %I on public.%I for insert to authenticated with check((select public.is_active_agency_member()) %s)',t||'_insert',t,
    case when t='content_team_members' then '' else 'and created_by=(select auth.uid())' end);
  if t<>'content_review_feedback' then
   execute format('grant update on public.%I to authenticated',t);
   execute format('create policy %I on public.%I for update to authenticated using((select public.is_active_agency_member())) with check((select public.is_active_agency_member()))',t||'_update',t);
  end if;
 end loop;
end $$;
grant delete on public.content_team_members to authenticated;
create policy content_team_members_delete on public.content_team_members for delete to authenticated using((select public.is_active_agency_member()));
create index contents_workflow_deadline_idx on public.contents(workflow_status,deadline,id) where deleted_at is null;
create index content_schedules_date_status_idx on public.content_schedules(scheduled_at,publication_status);
create or replace view public.client_package_quota_usage with (security_invoker=true) as
select q.client_package_id,q.content_type,q.quota,count(distinct c.id)::bigint as used
from public.client_package_quotas q left join public.contents c on c.client_package_id=q.client_package_id and c.content_type=q.content_type
 and c.deleted_at is null and c.workflow_status in ('pre_production','in_production','production','post_production','review','internal_review','client_review','revision','approved','completed','published')
group by q.client_package_id,q.content_type,q.quota;

create function public.convert_content_idea(p_idea_id uuid) returns uuid
language plpgsql security invoker set search_path='' as $$
declare idea public.content_ideas%rowtype; target uuid;
begin
 if not coalesce(public.is_active_agency_member(),false) then raise exception 'active_member_required'; end if;
 select * into idea from public.content_ideas where id=p_idea_id for update;
 if not found then raise exception 'idea_not_found'; end if;
 if idea.content_id is not null then return idea.content_id; end if;
 if idea.status='archived' then raise exception 'idea_archived'; end if;
 insert into public.contents(client_id,pillar_id,title,content_type,platform,objective,brief,content_description,priority,workflow_status,created_by)
 values(idea.client_id,idea.pillar_id,idea.title,idea.content_type,idea.platform,idea.objective,idea.concept,idea.concept,idea.priority,'brief',auth.uid()) returning id into target;
 insert into public.content_creative_briefs(content_id,concept,creative_direction,visual_reference,created_by)
 values(target,idea.concept,idea.creative_reference,case when idea.inspiration_link='' then '[]'::jsonb else jsonb_build_array(idea.inspiration_link) end,auth.uid());
 update public.content_ideas set content_id=target,status='converted',updated_at=now() where id=idea.id;
 return target;
end $$;

create function public.duplicate_workflow_content(p_content_id uuid) returns uuid
language plpgsql security invoker set search_path='' as $$
declare c public.contents%rowtype; target uuid; board record; new_board uuid; row_map jsonb;
begin
 if not coalesce(public.is_active_agency_member(),false) then raise exception 'active_member_required'; end if;
 select * into c from public.contents where id=p_content_id and deleted_at is null for share;
 if not found then raise exception 'content_not_found'; end if;
 insert into public.contents(client_id,client_package_id,pillar_id,title,content_type,platform,objective,brief,caption,campaign,content_description,key_message,production_notes,assigned_to,priority,workflow_status,created_by)
 values(c.client_id,c.client_package_id,c.pillar_id,left(c.title,153)||' (copy)',c.content_type,c.platform,c.objective,c.brief,c.caption,c.campaign,c.content_description,c.key_message,c.production_notes,c.assigned_to,c.priority,'brief',auth.uid()) returning id into target;
 insert into public.content_creative_briefs(content_id,concept,creative_direction,visual_reference,key_message,production_notes,target_audience,hook,caption_direction,call_to_action,created_by)
 select target,concept,creative_direction,visual_reference,key_message,production_notes,target_audience,hook,caption_direction,call_to_action,auth.uid() from public.content_creative_briefs where content_id=c.id;
 insert into public.content_team_members(content_id,member_id) select target,member_id from public.content_team_members where content_id=c.id;
 for board in select * from public.content_storyboards where content_id=c.id loop
  insert into public.content_storyboards(content_id,title,description,created_by) values(target,board.title,board.description,auth.uid()) returning id into new_board;
  select jsonb_object_agg(id::text,gen_random_uuid()::text) into row_map from public.content_storyboard_rows where storyboard_id=board.id;
  insert into public.content_storyboard_rows(id,storyboard_id,parent_row_id,sequence_no,scene,visual_description,shot_type,camera_movement,audio,dialogue,duration_seconds,notes)
  select (row_map->>id::text)::uuid,new_board,(row_map->>parent_row_id::text)::uuid,sequence_no,scene,visual_description,shot_type,camera_movement,audio,dialogue,duration_seconds,notes from public.content_storyboard_rows where storyboard_id=board.id;
 end loop;
 return target;
end $$;

create function public.save_content_production(p_content_id uuid,p_status text,p_assigned_to uuid,p_deadline date,p_priority smallint,p_progress smallint,p_notes text,p_team uuid[]) returns void
language plpgsql security invoker set search_path='' as $$
declare c public.contents%rowtype;
begin
 if not coalesce(public.is_active_agency_member(),false) then raise exception 'active_member_required'; end if;
 select * into c from public.contents where id=p_content_id and deleted_at is null for update;
 if not found then raise exception 'content_not_found'; end if;
 if p_priority not between 1 and 3 or p_progress not between 0 and 100 or length(p_notes)>8000 then raise exception 'invalid_production'; end if;
 if p_status<>c.workflow_status and (p_status not in ('brief','pre_production','in_production','post_production','internal_review','client_review','revision','completed')
   or c.workflow_status in ('approved','published')
   or exists(select 1 from public.content_approvals where content_id=c.id and approval_status='pending')) then raise exception 'review_or_published_content_locked'; end if;
 if exists(select 1 from unnest(coalesce(p_team,'{}'::uuid[])||array[p_assigned_to]) m where m is not null and not exists(select 1 from public.agency_members where id=m and is_active)) then raise exception 'inactive_team_member'; end if;
 update public.contents set workflow_status=p_status,assigned_to=p_assigned_to,deadline=p_deadline,priority=p_priority,progress=p_progress,production_notes=p_notes where id=c.id;
 delete from public.content_team_members where content_id=c.id;
 insert into public.content_team_members(content_id,member_id) select c.id,m from (select distinct unnest(coalesce(p_team,'{}'::uuid[])) m) team;
end $$;

create function public.submit_workflow_review(p_content_id uuid,p_reviewer_id uuid,p_stage text) returns uuid
language plpgsql security invoker set search_path='' as $$
declare c public.contents%rowtype; target uuid;
begin
 if not coalesce(public.is_active_agency_member(),false) then raise exception 'active_member_required'; end if;
 if p_stage not in ('internal','client') or not exists(select 1 from public.agency_members where id=p_reviewer_id and is_active) then raise exception 'invalid_reviewer'; end if;
 select * into c from public.contents where id=p_content_id and deleted_at is null for update;
 if not found or c.workflow_status in ('published','cancelled','approved') then raise exception 'content_not_reviewable'; end if;
 select id into target from public.content_approvals where content_id=c.id and approval_status='pending' order by submitted_at limit 1;
 if target is not null then return target; end if;
 if p_stage='client' and not exists(select 1 from public.content_approvals a where a.content_id=c.id and a.review_stage='internal' and a.approval_status='approved'
  and not exists(select 1 from public.content_approvals later where later.content_id=c.id and later.reviewed_at>a.reviewed_at and later.approval_status in ('revision_requested','rejected'))) then raise exception 'internal_approval_required'; end if;
 insert into public.content_approvals(content_id,reviewer_id,review_stage,created_by) values(c.id,p_reviewer_id,p_stage,auth.uid()) returning id into target;
 update public.contents set workflow_status=case when p_stage='internal' then 'internal_review' else 'client_review' end where id=c.id;
 return target;
end $$;

create or replace function public.review_content_approval(p_approval_id uuid,p_decision text,p_feedback text) returns void
language plpgsql security invoker set search_path='' as $$
declare a public.content_approvals%rowtype; target uuid; next_revision integer;
begin
 if not coalesce(public.is_active_agency_member(),false) then raise exception 'active_member_required'; end if;
 if p_decision not in ('approved','revision_requested','rejected') or length(coalesce(p_feedback,''))>4000
  or (p_decision<>'approved' and length(trim(coalesce(p_feedback,'')))<3) then raise exception 'invalid_decision_or_feedback'; end if;
 select content_id into target from public.content_approvals where id=p_approval_id;
 perform 1 from public.contents where id=target and deleted_at is null for update;
 if not found then raise exception 'content_not_found'; end if;
 select * into a from public.content_approvals where id=p_approval_id and reviewer_id=auth.uid() and approval_status='pending' for update;
 if not found then raise exception 'approval_not_pending_or_not_reviewer'; end if;
 update public.content_approvals set approval_status=p_decision,feedback=coalesce(p_feedback,'') where id=a.id;
 if p_decision='revision_requested' then
  select coalesce(max(revision_number),0)+1 into next_revision from public.content_revisions where content_id=a.content_id;
  insert into public.content_revisions(content_id,approval_id,revision_number,revision_notes,revised_by) values(a.content_id,a.id,next_revision,p_feedback,auth.uid());
 end if;
 update public.contents set workflow_status=case when p_decision='approved' then case when a.review_stage='internal' then 'client_review' else 'approved' end else 'revision' end where id=a.content_id;
end $$;

alter table public.content_schedules drop constraint content_schedules_publication_status_check;
alter table public.content_schedules add constraint content_schedules_publication_status_check check(publication_status in ('scheduled','ready_to_publish','published','rescheduled','cancelled'));
create function public.guard_workflow_schedule() returns trigger language plpgsql set search_path='' as $$
declare state text;
begin
 select workflow_status into state from public.contents where id=new.content_id and deleted_at is null for update;
 if state is null then raise exception 'content_not_found'; end if;
 if new.publication_status<>'cancelled' and (tg_op='INSERT' or new.scheduled_at is distinct from old.scheduled_at or new.platform is distinct from old.platform or new.publication_status is distinct from old.publication_status)
  and state not in ('approved','published') then raise exception 'approved_content_required'; end if;
 if new.publication_status<>'cancelled' and new.scheduled_at is null then raise exception 'schedule_date_required'; end if;
 if tg_op='UPDATE' and old.publication_status='published' and new.publication_status<>'published' then raise exception 'published_schedule_is_final'; end if;
 if new.post_url is not null and new.post_url !~ '^https?://' then raise exception 'invalid_publication_url'; end if;
 if new.publication_status='published' then new.published_at:=coalesce(new.published_at,now()); end if;
 return new;
end $$;
create trigger content_schedules_workflow_guard before insert or update on public.content_schedules for each row execute function public.guard_workflow_schedule();
create function public.sync_published_content() returns trigger language plpgsql set search_path='' as $$
begin
 if new.publication_status='published' then update public.contents set workflow_status='published' where id=new.content_id and workflow_status<>'published'; end if;
 return new;
end $$;
create trigger content_schedules_sync_workflow after insert or update on public.content_schedules for each row execute function public.sync_published_content();

create function public.guard_content_workflow_state() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='UPDATE' and new.workflow_status=old.workflow_status then return new; end if;
 if new.workflow_status='approved' and not exists(select 1 from public.content_approvals where content_id=new.id and review_stage='client' and approval_status='approved') then raise exception 'client_approval_required'; end if;
 if new.workflow_status='published' and not exists(select 1 from public.content_schedules where content_id=new.id and publication_status='published') then raise exception 'published_schedule_required'; end if;
 if tg_op='UPDATE' and old.workflow_status='published' and new.workflow_status<>'published' then raise exception 'published_content_is_final'; end if;
 if tg_op='UPDATE' and exists(select 1 from public.content_approvals where content_id=new.id and approval_status='pending'
  and new.workflow_status<>case when review_stage='internal' then 'internal_review' else 'client_review' end) then raise exception 'pending_review_locks_workflow'; end if;
 return new;
end $$;
create trigger contents_workflow_guard before insert or update of workflow_status on public.contents for each row execute function public.guard_content_workflow_state();
create function public.guard_workflow_approval_insert() returns trigger language plpgsql set search_path='' as $$
begin
 perform 1 from public.contents where id=new.content_id and deleted_at is null for update;
 if not found then raise exception 'content_not_found'; end if;
 if exists(select 1 from public.content_approvals where content_id=new.content_id and approval_status='pending') then raise exception 'pending_review_exists'; end if;
 if new.review_stage='client' and not exists(select 1 from public.content_approvals a where a.content_id=new.content_id and a.review_stage='internal' and a.approval_status='approved'
  and not exists(select 1 from public.content_approvals later where later.content_id=a.content_id and later.reviewed_at>a.reviewed_at and later.approval_status in ('revision_requested','rejected'))) then raise exception 'internal_approval_required'; end if;
 return new;
end $$;
create trigger content_approvals_workflow_insert before insert on public.content_approvals for each row execute function public.guard_workflow_approval_insert();
create function public.guard_workflow_approval_stage() returns trigger language plpgsql set search_path='' as $$
begin
 if new.review_stage is distinct from old.review_stage then raise exception 'approval_stage_is_immutable'; end if;
 return new;
end $$;
create trigger content_approvals_stage_guard before update on public.content_approvals for each row execute function public.guard_workflow_approval_stage();

do $$ declare f regprocedure; begin
 for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname in ('convert_content_idea','duplicate_workflow_content','save_content_production','submit_workflow_review','review_content_approval') loop
  execute format('revoke all on function %s from public,anon',f);
  execute format('grant execute on function %s to authenticated',f);
 end loop;
end $$;
revoke all on function public.guard_content_document_link(),public.guard_workflow_schedule(),public.sync_published_content() from public,anon,authenticated;
revoke all on function public.guard_content_workflow_state(),public.guard_workflow_approval_insert() from public,anon,authenticated;
revoke all on function public.guard_workflow_approval_stage() from public,anon,authenticated;
commit;
