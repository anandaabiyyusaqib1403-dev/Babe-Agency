create sequence if not exists public.finance_report_number_seq;

create table if not exists public.finance_reports (
  id uuid primary key default gen_random_uuid(),
  report_number text not null unique,
  report_type text not null check (report_type in ('profit_loss', 'cash_flow', 'income', 'expense', 'account')),
  period_start date not null,
  period_end date not null,
  account_id uuid references public.finance_accounts(id) on delete restrict,
  category_id uuid references public.finance_categories(id) on delete restrict,
  client_id uuid references public.clients(id) on delete restrict,
  latest_version integer not null default 1 check (latest_version > 0),
  created_by uuid not null references public.agency_members(id) on delete restrict,
  finalized_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  check (period_end >= period_start)
);

create table if not exists public.finance_report_versions (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.finance_reports(id) on delete restrict,
  version_number integer not null check (version_number > 0),
  snapshot_data jsonb not null check (jsonb_typeof(snapshot_data) = 'object'),
  snapshot_hash text not null check (length(snapshot_hash) = 64),
  finalized_by uuid not null references public.agency_members(id) on delete restrict,
  finalized_at timestamptz not null default now(),
  unique (report_id, version_number)
);
create index if not exists finance_report_versions_report_idx
  on public.finance_report_versions(report_id, version_number desc);

create or replace function public.prevent_finance_report_version_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'finance_report_version_is_immutable';
end;
$$;
revoke all on function public.prevent_finance_report_version_mutation() from public, anon, authenticated;
drop trigger if exists finance_report_versions_immutable on public.finance_report_versions;
create trigger finance_report_versions_immutable
  before update or delete on public.finance_report_versions
  for each row execute function public.prevent_finance_report_version_mutation();

