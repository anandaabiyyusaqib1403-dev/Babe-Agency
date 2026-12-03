alter table public.social_reports
  add column if not exists report_details jsonb not null default '{}'::jsonb;

alter table public.monthly_reports
  add column if not exists report_details jsonb not null default '{}'::jsonb;

alter table public.social_reports
  drop constraint if exists social_reports_report_details_object_check,
  add constraint social_reports_report_details_object_check
    check (jsonb_typeof(report_details) = 'object');

alter table public.monthly_reports
  drop constraint if exists monthly_reports_report_details_object_check,
  add constraint monthly_reports_report_details_object_check
    check (jsonb_typeof(report_details) = 'object');

create or replace function public.attach_report_details_to_snapshot()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  details jsonb;
  report_id uuid;
  report_client uuid;
  report_start date;
  report_end date;
begin
  if tg_table_name = 'monthly_report_versions' then
    report_id := new.monthly_report_id;
    select report_details, client_id, period_start, period_end
      into details, report_client, report_start, report_end
      from public.monthly_reports
     where id = report_id;

    if length(trim(coalesce(details->>'report_title', ''))) = 0
      or length(trim(coalesce(details->>'executive_summary', ''))) = 0
      or length(trim(coalesce(details->>'activity_summary', ''))) = 0
      or length(trim(coalesce(details->>'evaluation', ''))) = 0
      or length(trim(coalesce(details->>'achievements', ''))) = 0
      or length(trim(coalesce(details->>'challenges', ''))) = 0
      or length(trim(coalesce(details->>'recommendations', ''))) = 0
      or length(trim(coalesce(details->>'conclusion', ''))) = 0 then
      raise exception 'monthly_report_required_sections_missing';
    end if;

    new.snapshot_data := jsonb_set(new.snapshot_data, '{work_tasks}', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'task_code', t.task_code, 'title', t.title, 'status', t.status,
        'priority', t.priority, 'start_date', t.start_date, 'due_date', t.due_date,
        'completed_at', t.completed_at, 'assigned_to', t.assigned_to, 'description', t.description
      ) order by t.due_date, t.task_code)
      from public.work_tasks t
      where t.client_id = report_client
        and t.due_date between report_start and report_end
    ), '[]'::jsonb), true);
  else
    report_id := new.social_report_id;
    select report_details into details
      from public.social_reports
     where id = report_id;

    if length(trim(coalesce(details->>'report_title', ''))) = 0
      or length(trim(coalesce(details->>'executive_summary', ''))) = 0
      or length(trim(coalesce(details->>'evaluation', ''))) = 0
      or length(trim(coalesce(details->>'key_insights', ''))) = 0
      or length(trim(coalesce(details->>'recommendations', ''))) = 0
      or length(trim(coalesce(details->>'conclusion', ''))) = 0
      or details->>'source_reviewed' is distinct from 'true'
      or (jsonb_array_length(coalesce(new.snapshot_data->'items', '[]'::jsonb)) = 0
        and length(trim(coalesce(details->>'no_source_reason', ''))) = 0) then
      raise exception 'social_report_required_sections_missing';
    end if;
  end if;

  new.snapshot_data := jsonb_set(
    new.snapshot_data,
    '{report_details}',
    coalesce(details, '{}'::jsonb),
    true
  );
  new.snapshot_hash := encode(
    extensions.digest(convert_to(new.snapshot_data::text, 'UTF8'), 'sha256'),
    'hex'
  );
  return new;
end;
$$;
revoke all on function public.attach_report_details_to_snapshot() from public, anon, authenticated;

drop trigger if exists monthly_report_versions_attach_details on public.monthly_report_versions;
create trigger monthly_report_versions_attach_details
before insert on public.monthly_report_versions
for each row execute function public.attach_report_details_to_snapshot();

drop trigger if exists social_report_versions_attach_details on public.social_report_versions;
create trigger social_report_versions_attach_details
before insert on public.social_report_versions
for each row execute function public.attach_report_details_to_snapshot();
