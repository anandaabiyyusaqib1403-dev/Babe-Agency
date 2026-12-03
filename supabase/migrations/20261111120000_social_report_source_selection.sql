drop index if exists public.social_reports_period_identity_uidx;
create unique index social_reports_period_identity_uidx
  on public.social_reports (client_id, platform, period_type, period_start, period_end)
  where period_type is not null;

create or replace function public.replace_social_report_items(
  p_report_id uuid,
  p_performance_ids uuid[],
  p_platform text,
  p_period_start date,
  p_period_end date
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  report_client uuid;
  selected_count integer;
  selected_schedule_count integer;
  requested_ids uuid[] := coalesce(p_performance_ids, '{}'::uuid[]);
begin
  if not coalesce((select public.is_active_agency_member()), false) then
    raise exception 'active_agency_member_required';
  end if;

  if p_platform is null or length(trim(p_platform)) = 0
    or p_period_start is null or p_period_end is null or p_period_start > p_period_end
    or cardinality(requested_ids) > 5000
    or (select count(*) from unnest(requested_ids) item(id)) <> (select count(distinct id) from unnest(requested_ids) item(id))
    or exists (select 1 from unnest(requested_ids) item(id) where id is null) then
    raise exception 'invalid_social_report_source_selection';
  end if;

  select client_id into report_client
    from public.social_reports
   where id = p_report_id
   for update;
  if report_client is null then
    raise exception 'social_report_not_found';
  end if;

  select count(*), count(distinct p.content_schedule_id)
    into selected_count, selected_schedule_count
    from unnest(requested_ids) requested(id)
    join public.performances p on p.id = requested.id and p.client_id = report_client
    join public.content_schedules cs on cs.id = p.content_schedule_id and cs.client_id = p.client_id
   where cs.publication_status = 'published'
     and cs.published_at is not null
     and (p_platform = 'All platforms' or cs.platform = p_platform)
     and cs.published_at >= (p_period_start::timestamp at time zone 'Asia/Jakarta')
     and cs.published_at < ((p_period_end + 1)::timestamp at time zone 'Asia/Jakarta');

  if selected_count <> cardinality(requested_ids) or selected_schedule_count <> selected_count then
    raise exception 'social_report_source_records_out_of_scope';
  end if;

  if cardinality(requested_ids) = 0 and exists (
    select 1
      from public.performances p
      join public.content_schedules cs on cs.id = p.content_schedule_id and cs.client_id = p.client_id
     where p.client_id = report_client
       and cs.publication_status = 'published'
       and cs.published_at is not null
       and (p_platform = 'All platforms' or cs.platform = p_platform)
       and cs.published_at >= (p_period_start::timestamp at time zone 'Asia/Jakarta')
       and cs.published_at < ((p_period_end + 1)::timestamp at time zone 'Asia/Jakarta')
  ) then
    raise exception 'social_report_performance_selection_required';
  end if;

  delete from public.social_report_items
   where social_report_id = p_report_id
     and client_id = report_client;

  insert into public.social_report_items(social_report_id, client_id, performance_id, content_schedule_id)
  select p_report_id, report_client, p.id, p.content_schedule_id
    from unnest(requested_ids) requested(id)
    join public.performances p on p.id = requested.id and p.client_id = report_client
    join public.content_schedules cs on cs.id = p.content_schedule_id and cs.client_id = p.client_id
   where cs.publication_status = 'published'
     and cs.published_at is not null
     and (p_platform = 'All platforms' or cs.platform = p_platform)
     and cs.published_at >= (p_period_start::timestamp at time zone 'Asia/Jakarta')
     and cs.published_at < ((p_period_end + 1)::timestamp at time zone 'Asia/Jakarta');
end;
$$;

revoke all on function public.replace_social_report_items(uuid, uuid[], text, date, date) from public, anon;
grant execute on function public.replace_social_report_items(uuid, uuid[], text, date, date) to authenticated;

create or replace function public.update_social_report_draft(
  p_report_id uuid,
  p_period_type text,
  p_period_start date,
  p_period_end date,
  p_platform text,
  p_account_label text,
  p_summary text,
  p_evaluation text,
  p_next_plan text,
  p_report_details jsonb,
  p_performance_ids uuid[]
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  report_client uuid;
begin
  if not coalesce((select public.is_active_agency_member()), false) then
    raise exception 'active_agency_member_required';
  end if;

  if p_period_type is null or p_period_type not in ('daily', 'weekly', 'monthly')
    or p_period_start is null or p_period_end is null or p_period_start > p_period_end
    or p_platform is null or length(trim(p_platform)) = 0
    or jsonb_typeof(p_report_details) is distinct from 'object' then
    raise exception 'invalid_social_report_draft';
  end if;

  select client_id into report_client
    from public.social_reports
   where id = p_report_id and latest_version = 0
   for update;
  if report_client is null then
    raise exception 'social_report_draft_not_found';
  end if;

  if exists (
    select 1
      from public.social_reports other
     where other.id <> p_report_id
       and other.client_id = report_client
       and other.period_type = p_period_type
       and other.period_start = p_period_start
       and other.period_end = p_period_end
       and (other.platform = p_platform or other.platform = 'All platforms' or p_platform = 'All platforms')
  ) then
    raise exception 'social_report_period_conflict';
  end if;

  update public.social_reports
     set period_type = p_period_type,
         period_start = p_period_start,
         period_end = p_period_end,
         platform = p_platform,
         account_label = coalesce(p_account_label, ''),
         summary = coalesce(p_summary, ''),
         evaluation = coalesce(p_evaluation, ''),
         next_plan = coalesce(p_next_plan, ''),
         report_details = p_report_details
   where id = p_report_id and client_id = report_client and latest_version = 0;

  perform public.replace_social_report_items(
    p_report_id, p_performance_ids, p_platform, p_period_start, p_period_end
  );
end;
$$;

revoke all on function public.update_social_report_draft(uuid, text, date, date, text, text, text, text, text, jsonb, uuid[]) from public, anon;
grant execute on function public.update_social_report_draft(uuid, text, date, date, text, text, text, text, text, jsonb, uuid[]) to authenticated;

create or replace function public.attach_portfolio_projects_to_monthly_snapshot()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  report_client uuid;
  report_start date;
  report_end date;
begin
  select client_id, period_start, period_end
    into report_client, report_start, report_end
    from public.monthly_reports
   where id = new.monthly_report_id;

  new.snapshot_data := jsonb_set(new.snapshot_data, '{projects}', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id,
      'name', p.name,
      'description', p.description,
      'objective', p.objective,
      'deliverables', p.deliverables,
      'starts_on', p.starts_on,
      'ends_on', p.ends_on,
      'archived_at', p.archived_at
    ) order by p.starts_on nulls last, p.name)
      from public.client_portfolio_projects p
     where p.client_id = report_client
       and (p.starts_on is not null or p.ends_on is not null)
       and coalesce(p.starts_on, report_start) <= report_end
       and coalesce(p.ends_on, report_end) >= report_start
       and (p.archived_at is null or (p.archived_at at time zone 'Asia/Jakarta')::date >= report_start)
  ), '[]'::jsonb), true);

  return new;
end;
$$;

revoke all on function public.attach_portfolio_projects_to_monthly_snapshot() from public, anon, authenticated;

drop trigger if exists monthly_report_versions_append_projects on public.monthly_report_versions;
create trigger monthly_report_versions_append_projects
before insert on public.monthly_report_versions
for each row execute function public.attach_portfolio_projects_to_monthly_snapshot();
