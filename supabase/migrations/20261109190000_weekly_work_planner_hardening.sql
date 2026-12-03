alter table public.work_tasks
  drop constraint if exists work_tasks_client_fk,
  add constraint work_tasks_client_fk
    foreign key (client_id) references public.clients(id) on delete restrict,
  drop constraint if exists work_tasks_periods_consistent,
  add constraint work_tasks_periods_consistent check (
    period_month = date_trunc('month', due_date)::date
    and period_week_start = (due_date - (extract(isodow from due_date)::integer - 1))
  );

do $$
begin
  if not exists (
    select 1
      from pg_constraint
     where conrelid = 'public.work_tasks'::regclass
       and conname = 'work_tasks_workspace_settings_fk'
  ) then
    alter table public.work_tasks
      add constraint work_tasks_workspace_settings_fk
      foreign key (workspace_id) references public.agency_settings(id) on delete restrict;
  end if;

  if not exists (
    select 1
      from pg_constraint
     where conrelid = 'public.work_task_activities'::regclass
       and conname = 'work_task_activities_workspace_settings_fk'
  ) then
    alter table public.work_task_activities
      add constraint work_task_activities_workspace_settings_fk
      foreign key (workspace_id) references public.agency_settings(id) on delete restrict;
  end if;

  if not exists (
    select 1
      from pg_constraint
     where conrelid = 'public.work_task_attachments'::regclass
       and conname = 'work_task_attachments_workspace_settings_fk'
  ) then
    alter table public.work_task_attachments
      add constraint work_task_attachments_workspace_settings_fk
      foreign key (workspace_id) references public.agency_settings(id) on delete restrict;
  end if;

  if not exists (
    select 1
      from pg_constraint
     where conrelid = 'public.work_task_notifications'::regclass
       and conname = 'work_task_notifications_workspace_settings_fk'
  ) then
    alter table public.work_task_notifications
      add constraint work_task_notifications_workspace_settings_fk
      foreign key (workspace_id) references public.agency_settings(id) on delete restrict;
  end if;
end;
$$;

alter table public.work_task_activities
  drop constraint if exists work_task_activities_task_id_fkey,
  add constraint work_task_activities_task_id_fkey
    foreign key (task_id) references public.work_tasks(id) on delete restrict;

alter table public.work_task_notifications
  add column if not exists event_key text;
alter table public.work_task_notifications
  drop constraint if exists work_task_notifications_notification_type_check,
  add constraint work_task_notifications_notification_type_check
    check (notification_type in (
      'task_assigned',
      'collaborator_added',
      'pic_changed',
      'deadline_changed',
      'deadline_approaching',
      'task_overdue',
      'status_changed',
      'task_completed',
      'task_cancelled'
    ));
create unique index if not exists work_task_notifications_event_unique
  on public.work_task_notifications (workspace_id, recipient_id, event_key)
  where event_key is not null;

create or replace function public.is_active_agency_workspace(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.agency_settings s
      join public.agency_members m on m.id = (select auth.uid())
     where s.id = p_workspace_id
       and s.is_singleton
       and m.is_active
  );
$$;

create or replace function public.is_active_work_task(p_task_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.work_tasks t
      join public.agency_settings s on s.id = t.workspace_id and s.is_singleton
      join public.agency_members m on m.id = (select auth.uid()) and m.is_active
     where t.id = p_task_id
  );
$$;

revoke all on function public.is_active_agency_workspace(uuid) from public, anon;
revoke all on function public.is_active_work_task(uuid) from public, anon;
grant execute on function public.is_active_agency_workspace(uuid) to authenticated;
grant execute on function public.is_active_work_task(uuid) to authenticated;