create table if not exists public.finance_report_exports (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.finance_report_versions(id) on delete restrict,
  file_format text not null check (file_format in ('pdf', 'xlsx', 'csv')),
  status text not null default 'queued' check (status in ('queued', 'processing', 'completed', 'failed')),
  file_path text,
  file_size bigint check (file_size is null or file_size >= 0),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  locked_until timestamptz,
  last_error text,
  created_by uuid not null references public.agency_members(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (version_id, file_format),
  check ((status = 'completed' and file_path is not null and completed_at is not null)
    or status <> 'completed')
);
create index if not exists finance_report_exports_dispatch_idx
  on public.finance_report_exports(created_at)
  where status = 'queued';
create index if not exists finance_report_exports_version_idx
  on public.finance_report_exports(version_id, created_at desc);

alter table public.finance_reports enable row level security;
alter table public.finance_report_versions enable row level security;
alter table public.finance_report_exports enable row level security;
revoke all on public.finance_reports, public.finance_report_versions, public.finance_report_exports from anon, authenticated;
grant select on public.finance_reports, public.finance_report_versions, public.finance_report_exports to authenticated;
grant all on public.finance_reports, public.finance_report_versions, public.finance_report_exports to service_role;

create policy finance_reports_read on public.finance_reports
  for select to authenticated
  using ((select public.has_finance_permission('finance.report.read'))
    or (select public.has_finance_permission('finance.report.export')));
create policy finance_report_versions_read on public.finance_report_versions
  for select to authenticated
  using ((select public.has_finance_permission('finance.report.read'))
    or (select public.has_finance_permission('finance.report.export')));
create policy finance_report_exports_read on public.finance_report_exports
  for select to authenticated
  using ((select public.has_finance_permission('finance.report.read'))
    or (select public.has_finance_permission('finance.report.export')));

create or replace function public.finalize_finance_report(
  p_report_type text,
  p_start date,
  p_end date,
  p_account_id uuid default null,
  p_category_id uuid default null,
  p_client_id uuid default null,
  p_report_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  report_id uuid;
  version_id uuid;
  report_number text;
  existing_report public.finance_reports%rowtype;
  snapshot jsonb;
  next_version integer;
begin
  if not (select public.has_finance_permission('finance.report.export'))
    or not (
      (select public.has_finance_permission('finance.report.read'))
      or (select public.has_finance_permission('finance.read'))
    ) then
    raise exception 'finance_report_export_permission_required';
  end if;
  if p_report_type not in ('profit_loss', 'cash_flow', 'income', 'expense', 'account')
    or p_start is null or p_end is null or p_end < p_start then
    raise exception 'invalid_finance_report_parameters';
  end if;

  if p_report_id is not null then
    select * into existing_report from public.finance_reports
      where id = p_report_id for update;
    if not found then raise exception 'finance_report_not_found'; end if;
    report_id := existing_report.id;
    report_number := existing_report.report_number;
    p_report_type := existing_report.report_type;
    p_start := existing_report.period_start;
    p_end := existing_report.period_end;
    p_account_id := existing_report.account_id;
    p_category_id := existing_report.category_id;
    p_client_id := existing_report.client_id;
    select coalesce(max(v.version_number), 0) + 1 into next_version
      from public.finance_report_versions v where v.report_id = report_id;
  else
    next_version := 1;
    report_number := format(
      'BABE-FIN-%s-%s',
      to_char(now() at time zone 'Asia/Jakarta', 'YYYY'),
      lpad(nextval('public.finance_report_number_seq')::text, 6, '0')
    );
    insert into public.finance_reports(
      report_number, report_type, period_start, period_end,
      account_id, category_id, client_id, created_by
    ) values (
      report_number, p_report_type, p_start, p_end,
      p_account_id, p_category_id, p_client_id, actor
    ) returning id into report_id;
  end if;

  with report_result as materialized (
    select public.get_finance_report(p_start, p_end, p_account_id, p_category_id, p_client_id) value
  ),
  cash_result as materialized (
    select case when p_report_type = 'cash_flow'
      then public.get_finance_cash_flow(p_start, p_end, p_account_id, p_category_id, p_client_id, null, 'month')
      else null::jsonb end value
  ),
  transaction_rows as materialized (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id,
      'transaction_number', t.transaction_number,
      'transaction_date', t.transaction_date::text,
      'created_at', t.created_at,
      'description', t.description,
      'reference_number', t.reference_number,
      'transaction_type', t.transaction_type,
      'amount', t.amount::text,
      'account_id', t.account_id,
      'account_name', a.name,
      'destination_account_id', t.destination_account_id,
      'destination_account_name', d.name,
      'category_id', t.category_id,
      'category_name', c.name,
      'client_id', t.client_id,
      'client_name', cl.brand_name
    ) order by t.transaction_date, t.created_at, t.id), '[]'::jsonb) value
    from public.finance_transactions t
    left join public.finance_accounts a on a.id = t.account_id
    left join public.finance_accounts d on d.id = t.destination_account_id
    left join public.finance_categories c on c.id = t.category_id
    left join public.clients cl on cl.id = t.client_id
    where t.status = 'posted'
      and t.transaction_date between p_start and p_end
      and (p_account_id is null or t.account_id = p_account_id or t.destination_account_id = p_account_id)
      and (p_category_id is null or t.category_id = p_category_id)
      and (p_client_id is null or t.client_id = p_client_id)
  )
  select jsonb_build_object(
    'report_number', report_number,
    'report_type', p_report_type,
    'period_start', p_start::text,
    'period_end', p_end::text,
    'currency', 'IDR',
    'filters', jsonb_build_object(
      'account_id', p_account_id,
      'category_id', p_category_id,
      'client_id', p_client_id
    ),
    'summary', report_result.value,
    'cash_flow', cash_result.value,
    'transactions', transaction_rows.value,
    'prepared_by', coalesce((select m.full_name from public.agency_members m where m.id = actor), 'BABE AGENCY'),
    'finalized_at', now()
  ) into snapshot
  from report_result cross join cash_result cross join transaction_rows;
  insert into public.finance_report_versions(
    report_id, version_number, snapshot_data, snapshot_hash, finalized_by
  ) values (
    report_id,
    next_version,
    snapshot,
    encode(extensions.digest(convert_to(snapshot::text, 'UTF8'), 'sha256'), 'hex'),
    actor
  ) returning id into version_id;
  update public.finance_reports
  set latest_version = next_version, finalized_at = now()
  where id = report_id;
  return version_id;
