alter table public.monthly_reports
  add column if not exists period_type text
  check (period_type is null or period_type in ('daily', 'weekly', 'monthly'));

alter table public.social_reports
  add column if not exists period_type text
  check (period_type is null or period_type in ('daily', 'weekly', 'monthly'));

alter table public.monthly_reports
  drop constraint if exists monthly_reports_period_bounds_check,
  add constraint monthly_reports_period_bounds_check
  check (
    period_type is null
    or (period_type = 'daily' and period_start = period_end)
    or (period_type = 'weekly' and extract(isodow from period_start) = 1 and period_end = period_start + 6)
    or (period_type = 'monthly'
      and date_trunc('month', period_start)::date = period_start
      and period_end = (period_start + interval '1 month' - interval '1 day')::date)
  );

alter table public.social_reports
  drop constraint if exists social_reports_period_bounds_check,
  add constraint social_reports_period_bounds_check
  check (
    period_type is null
    or (period_type = 'daily' and period_start = period_end)
    or (period_type = 'weekly' and extract(isodow from period_start) = 1 and period_end = period_start + 6)
    or (period_type = 'monthly'
      and date_trunc('month', period_start)::date = period_start
      and period_end = (period_start + interval '1 month' - interval '1 day')::date)
  );

create unique index if not exists monthly_reports_period_identity_uidx
  on public.monthly_reports (client_id, period_type, period_start, period_end)
  where period_type is not null;

create unique index if not exists social_reports_period_identity_uidx
  on public.social_reports (client_id, period_type, period_start, period_end)
  where period_type is not null;

create or replace function public.default_report_period_type()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.period_type := coalesce(new.period_type, 'monthly');
  return new;
end;
$$;

drop trigger if exists monthly_reports_default_period_type on public.monthly_reports;
create trigger monthly_reports_default_period_type
before insert on public.monthly_reports
for each row execute function public.default_report_period_type();

drop trigger if exists social_reports_default_period_type on public.social_reports;
create trigger social_reports_default_period_type
before insert on public.social_reports
for each row execute function public.default_report_period_type();

create or replace function public.add_report_period_type_to_snapshot()
returns trigger language plpgsql set search_path = '' as $$
declare
  report_period_type text;
begin
  if tg_table_name = 'monthly_report_versions' then
    select coalesce(period_type, 'monthly') into report_period_type
      from public.monthly_reports where id = new.monthly_report_id;
  else
    select coalesce(period_type, 'monthly') into report_period_type
      from public.social_reports where id = new.social_report_id;
  end if;
  new.snapshot_data := jsonb_set(new.snapshot_data, '{period_type}', to_jsonb(coalesce(report_period_type, 'monthly')), true);
  new.snapshot_hash := encode(extensions.digest(convert_to(new.snapshot_data::text, 'UTF8'), 'sha256'), 'hex');
  return new;
end;
$$;

drop trigger if exists monthly_report_versions_add_period_type on public.monthly_report_versions;
create trigger monthly_report_versions_add_period_type
before insert on public.monthly_report_versions
for each row execute function public.add_report_period_type_to_snapshot();

drop trigger if exists social_report_versions_add_period_type on public.social_report_versions;
create trigger social_report_versions_add_period_type
before insert on public.social_report_versions
for each row execute function public.add_report_period_type_to_snapshot();