drop function if exists public.log_work_task_activity(uuid, uuid, text, text, jsonb, jsonb);
create or replace function public.log_work_task_activity(
  p_task_id uuid,
  p_activity_type text,
  p_description text default null,
  p_old_value jsonb default null,
  p_new_value jsonb default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid;
begin
  if (select auth.uid()) is null
     or not exists (
       select 1
         from public.agency_members m
        where m.id = (select auth.uid())
          and m.is_active
     ) then
    raise exception 'active_agency_membership_required';
  end if;

  if p_activity_type is distinct from 'note_added' then
    raise exception 'only_task_notes_may_be_logged_directly';
  end if;

  select t.workspace_id
    into v_workspace_id
    from public.work_tasks t
   where t.id = p_task_id
     and public.is_active_agency_workspace(t.workspace_id);

  if v_workspace_id is null then
    raise exception 'work_task_not_found';
  end if;

  insert into public.work_task_activities (
    task_id, workspace_id, actor_id, activity_type, old_value, new_value, description
  ) values (
    p_task_id, v_workspace_id, (select auth.uid()), p_activity_type, p_old_value, p_new_value, p_description
  );
end;
$$;

revoke all on function public.log_work_task_activity(uuid, text, text, jsonb, jsonb) from public, anon;
grant execute on function public.log_work_task_activity(uuid, text, text, jsonb, jsonb) to authenticated;

create or replace function public.set_work_task_completion_timestamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'done' then
    if tg_op = 'INSERT' then
      new.completed_at := coalesce(new.completed_at, now());
    elsif old.status is distinct from 'done' then
      new.completed_at := now();
    else
      new.completed_at := coalesce(old.completed_at, new.completed_at, now());
    end if;
  else
    new.completed_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists work_tasks_completion_timestamp on public.work_tasks;
create trigger work_tasks_completion_timestamp
  before insert or update of status, completed_at on public.work_tasks
  for each row execute function public.set_work_task_completion_timestamp();

create or replace function public.enforce_work_task_integrity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.created_by is distinct from (select auth.uid())
       or not public.is_active_agency_workspace(new.workspace_id) then
      raise exception 'work_task_workspace_or_creator_invalid';
    end if;
  elsif new.id is distinct from old.id
     or new.workspace_id is distinct from old.workspace_id
     or new.task_code is distinct from old.task_code
     or new.created_by is distinct from old.created_by then
    raise exception 'work_task_identity_is_immutable';
  end if;

  if not exists (
    select 1 from public.agency_members m
     where m.id = new.assigned_to and m.is_active
  ) then
    raise exception 'active_main_pic_required';
  end if;

  if new.task_scope = 'client' and not exists (
    select 1 from public.clients c where c.id = new.client_id
  ) then
    raise exception 'valid_client_required';
  end if;

  if new.assigned_to is distinct from old.assigned_to
     and exists (
       select 1 from public.work_task_collaborators c
        where c.task_id = new.id and c.user_id = new.assigned_to
     ) then
    raise exception 'main_pic_cannot_be_collaborator';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_work_task_integrity() from public, anon, authenticated;
drop trigger if exists work_tasks_integrity_guard on public.work_tasks;
create trigger work_tasks_integrity_guard
  before insert or update on public.work_tasks
  for each row execute function public.enforce_work_task_integrity();

create or replace function public.ensure_work_task_collaborator_is_not_pic()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_assigned_to uuid;
begin
  select assigned_to into v_assigned_to
    from public.work_tasks
   where id = new.task_id;

  if v_assigned_to is null then
    raise exception 'work_task_not_found';
  end if;
  if new.user_id = v_assigned_to then
    raise exception 'main_pic_cannot_be_collaborator';
  end if;
  if not exists (
    select 1 from public.agency_members m where m.id = new.user_id and m.is_active
  ) then
    raise exception 'active_collaborator_required';
  end if;
  if tg_op = 'INSERT' and new.added_by is distinct from (select auth.uid()) then
    raise exception 'collaborator_actor_invalid';
  end if;

  return new;
end;
$$;

revoke all on function public.ensure_work_task_collaborator_is_not_pic() from public, anon, authenticated;
drop trigger if exists work_task_collaborator_main_pic_guard on public.work_task_collaborators;
create trigger work_task_collaborator_main_pic_guard
  before insert or update on public.work_task_collaborators
  for each row execute function public.ensure_work_task_collaborator_is_not_pic();

create or replace function public.record_work_task_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_event_id uuid;
  v_notification_type text;
  v_notification_title text;
  v_notification_message text;
  v_recipient uuid;
begin
  v_actor := coalesce((select auth.uid()), new.created_by);

  if tg_op = 'INSERT' then
    v_event_id := gen_random_uuid();
    insert into public.work_task_activities (
      id, task_id, workspace_id, actor_id, activity_type, new_value, description
    ) values (
      v_event_id, new.id, new.workspace_id, v_actor, 'task_created',
      jsonb_build_object('title', new.title, 'task_code', new.task_code),
      'Task created.'
    );
    if new.assigned_to <> v_actor then
      insert into public.work_task_notifications (
        workspace_id, recipient_id, task_id, notification_type, event_key, title, message
      ) values (
        new.workspace_id, new.assigned_to, new.id, 'task_assigned', v_event_id::text,
        'New task assigned', new.title
      ) on conflict do nothing;
    end if;
    return new;
  end if;

  if new.assigned_to is distinct from old.assigned_to then
    v_event_id := gen_random_uuid();
    insert into public.work_task_activities (
      id, task_id, workspace_id, actor_id, activity_type, old_value, new_value, description
    ) values (
      v_event_id, new.id, new.workspace_id, v_actor, 'pic_changed',
      jsonb_build_object('assigned_to', old.assigned_to),
      jsonb_build_object('assigned_to', new.assigned_to),
      'Main PIC changed.'
    );
    insert into public.work_task_notifications (
      workspace_id, recipient_id, task_id, notification_type, event_key, title, message
    ) values (
      new.workspace_id, new.assigned_to, new.id, 'pic_changed', v_event_id::text,
      'You are the Main PIC', new.title
    ) on conflict do nothing;
  end if;

  if new.due_date is distinct from old.due_date then
    v_event_id := gen_random_uuid();
    insert into public.work_task_activities (
      id, task_id, workspace_id, actor_id, activity_type, old_value, new_value, description
    ) values (
      v_event_id, new.id, new.workspace_id, v_actor, 'deadline_changed',
      jsonb_build_object('due_date', old.due_date),
      jsonb_build_object('due_date', new.due_date),
      'Deadline changed.'
    );
    for v_recipient in
      select new.assigned_to
      union
      select c.user_id from public.work_task_collaborators c where c.task_id = new.id
    loop
      if v_recipient <> v_actor then
        insert into public.work_task_notifications (
          workspace_id, recipient_id, task_id, notification_type, event_key, title, message
        ) values (
          new.workspace_id, v_recipient, new.id, 'deadline_changed',
          v_event_id::text || ':' || v_recipient::text,
          'Task deadline changed', new.title
        ) on conflict do nothing;
      end if;
    end loop;
  end if;

  if new.status is distinct from old.status then
    v_event_id := gen_random_uuid();
    v_notification_type := case new.status
      when 'done' then 'task_completed'
      when 'cancelled' then 'task_cancelled'
      else 'status_changed'
    end;
    v_notification_title := case new.status
      when 'done' then 'Task completed'
      when 'cancelled' then 'Task cancelled'
      else 'Task status changed'
    end;
    v_notification_message := case
      when new.status = 'cancelled' then coalesce(new.cancellation_reason, new.title)
      else new.title || ' · ' || new.status::text
    end;
    insert into public.work_task_activities (
      id, task_id, workspace_id, actor_id, activity_type, old_value, new_value, description
    ) values (
      v_event_id, new.id, new.workspace_id, v_actor, 'status_changed',
      jsonb_build_object('status', old.status),
      jsonb_build_object('status', new.status, 'cancellation_reason', new.cancellation_reason),
      'Status changed to ' || new.status::text || '.'
    );
    for v_recipient in
      select new.assigned_to
      union
      select c.user_id from public.work_task_collaborators c where c.task_id = new.id
    loop
      if v_recipient <> v_actor then
        insert into public.work_task_notifications (
          workspace_id, recipient_id, task_id, notification_type, event_key, title, message
        ) values (
          new.workspace_id, v_recipient, new.id, v_notification_type,
          v_event_id::text || ':' || v_recipient::text,
          v_notification_title, v_notification_message
        ) on conflict do nothing;
      end if;
    end loop;
  end if;

  if new.priority is distinct from old.priority then
    insert into public.work_task_activities (
      task_id, workspace_id, actor_id, activity_type, old_value, new_value, description
    ) values (
      new.id, new.workspace_id, v_actor, 'priority_changed',
      jsonb_build_object('priority', old.priority),
      jsonb_build_object('priority', new.priority),
      'Priority changed.'
    );
  end if;

  if new.period_month is distinct from old.period_month
     or new.period_week_start is distinct from old.period_week_start then
    insert into public.work_task_activities (
      task_id, workspace_id, actor_id, activity_type, old_value, new_value, description
    ) values (
      new.id, new.workspace_id, v_actor, 'period_changed',
      jsonb_build_object('period_month', old.period_month, 'period_week_start', old.period_week_start),
      jsonb_build_object('period_month', new.period_month, 'period_week_start', new.period_week_start),
      'Planning period changed.'
    );
  end if;

  if new.title is distinct from old.title
     or new.description is distinct from old.description
     or new.start_date is distinct from old.start_date then
    insert into public.work_task_activities (
      task_id, workspace_id, actor_id, activity_type, old_value, new_value, description
    ) values (
      new.id, new.workspace_id, v_actor, 'task_edited',
      jsonb_build_object('title', old.title, 'description', old.description, 'start_date', old.start_date),
      jsonb_build_object('title', new.title, 'description', new.description, 'start_date', new.start_date),
      'Task details updated.'
    );
  end if;

  return new;
end;
$$;

revoke all on function public.record_work_task_change() from public, anon, authenticated;
drop trigger if exists work_tasks_record_change on public.work_tasks;
create trigger work_tasks_record_change
  after insert or update on public.work_tasks
  for each row execute function public.record_work_task_change();

create or replace function public.record_work_task_collaborator_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task_id uuid;
  v_workspace_id uuid;
  v_actor uuid;
  v_user_id uuid;
  v_event_id uuid;
begin
  if tg_op = 'DELETE' then
    v_task_id := old.task_id;
    v_user_id := old.user_id;
    v_actor := coalesce((select auth.uid()), old.added_by);
  else
    v_task_id := new.task_id;
    v_user_id := new.user_id;
    v_actor := coalesce((select auth.uid()), new.added_by);
  end if;
  select workspace_id into v_workspace_id
    from public.work_tasks
   where id = v_task_id;
  v_event_id := gen_random_uuid();

  insert into public.work_task_activities (
    id, task_id, workspace_id, actor_id, activity_type, old_value, new_value, description
  ) values (
    v_event_id, v_task_id, v_workspace_id,
    v_actor,
    case when tg_op = 'DELETE' then 'collaborator_removed' else 'collaborator_added' end,
    case when tg_op = 'DELETE' then jsonb_build_object('user_id', v_user_id) else null end,
    case when tg_op = 'INSERT' then jsonb_build_object('user_id', v_user_id) else null end,
    case when tg_op = 'DELETE' then 'Collaborator removed.' else 'Collaborator added.' end
  );

  if tg_op = 'INSERT' and v_user_id <> v_actor then
    insert into public.work_task_notifications (
      workspace_id, recipient_id, task_id, notification_type, event_key, title, message
    )
    select w.workspace_id, v_user_id, w.id, 'collaborator_added', v_event_id::text,
           'You were added to a task', w.title
      from public.work_tasks w
     where w.id = v_task_id
    on conflict do nothing;
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function public.record_work_task_collaborator_change() from public, anon, authenticated;
drop trigger if exists work_task_collaborators_record_change on public.work_task_collaborators;
create trigger work_task_collaborators_record_change
  after insert or delete on public.work_task_collaborators
  for each row execute function public.record_work_task_collaborator_change();

create or replace function public.record_work_task_checklist_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.work_task_checklists%rowtype;
  v_actor uuid;
  v_task_workspace uuid;
  v_activity_type text;
  v_description text;
begin
  if tg_op = 'DELETE' then
    v_item := old;
    v_actor := coalesce((select auth.uid()), old.created_by);
  else
    v_item := new;
    v_actor := coalesce((select auth.uid()), new.completed_by, new.created_by);
  end if;
  select workspace_id into v_task_workspace from public.work_tasks where id = v_item.task_id;

  if tg_op = 'INSERT' then
    v_activity_type := 'checklist_item_added';
    v_description := 'Checklist item added: ' || v_item.title;
  elsif tg_op = 'DELETE' then
    v_activity_type := 'checklist_item_deleted';
    v_description := 'Checklist item deleted: ' || v_item.title;
  elsif new.title is distinct from old.title or new.sort_order is distinct from old.sort_order then
    v_activity_type := 'checklist_item_updated';
    v_description := 'Checklist item updated: ' || new.title;
  else
    v_activity_type := 'checklist_updated';
    v_description := case when new.is_completed then 'Checklist item completed: ' else 'Checklist item reopened: ' end || new.title;
  end if;

  insert into public.work_task_activities (
    task_id, workspace_id, actor_id, activity_type, old_value, new_value, description
  ) values (
    v_item.task_id,
    v_task_workspace,
    v_actor,
    v_activity_type,
    case when tg_op <> 'INSERT' then jsonb_build_object('title', old.title, 'is_completed', old.is_completed, 'sort_order', old.sort_order) else null end,
    case when tg_op <> 'DELETE' then jsonb_build_object('title', new.title, 'is_completed', new.is_completed, 'sort_order', new.sort_order) else null end,
    v_description
  );

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function public.record_work_task_checklist_change() from public, anon, authenticated;
drop trigger if exists work_task_checklists_record_change on public.work_task_checklists;
create trigger work_task_checklists_record_change
  after insert or update or delete on public.work_task_checklists
  for each row execute function public.record_work_task_checklist_change();

create or replace function public.create_work_task_with_details(
  p_client_id uuid,
  p_title text,
  p_description text,
  p_task_scope public.work_task_scope,
  p_assigned_to uuid,
  p_collaborators uuid[],
  p_checklist text[],
  p_start_date date,
  p_due_date date,
  p_priority public.work_task_priority
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_workspace_id uuid;
  v_task_id uuid;
  v_member_count integer;
begin
  if v_actor is null or not exists (
    select 1 from public.agency_members m where m.id = v_actor and m.is_active
  ) then
    raise exception 'active_agency_membership_required';
  end if;

  select s.id into v_workspace_id
    from public.agency_settings s
   where s.is_singleton
   limit 1;
  if v_workspace_id is null then
    raise exception 'agency_workspace_not_configured';
  end if;

  if (p_task_scope = 'client') <> (p_client_id is not null) then
    raise exception 'client_scope_mismatch';
  end if;
  if p_start_date is not null and p_start_date > p_due_date then
    raise exception 'start_date_after_due_date';
  end if;
  if p_task_scope = 'client' and not exists (
    select 1 from public.clients c where c.id = p_client_id and c.status = 'active'
  ) then
    raise exception 'active_client_required';
  end if;
  if cardinality(coalesce(p_collaborators, '{}'::uuid[]))
     <> (select count(distinct member_id) from unnest(coalesce(p_collaborators, '{}'::uuid[])) as ids(member_id)) then
    raise exception 'duplicate_collaborator';
  end if;
  if p_assigned_to = any(coalesce(p_collaborators, '{}'::uuid[])) then
    raise exception 'main_pic_cannot_be_collaborator';
  end if;

  select count(*) into v_member_count
    from public.agency_members m
   where m.is_active
     and m.id in (
       select p_assigned_to
       union
       select unnest(coalesce(p_collaborators, '{}'::uuid[]))
     );
  if v_member_count <> cardinality(coalesce(p_collaborators, '{}'::uuid[])) + 1 then
    raise exception 'active_task_members_required';
  end if;

  insert into public.work_tasks (
    workspace_id, client_id, task_code, title, description, task_scope,
    created_by, assigned_to, start_date, due_date, period_month,
    period_week_start, priority, status
  ) values (
    v_workspace_id, p_client_id,
    'WT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
    trim(p_title), nullif(trim(p_description), ''), p_task_scope,
    v_actor, p_assigned_to, p_start_date, p_due_date,
    date_trunc('month', p_due_date)::date,
    (p_due_date - (extract(isodow from p_due_date)::integer - 1)),
    p_priority, 'todo'
  ) returning id into v_task_id;

  insert into public.work_task_collaborators (task_id, user_id, added_by)
  select v_task_id, distinct_members.user_id, v_actor
    from (
      select distinct unnest(coalesce(p_collaborators, '{}'::uuid[])) as user_id
    ) as distinct_members;

  insert into public.work_task_checklists (task_id, title, sort_order, created_by)
  select v_task_id, trim(items.title), (items.ordinality - 1)::integer, v_actor
    from unnest(coalesce(p_checklist, '{}'::text[])) with ordinality as items(title, ordinality)
   where length(trim(items.title)) > 0;

  return v_task_id;
end;
$$;

create or replace function public.replace_work_task_collaborators(p_task_id uuid, p_user_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_assigned_to uuid;
  v_count integer;
begin
  select assigned_to into v_assigned_to
    from public.work_tasks
   where id = p_task_id;
  if not found or not public.is_active_work_task(p_task_id) then
    raise exception 'work_task_not_found';
  end if;

  if cardinality(coalesce(p_user_ids, '{}'::uuid[]))
     <> (select count(distinct member_id) from unnest(coalesce(p_user_ids, '{}'::uuid[])) as ids(member_id)) then
    raise exception 'duplicate_collaborator';
  end if;
  if v_assigned_to = any(coalesce(p_user_ids, '{}'::uuid[])) then
    raise exception 'main_pic_cannot_be_collaborator';
  end if;

  select count(*) into v_count
    from public.agency_members m
   where m.is_active
     and m.id = any(coalesce(p_user_ids, '{}'::uuid[]));
  if v_count <> cardinality(coalesce(p_user_ids, '{}'::uuid[])) then
    raise exception 'active_task_members_required';
  end if;

  delete from public.work_task_collaborators
   where task_id = p_task_id
     and not (user_id = any(coalesce(p_user_ids, '{}'::uuid[])));
  insert into public.work_task_collaborators (task_id, user_id, added_by)
  select p_task_id, member_id, (select auth.uid())
    from unnest(coalesce(p_user_ids, '{}'::uuid[])) as ids(member_id)
   where not exists (
     select 1
       from public.work_task_collaborators existing
      where existing.task_id = p_task_id
        and existing.user_id = member_id
   );
end;
$$;

create or replace function public.set_work_task_assignee(p_task_id uuid, p_assigned_to uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not public.is_active_work_task(p_task_id) then
    raise exception 'work_task_not_found';
  end if;
  if not exists (
    select 1 from public.agency_members m where m.id = p_assigned_to and m.is_active
  ) then
    raise exception 'active_main_pic_required';
  end if;

  delete from public.work_task_collaborators
   where task_id = p_task_id and user_id = p_assigned_to;
  update public.work_tasks
     set assigned_to = p_assigned_to
   where id = p_task_id;
end;
$$;

revoke all on function public.create_work_task_with_details(uuid, text, text, public.work_task_scope, uuid, uuid[], text[], date, date, public.work_task_priority) from public, anon;
revoke all on function public.replace_work_task_collaborators(uuid, uuid[]) from public, anon;
revoke all on function public.set_work_task_assignee(uuid, uuid) from public, anon;
grant execute on function public.create_work_task_with_details(uuid, text, text, public.work_task_scope, uuid, uuid[], text[], date, date, public.work_task_priority) to authenticated;
grant execute on function public.replace_work_task_collaborators(uuid, uuid[]) to authenticated;
grant execute on function public.set_work_task_assignee(uuid, uuid) to authenticated;

drop policy if exists "Active members can read work tasks" on public.work_tasks;
drop policy if exists "Active members can create work tasks" on public.work_tasks;
drop policy if exists "Active members can update work tasks" on public.work_tasks;
drop policy if exists "Active members can delete work tasks" on public.work_tasks;
create policy "Active members can read work tasks" on public.work_tasks
  for select to authenticated using (public.is_active_agency_workspace(workspace_id));
create policy "Active members can create work tasks" on public.work_tasks
  for insert to authenticated with check (
    public.is_active_agency_workspace(workspace_id) and created_by = (select auth.uid())
  );
create policy "Active members can update work tasks" on public.work_tasks
  for update to authenticated using (public.is_active_agency_workspace(workspace_id))
  with check (public.is_active_agency_workspace(workspace_id));
revoke delete on public.work_tasks from authenticated;

drop policy if exists "Active members can read collaborators" on public.work_task_collaborators;
drop policy if exists "Active members can manage collaborators" on public.work_task_collaborators;
drop policy if exists "Active members can update collaborators" on public.work_task_collaborators;
drop policy if exists "Active members can delete collaborators" on public.work_task_collaborators;
create policy "Active members can read collaborators" on public.work_task_collaborators
  for select to authenticated using (public.is_active_work_task(task_id));
create policy "Active members can manage collaborators" on public.work_task_collaborators
  for insert to authenticated with check (
    public.is_active_work_task(task_id)
    and added_by = (select auth.uid())
    and exists (
      select 1 from public.agency_members m where m.id = user_id and m.is_active
    )
  );
create policy "Active members can update collaborators" on public.work_task_collaborators
  for update to authenticated using (public.is_active_work_task(task_id))
  with check (public.is_active_work_task(task_id));
create policy "Active members can delete collaborators" on public.work_task_collaborators
  for delete to authenticated using (public.is_active_work_task(task_id));
revoke update on public.work_task_collaborators from authenticated;

drop policy if exists "Active members can read checklists" on public.work_task_checklists;
drop policy if exists "Active members can manage checklists" on public.work_task_checklists;
drop policy if exists "Active members can update checklists" on public.work_task_checklists;
drop policy if exists "Active members can delete checklists" on public.work_task_checklists;
create policy "Active members can read checklists" on public.work_task_checklists
  for select to authenticated using (public.is_active_work_task(task_id));
create policy "Active members can manage checklists" on public.work_task_checklists
  for insert to authenticated with check (
    public.is_active_work_task(task_id) and created_by = (select auth.uid())
  );
create policy "Active members can update checklists" on public.work_task_checklists
  for update to authenticated using (public.is_active_work_task(task_id))
  with check (public.is_active_work_task(task_id));
create policy "Active members can delete checklists" on public.work_task_checklists
  for delete to authenticated using (public.is_active_work_task(task_id));

drop policy if exists "Active members can read task activities" on public.work_task_activities;
drop policy if exists "Task logger can insert activities" on public.work_task_activities;
drop policy if exists "Task logger can update activities" on public.work_task_activities;
drop policy if exists "Task logger can delete activities" on public.work_task_activities;
create policy "Active members can read task activities" on public.work_task_activities
  for select to authenticated using (public.is_active_work_task(task_id));
revoke insert, update, delete on public.work_task_activities from authenticated;
grant select on public.work_task_activities to authenticated;

drop policy if exists "Active members can read attachments" on public.work_task_attachments;
drop policy if exists "Active members can upload attachments" on public.work_task_attachments;
drop policy if exists "Active members can update attachments" on public.work_task_attachments;
drop policy if exists "Active members can delete attachments" on public.work_task_attachments;
create policy "Active members can read attachments" on public.work_task_attachments
  for select to authenticated using (public.is_active_work_task(task_id));
create policy "Active members can upload attachments" on public.work_task_attachments
  for insert to authenticated with check (
    public.is_active_work_task(task_id)
    and uploaded_by = (select auth.uid())
    and exists (
      select 1 from public.work_tasks t
       where t.id = work_task_attachments.task_id
         and t.workspace_id = work_task_attachments.workspace_id
    )
  );
create policy "Active members can update attachments" on public.work_task_attachments
  for update to authenticated using (public.is_active_work_task(task_id))
  with check (public.is_active_work_task(task_id));
create policy "Active members can delete attachments" on public.work_task_attachments
  for delete to authenticated using (public.is_active_work_task(task_id));

drop policy if exists "Active members can read notifications" on public.work_task_notifications;
drop policy if exists "Active members can create notifications" on public.work_task_notifications;
drop policy if exists "Recipients can update notifications" on public.work_task_notifications;
drop policy if exists "Active members can delete notifications" on public.work_task_notifications;
create policy "Members can read their own work notifications" on public.work_task_notifications
  for select to authenticated using (
    recipient_id = (select auth.uid()) and public.is_active_agency_workspace(workspace_id)
  );
create policy "Recipients can update their own work notifications" on public.work_task_notifications
  for update to authenticated using (
    recipient_id = (select auth.uid()) and public.is_active_agency_workspace(workspace_id)
  ) with check (
    recipient_id = (select auth.uid()) and public.is_active_agency_workspace(workspace_id)
  );
revoke insert, delete on public.work_task_notifications from authenticated;
revoke update on public.work_task_notifications from authenticated;
grant update (is_read, read_at) on public.work_task_notifications to authenticated;