end;
$$;
revoke all on function public.finalize_finance_report(text, date, date, uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.finalize_finance_report(text, date, date, uuid, uuid, uuid, uuid) to authenticated;

create or replace function public.queue_finance_report_export(p_version_id uuid, p_format text)
returns public.finance_report_exports
language plpgsql
security definer
set search_path = ''
as $$
declare
  result public.finance_report_exports%rowtype;
begin
  if not (select public.has_finance_permission('finance.report.export'))
    or not (
      (select public.has_finance_permission('finance.report.read'))
      or (select public.has_finance_permission('finance.read'))
    ) then
    raise exception 'finance_report_export_permission_required';
  end if;
  if p_format not in ('pdf', 'xlsx', 'csv') then
    raise exception 'invalid_finance_report_export_format';
  end if;
  if not exists (select 1 from public.finance_report_versions where id = p_version_id) then
    raise exception 'finance_report_version_not_found';
  end if;

  insert into public.finance_report_exports(version_id, file_format, created_by)
  values (p_version_id, p_format, (select auth.uid()))
  on conflict (version_id, file_format) do update
    set status = 'queued',
        file_path = null,
        file_size = null,
        attempt_count = 0,
        locked_until = null,
        last_error = null,
        completed_at = null,
        created_by = excluded.created_by,
        updated_at = now()
    where public.finance_report_exports.status = 'failed'
  returning * into result;

  if result.id is null then
    select * into result from public.finance_report_exports
      where version_id = p_version_id and file_format = p_format;
  end if;
  return result;
end;
$$;
revoke all on function public.queue_finance_report_export(uuid, text) from public, anon;
grant execute on function public.queue_finance_report_export(uuid, text) to authenticated;

create or replace function public.claim_finance_report_export_jobs(
  p_batch_size integer default 2,
  p_include_pdf boolean default true
)
returns table (
  id uuid,
  version_id uuid,
  file_format text,
  attempt_count integer,
  created_by uuid,
  report_id uuid,
  report_number text,
  version_number integer,
  snapshot_data jsonb
)
language sql
security definer
set search_path = ''
as $$
  with expired as (
    update public.finance_report_exports e
    set status = 'failed',
        locked_until = null,
        last_error = coalesce(e.last_error, 'Export worker lease expired after maximum attempts.'),
        updated_at = now()
    where e.status = 'processing'
      and e.locked_until < now()
      and e.attempt_count >= 3
    returning e.id
  ),
  picked as (
    select e.id
    from public.finance_report_exports e
    where (e.status = 'queued' or (e.status = 'processing' and e.locked_until < now()))
      and e.attempt_count < 3
      and (p_include_pdf or e.file_format <> 'pdf')
    order by e.created_at, e.id
    for update skip locked
    limit greatest(1, least(coalesce(p_batch_size, 2), 10))
  ),
  claimed as (
    update public.finance_report_exports e
    set status = 'processing',
        attempt_count = e.attempt_count + 1,
        locked_until = now() + interval '10 minutes',
        updated_at = now()
    from picked
    where e.id = picked.id
    returning e.id, e.version_id, e.file_format, e.attempt_count, e.created_by
  )
  select c.id, c.version_id, c.file_format, c.attempt_count, c.created_by,
    r.id, r.report_number, v.version_number, v.snapshot_data
  from claimed c
  join public.finance_report_versions v on v.id = c.version_id
  join public.finance_reports r on r.id = v.report_id;
$$;
revoke all on function public.claim_finance_report_export_jobs(integer, boolean) from public, anon, authenticated;
grant execute on function public.claim_finance_report_export_jobs(integer, boolean) to service_role;

insert into storage.buckets(id, name, public, allowed_mime_types)
values (
  'finance-report-exports',
  'finance-report-exports',
  false,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/csv'
  ]
)
on conflict (id) do update set
  public = false,
  allowed_mime_types = excluded.allowed_mime_types;

create policy finance_report_exports_storage_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'finance-report-exports'
    and (select public.has_finance_permission('finance.report.export'))
  );