create or replace function public.finalize_social_report(p_report_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  r public.social_reports%rowtype;
  v_snapshot jsonb;
  v_version integer;
  v_id uuid;
  v_actor uuid := auth.uid();
begin
  if not coalesce((select public.is_active_agency_member()), false) then
    raise exception 'active_agency_member_required';
  end if;
  select * into r from public.social_reports where id = p_report_id for update;
  if not found then raise exception 'report_not_found'; end if;

  with eligible as (
    select p.*, cs.content_id, cs.platform, cs.published_at, cs.post_url,
           co.title as content_title, co.content_type
      from public.performances p
      join public.content_schedules cs on cs.id = p.content_schedule_id and cs.client_id = p.client_id
      join public.contents co on co.id = cs.content_id and co.client_id = cs.client_id
     where p.client_id = r.client_id
       and cs.publication_status = 'published'
       and cs.published_at is not null
       and (r.platform = 'All platforms' or cs.platform = r.platform)
       and (cs.published_at at time zone 'Asia/Jakarta')::date between r.period_start and r.period_end
       and (
         (
           not exists (select 1 from public.social_report_items existing where existing.social_report_id = r.id)
           and p.id = (
             select latest.id from public.performances latest
              where latest.content_schedule_id = p.content_schedule_id and latest.client_id = p.client_id
              order by latest.measured_at desc, latest.id desc
              limit 1
           )
         )
         or exists (
           select 1 from public.social_report_items selected
            where selected.social_report_id = r.id and selected.performance_id = p.id
         )
       )
  )
  select jsonb_build_object(
    'reportType', 'social',
    'client', jsonb_build_object('id', c.id, 'brand_name', c.brand_name),
    'platform', r.platform,
    'account_label', r.account_label,
    'period', jsonb_build_object('start', r.period_start, 'end', r.period_end),
    'narrative', jsonb_build_object('summary', r.summary, 'evaluation', r.evaluation, 'next_plan', r.next_plan),
    'metrics', (
      select jsonb_build_object(
        'publication_count', count(distinct e.content_schedule_id),
        'content_count', count(distinct e.content_id),
        'reach', case when count(e.reach) = count(*) then sum(e.reach) else null end,
        'impressions', case when count(e.impressions) = count(*) then sum(e.impressions) else null end,
        'views', case when count(e.views) = count(*) then sum(e.views) else null end,
        'interactions', case
          when count(e.likes) = count(*) and count(e.comments) = count(*)
            and count(e.shares) = count(*) and count(e.saves) = count(*)
          then sum(e.likes + e.comments + e.shares + e.saves)
          else null
        end,
        'engagement_rate_by_reach',
          case when count(e.reach) = count(*) and count(e.likes) = count(*)
              and count(e.comments) = count(*) and count(e.shares) = count(*)
              and count(e.saves) = count(*) and sum(e.reach) > 0
            then round(100.0 * sum(e.likes + e.comments + e.shares + e.saves) / sum(e.reach), 2)
            else null
          end
      ) from eligible e
    ),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'performance_id', e.id,
        'content_id', e.content_id,
        'content_title', e.content_title,
        'content_type', e.content_type,
        'schedule_id', e.content_schedule_id,
        'published_at', e.published_at,
        'platform', e.platform,
        'post_url', coalesce(e.content_url, e.post_url),
        'reach', e.reach,
        'impressions', e.impressions,
        'views', e.views,
        'likes', e.likes,
        'comments', e.comments,
        'shares', e.shares,
        'saves', e.saves,
        'interactions', case
          when e.likes is not null and e.comments is not null and e.shares is not null and e.saves is not null
          then e.likes + e.comments + e.shares + e.saves
          else null
        end,
        'engagement_rate_by_reach',
          case when e.reach > 0 and e.likes is not null and e.comments is not null
              and e.shares is not null and e.saves is not null
            then round(100.0 * (e.likes + e.comments + e.shares + e.saves) / e.reach, 2)
            else null
          end,
        'evaluation', e.evaluation_notes
      ) order by (coalesce(e.likes, 0) + coalesce(e.comments, 0) + coalesce(e.shares, 0) + coalesce(e.saves, 0)) desc)
      from eligible e
    ), '[]'::jsonb),
    'calculated_at', now()
  ) into v_snapshot
    from public.clients c
   where c.id = r.client_id;

  select coalesce(max(version_number), 0) + 1 into v_version
    from public.social_report_versions where social_report_id = r.id;
  insert into public.social_report_versions(social_report_id, version_number, snapshot_data, snapshot_hash, finalized_by)
  values (r.id, v_version, v_snapshot, encode(extensions.digest(convert_to(v_snapshot::text, 'UTF8'), 'sha256'), 'hex'), v_actor)
  returning id into v_id;
  update public.social_reports set latest_version = v_version, updated_at = now() where id = r.id;
  return v_id;
end;
$$;
