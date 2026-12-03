create table if not exists public.finance_permission_grants (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.agency_members(id) on delete restrict,
  capability text not null check (capability in (
    'finance.read',
    'finance.account.read',
    'finance.account.manage',
    'finance.transaction.write',
    'finance.transaction.edit_draft',
    'finance.transaction.post',
    'finance.transaction.void',
    'finance.report.read',
    'finance.report.export'
  )),
  granted_by uuid not null references public.agency_members(id) on delete restrict,
  granted_at timestamptz not null default now(),
  revoked_by uuid references public.agency_members(id) on delete restrict,
  revoked_at timestamptz,
  check ((revoked_at is null) = (revoked_by is null))
);

create unique index if not exists finance_permission_grants_active_unique
  on public.finance_permission_grants(member_id, capability) where revoked_at is null;
create index if not exists finance_permission_grants_member_idx
  on public.finance_permission_grants(member_id, capability, revoked_at);

create or replace function public.can_manage_finance_permissions()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.agency_members m
    where m.id = (select auth.uid()) and m.is_active and m.role = 'owner'
  );
$$;

create or replace function public.has_finance_permission(p_capability text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.agency_members m
    join public.finance_permission_grants g on g.member_id = m.id
    where m.id = (select auth.uid())
      and m.is_active
      and g.capability = p_capability
      and g.revoked_at is null
  );
$$;

revoke all on function public.can_manage_finance_permissions() from public, anon;
revoke all on function public.has_finance_permission(text) from public, anon;
grant execute on function public.can_manage_finance_permissions() to authenticated;
grant execute on function public.has_finance_permission(text) to authenticated;

create table if not exists public.finance_accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  account_type text not null check (account_type in ('cash', 'bank', 'e_wallet', 'other')),
  masked_identifier text check (masked_identifier is null or length(masked_identifier) <= 80),
  currency text not null default 'IDR' check (currency = 'IDR'),
  opening_balance numeric(20,2) not null default 0 check (opening_balance = trunc(opening_balance)),
  opening_balance_date date not null,
  description text not null default '' check (length(description) <= 1000),
  status text not null default 'active' check (status in ('active', 'inactive', 'archived')),
  created_by uuid not null references public.agency_members(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.finance_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 100),
  category_type text not null check (category_type in ('income', 'expense')),
  description text not null default '' check (length(description) <= 500),
  status text not null default 'active' check (status in ('active', 'archived')),
  created_by uuid references public.agency_members(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists finance_categories_name_type_unique
  on public.finance_categories(category_type, lower(name));

create table if not exists public.finance_transactions (
  id uuid primary key default gen_random_uuid(),
  transaction_number text not null default '' unique,
  transaction_type text not null check (transaction_type in ('income', 'expense', 'transfer')),
  transaction_date date not null,
  description text not null check (length(trim(description)) between 1 and 500),
  amount numeric(20,2) not null check (amount > 0 and amount = trunc(amount)),
  account_id uuid references public.finance_accounts(id) on delete restrict,
  destination_account_id uuid references public.finance_accounts(id) on delete restrict,
  category_id uuid references public.finance_categories(id) on delete restrict,
  client_id uuid references public.clients(id) on delete restrict,
  project_reference text check (project_reference is null or length(project_reference) <= 160),
  payment_method text check (payment_method is null or length(payment_method) <= 80),
  reference_number text check (reference_number is null or length(reference_number) <= 120),
  notes text not null default '' check (length(notes) <= 4000),
  receipt_document_id uuid references public.agency_documents(id) on delete restrict,
  status text not null default 'draft' check (status in ('draft', 'posted', 'voided')),
  posted_by uuid references public.agency_members(id) on delete restrict,
  posted_at timestamptz,
  void_reason text,
  voided_by uuid references public.agency_members(id) on delete restrict,
  voided_at timestamptz,
  idempotency_key uuid not null,
  created_by uuid not null references public.agency_members(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (transaction_type in ('income', 'expense') and account_id is not null and destination_account_id is null and category_id is not null)
    or
    (transaction_type = 'transfer' and account_id is not null and destination_account_id is not null and account_id <> destination_account_id and category_id is null)
  ),
  check (
    (status = 'draft' and posted_by is null and posted_at is null and void_reason is null and voided_by is null and voided_at is null)
    or
    (status = 'posted' and posted_by is not null and posted_at is not null and void_reason is null and voided_by is null and voided_at is null)
    or
    (status = 'voided' and posted_by is not null and posted_at is not null and length(trim(coalesce(void_reason, ''))) > 0 and voided_by is not null and voided_at is not null)
  )
);

create unique index if not exists finance_transactions_idempotency_unique
  on public.finance_transactions(created_by, idempotency_key);
create index if not exists finance_transactions_date_idx on public.finance_transactions(transaction_date desc, id desc);
create index if not exists finance_transactions_type_idx on public.finance_transactions(transaction_type, transaction_date desc);
create index if not exists finance_transactions_account_idx on public.finance_transactions(account_id, transaction_date desc);
create index if not exists finance_transactions_destination_idx on public.finance_transactions(destination_account_id, transaction_date desc);
create index if not exists finance_transactions_category_idx on public.finance_transactions(category_id, transaction_date desc);
create index if not exists finance_transactions_client_idx on public.finance_transactions(client_id, transaction_date desc);
create index if not exists finance_transactions_status_idx on public.finance_transactions(status, transaction_date desc);

create table if not exists public.finance_audit_logs (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.finance_transactions(id) on delete restrict,
  actor_id uuid references public.agency_members(id) on delete set null,
  action text not null check (action in ('created', 'updated', 'posted', 'voided')),
  old_values jsonb,
  new_values jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists finance_audit_logs_transaction_idx
  on public.finance_audit_logs(transaction_id, created_at desc);

create table if not exists public.finance_report_export_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.agency_members(id) on delete restrict,
  report_type text not null check (report_type in ('profit_loss', 'cash_flow', 'income', 'expense', 'account')),
  file_format text not null check (file_format in ('csv', 'xlsx', 'pdf')),
  period_start date not null,
  period_end date not null,
  filters jsonb not null default '{}'::jsonb check (jsonb_typeof(filters) = 'object'),
  created_at timestamptz not null default now(),
  check (period_end >= period_start)
);
create index if not exists finance_report_export_logs_actor_idx
  on public.finance_report_export_logs(actor_id, created_at desc);

create or replace function public.guard_finance_permission_grant_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.revoked_at is not null
    or (to_jsonb(new) - array['revoked_by','revoked_at'])
      is distinct from (to_jsonb(old) - array['revoked_by','revoked_at'])
    or new.revoked_by is distinct from (select auth.uid())
    or new.revoked_at is null then
    raise exception 'finance_permission_grant_is_immutable';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_finance_permission_grant_update() from public, anon, authenticated;
drop trigger if exists finance_permission_grants_guard_update on public.finance_permission_grants;
create trigger finance_permission_grants_guard_update before update on public.finance_permission_grants
  for each row execute function public.guard_finance_permission_grant_update();

create or replace function public.prepare_finance_account()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.created_by is distinct from (select auth.uid()) then raise exception 'finance_actor_mismatch'; end if;
    if new.opening_balance_date > (now() at time zone 'Asia/Jakarta')::date then raise exception 'future_account_opening_not_allowed'; end if;
  end if;
  return new;
end;
$$;
revoke all on function public.prepare_finance_account() from public, anon, authenticated;

create or replace function public.prepare_finance_transaction()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  source public.finance_accounts%rowtype;
  destination public.finance_accounts%rowtype;
  category_kind text;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft'
      or new.posted_by is not null
      or new.posted_at is not null then
      raise exception 'finance_transaction_must_start_as_draft';
    end if;
    if new.transaction_number is null or new.transaction_number = '' then
      new.transaction_number := 'FIN-' || upper(substr(replace(new.id::text, '-', ''), 1, 12));
    end if;
    if new.created_by is distinct from (select auth.uid()) then raise exception 'finance_actor_mismatch'; end if;
  else
    if old.status = 'draft' and new.status = 'draft' then
      if not (select public.has_finance_permission('finance.transaction.edit_draft'))
        or (to_jsonb(new) - array[
          'transaction_type','transaction_date','description','amount','account_id','destination_account_id',
          'category_id','client_id','project_reference','payment_method','reference_number','notes',
          'receipt_document_id','updated_at'
        ]) is distinct from (to_jsonb(old) - array[
          'transaction_type','transaction_date','description','amount','account_id','destination_account_id',
          'category_id','client_id','project_reference','payment_method','reference_number','notes',
          'receipt_document_id','updated_at'
        ]) then
        raise exception 'finance_draft_edit_not_allowed';
      end if;
    elsif old.status = 'draft' and new.status = 'posted' then
      if not (select public.has_finance_permission('finance.transaction.post'))
        or (to_jsonb(new) - array['status','posted_by','posted_at','updated_at'])
          is distinct from (to_jsonb(old) - array['status','posted_by','posted_at','updated_at']) then
        raise exception 'finance_transaction_post_not_allowed';
      end if;
      new.posted_by := (select auth.uid());
      new.posted_at := now();
    elsif old.status = 'posted' and new.status = 'voided' then
      if not (select public.has_finance_permission('finance.transaction.void'))
        or (to_jsonb(new) - array['status','void_reason','voided_by','voided_at','updated_at'])
          is distinct from (to_jsonb(old) - array['status','void_reason','voided_by','voided_at','updated_at'])
        or length(trim(coalesce(new.void_reason, ''))) = 0 then
        raise exception 'posted_finance_transaction_is_immutable';
      end if;
      new.voided_by := (select auth.uid());
      new.voided_at := now();
    else
      raise exception 'posted_finance_transaction_is_immutable';
    end if;
  end if;

  if new.status in ('draft', 'posted') and new.transaction_date > (now() at time zone 'Asia/Jakarta')::date then
    raise exception 'future_finance_transaction_not_allowed';
  end if;
  if new.status in ('draft', 'posted') then
    if new.receipt_document_id is not null and not exists (
      select 1 from public.agency_documents d
      where d.id = new.receipt_document_id
        and d.category_id = 'finance'
        and d.uploaded_by = (select auth.uid())
        and d.archived_at is null
    ) then
      raise exception 'finance_receipt_not_owned_or_active';
    end if;
    select * into source from public.finance_accounts where id = new.account_id;
    if not found or source.status <> 'active' then raise exception 'finance_account_not_active'; end if;
    if new.transaction_date < source.opening_balance_date then raise exception 'transaction_before_account_opening'; end if;

    if new.transaction_type = 'transfer' then
      select * into destination from public.finance_accounts where id = new.destination_account_id;
      if not found or destination.status <> 'active' then raise exception 'finance_destination_account_not_active'; end if;
      if destination.currency <> source.currency then raise exception 'finance_transfer_currency_mismatch'; end if;
      if new.transaction_date < destination.opening_balance_date then raise exception 'transfer_before_destination_opening'; end if;
    elsif new.category_id is not null then
      select category_type into category_kind from public.finance_categories
        where id = new.category_id and status = 'active';
      if category_kind is distinct from new.transaction_type then raise exception 'finance_category_type_mismatch'; end if;
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.prepare_finance_transaction() from public, anon, authenticated;

create or replace function public.audit_finance_transaction()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  event_action text;
  previous_values jsonb;
begin
  if tg_op = 'INSERT' then
    event_action := 'created';
    previous_values := null;
  elsif old.status = 'draft' and new.status = 'draft' then
    event_action := 'updated';
    previous_values := to_jsonb(old);
  elsif old.status = 'draft' and new.status = 'posted' then
    event_action := 'posted';
    previous_values := to_jsonb(old);
  else
    event_action := 'voided';
    previous_values := to_jsonb(old);
  end if;

  insert into public.finance_audit_logs(transaction_id, actor_id, action, old_values, new_values)
  values (
    new.id,
    (select auth.uid()),
    event_action,
    previous_values,
    to_jsonb(new)
  );
  return new;
end;
$$;
revoke all on function public.audit_finance_transaction() from public, anon, authenticated;

drop trigger if exists finance_transactions_prepare on public.finance_transactions;
create trigger finance_transactions_prepare
  before insert or update on public.finance_transactions
  for each row execute function public.prepare_finance_transaction();
drop trigger if exists finance_transactions_audit on public.finance_transactions;
create trigger finance_transactions_audit
  after insert or update on public.finance_transactions
  for each row execute function public.audit_finance_transaction();

create or replace function public.create_finance_transaction(
  p_id uuid,
  p_transaction_type text,
  p_transaction_date date,
  p_description text,
  p_amount numeric,
  p_account_id uuid,
  p_destination_account_id uuid,
  p_category_id uuid,
  p_client_id uuid,
  p_project_reference text,
  p_payment_method text,
  p_reference_number text,
  p_notes text,
  p_receipt_document_id uuid,
  p_idempotency_key uuid,
  p_post_immediately boolean default false
)
returns uuid
language plpgsql
set search_path = ''
as $$
begin
  insert into public.finance_transactions(
    id, transaction_type, transaction_date, description, amount, account_id,
    destination_account_id, category_id, client_id, project_reference,
    payment_method, reference_number, notes, receipt_document_id,
    idempotency_key, created_by, status
  ) values (
    p_id, p_transaction_type, p_transaction_date, p_description, p_amount, p_account_id,
    p_destination_account_id, p_category_id, p_client_id, p_project_reference,
    p_payment_method, p_reference_number, coalesce(p_notes, ''), p_receipt_document_id,
    p_idempotency_key, (select auth.uid()), 'draft'
  );

  if p_post_immediately then
    update public.finance_transactions set status = 'posted' where id = p_id;
  end if;

  return p_id;
end;
$$;
revoke all on function public.create_finance_transaction(uuid, text, date, text, numeric, uuid, uuid, uuid, uuid, text, text, text, text, uuid, uuid, boolean) from public, anon;
grant execute on function public.create_finance_transaction(uuid, text, date, text, numeric, uuid, uuid, uuid, uuid, text, text, text, text, uuid, uuid, boolean) to authenticated;

create or replace function public.post_finance_transaction(p_transaction_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  update public.finance_transactions set status = 'posted'
  where id = p_transaction_id and status = 'draft';
  if not found then raise exception 'finance_draft_not_found'; end if;
end;
$$;
revoke all on function public.post_finance_transaction(uuid) from public, anon;
grant execute on function public.post_finance_transaction(uuid) to authenticated;
drop trigger if exists finance_accounts_set_updated_at on public.finance_accounts;
create trigger finance_accounts_set_updated_at before update on public.finance_accounts
  for each row execute function public.set_updated_at();
drop trigger if exists finance_accounts_prepare on public.finance_accounts;
create trigger finance_accounts_prepare before insert on public.finance_accounts
  for each row execute function public.prepare_finance_account();
drop trigger if exists finance_categories_set_updated_at on public.finance_categories;
create trigger finance_categories_set_updated_at before update on public.finance_categories
  for each row execute function public.set_updated_at();

create or replace function public.guard_finance_account_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.created_by is distinct from old.created_by then raise exception 'finance_account_creator_is_immutable'; end if;
  if (new.opening_balance, new.opening_balance_date, new.currency)
    is distinct from (old.opening_balance, old.opening_balance_date, old.currency)
    and exists (
      select 1 from public.finance_transactions t
      where t.account_id = old.id or t.destination_account_id = old.id
    ) then
    raise exception 'finance_account_opening_is_immutable_after_transactions';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_finance_account_update() from public, anon, authenticated;
drop trigger if exists finance_accounts_guard_update on public.finance_accounts;
create trigger finance_accounts_guard_update before update on public.finance_accounts
  for each row execute function public.guard_finance_account_update();

create or replace function public.guard_finance_category_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.created_by is distinct from old.created_by then raise exception 'finance_category_creator_is_immutable'; end if;
  if new.category_type is distinct from old.category_type
    and exists (select 1 from public.finance_transactions t where t.category_id = old.id) then
    raise exception 'finance_category_type_is_immutable_after_use';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_finance_category_update() from public, anon, authenticated;
drop trigger if exists finance_categories_guard_update on public.finance_categories;
create trigger finance_categories_guard_update before update on public.finance_categories
  for each row execute function public.guard_finance_category_update();

create or replace view public.finance_account_balances
with (security_invoker = true)
as
select
  a.id,
  a.name,
  a.account_type,
  a.masked_identifier,
  a.currency,
  a.opening_balance,
  a.opening_balance_date,
  a.status,
  a.opening_balance
    + coalesce(sum(case
        when t.status = 'posted' and t.transaction_type = 'income' and t.account_id = a.id then t.amount
        when t.status = 'posted' and t.transaction_type = 'expense' and t.account_id = a.id then -t.amount
        when t.status = 'posted' and t.transaction_type = 'transfer' and t.account_id = a.id then -t.amount
        when t.status = 'posted' and t.transaction_type = 'transfer' and t.destination_account_id = a.id then t.amount
        else 0
      end), 0) as current_balance
from public.finance_accounts a
left join public.finance_transactions t
  on (t.account_id = a.id or t.destination_account_id = a.id)
  and t.transaction_date >= a.opening_balance_date
group by a.id;

create or replace function public.get_finance_overview(p_start date, p_end date, p_bucket text default 'day')
returns jsonb
language plpgsql stable
set search_path = ''
as $$
declare result jsonb;
begin
  if not ((select public.has_finance_permission('finance.read')) or (select public.has_finance_permission('finance.report.read'))) then raise exception 'finance_read_permission_required'; end if;
  if p_start is null or p_end is null or p_end < p_start then raise exception 'invalid_finance_period'; end if;
  if p_bucket not in ('day', 'week', 'month') then raise exception 'invalid_finance_bucket'; end if;

  select jsonb_build_object(
    'total_balance', coalesce((select sum(current_balance)::text from public.finance_account_balances where status = 'active'), '0'),
    'active_account_count', (select count(*) from public.finance_accounts where status = 'active'),
    'income', coalesce((select sum(amount)::text from public.finance_transactions
      where status = 'posted' and transaction_type = 'income' and transaction_date between p_start and p_end), '0'),
    'expenses', coalesce((select sum(amount)::text from public.finance_transactions
      where status = 'posted' and transaction_type = 'expense' and transaction_date between p_start and p_end), '0'),
    'net', (
      coalesce((select sum(amount) from public.finance_transactions
        where status = 'posted' and transaction_type = 'income' and transaction_date between p_start and p_end), 0)
      - coalesce((select sum(amount) from public.finance_transactions
        where status = 'posted' and transaction_type = 'expense' and transaction_date between p_start and p_end), 0)
    )::text,
    'income_by_category', coalesce((
      select jsonb_agg(jsonb_build_object('label', c.name, 'amount', x.total::text) order by x.total desc)
      from (select category_id, sum(amount) total from public.finance_transactions
        where status = 'posted' and transaction_type = 'income' and transaction_date between p_start and p_end
        group by category_id) x join public.finance_categories c on c.id = x.category_id
    ), '[]'::jsonb),
    'expenses_by_category', coalesce((
      select jsonb_agg(jsonb_build_object('label', c.name, 'amount', x.total::text) order by x.total desc)
      from (select category_id, sum(amount) total from public.finance_transactions
        where status = 'posted' and transaction_type = 'expense' and transaction_date between p_start and p_end
        group by category_id) x join public.finance_categories c on c.id = x.category_id
    ), '[]'::jsonb),
    'income_by_client', coalesce((
      select jsonb_agg(jsonb_build_object('label', coalesce(c.brand_name, 'Tanpa client'), 'amount', x.total::text) order by x.total desc)
      from (select client_id, sum(amount) total from public.finance_transactions
        where status = 'posted' and transaction_type = 'income' and transaction_date between p_start and p_end
        group by client_id) x left join public.clients c on c.id = x.client_id
    ), '[]'::jsonb),
    'trend', coalesce((
      select jsonb_agg(jsonb_build_object(
        'date', x.bucket_date::text,
        'income', x.income::text,
        'expenses', x.expenses::text,
        'net', (x.income - x.expenses)::text
      ) order by x.bucket_date)
      from (
        select date_trunc(p_bucket, transaction_date::timestamp)::date bucket_date,
          sum(amount) filter (where transaction_type = 'income') income,
          sum(amount) filter (where transaction_type = 'expense') expenses
        from public.finance_transactions
        where status = 'posted' and transaction_type in ('income','expense')
          and transaction_date between p_start and p_end
        group by 1
      ) x
    ), '[]'::jsonb),
    'balances', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'name', name, 'account_type', account_type,
        'currency', currency, 'current_balance', current_balance::text
      ) order by name)
      from public.finance_account_balances where status = 'active'
    ), '[]'::jsonb),
    'recent', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'transaction_number', t.transaction_number, 'transaction_date', t.transaction_date::text,
        'description', t.description, 'transaction_type', t.transaction_type, 'amount', t.amount::text,
        'account_name', a.name, 'destination_account_name', d.name, 'category_name', c.name,
        'client_name', cl.brand_name
      ) order by t.transaction_date desc, t.created_at desc)
      from (
        select * from public.finance_transactions
        where status = 'posted' and transaction_date between p_start and p_end
        order by transaction_date desc, created_at desc limit 10
      ) t
      left join public.finance_accounts a on a.id = t.account_id
      left join public.finance_accounts d on d.id = t.destination_account_id
      left join public.finance_categories c on c.id = t.category_id
      left join public.clients cl on cl.id = t.client_id
    ), '[]'::jsonb),
    'negative_balances', coalesce((
      select jsonb_agg(jsonb_build_object('name', name, 'balance', current_balance::text))
      from public.finance_account_balances
      where status = 'active' and current_balance < 0
    ), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

create or replace function public.get_finance_cash_flow(
  p_start date,
  p_end date,
  p_account_id uuid default null,
  p_category_id uuid default null,
  p_client_id uuid default null,
  p_type text default null,
  p_bucket text default 'day'
)
returns jsonb
language plpgsql stable
set search_path = ''
as $$
declare result jsonb;
begin
  if not ((select public.has_finance_permission('finance.read')) or (select public.has_finance_permission('finance.report.read'))) then raise exception 'finance_read_permission_required'; end if;
  if p_start is null or p_end is null or p_end < p_start then raise exception 'invalid_finance_period'; end if;
  if p_type is not null and p_type not in ('income', 'expense', 'transfer') then raise exception 'invalid_finance_type'; end if;
  if p_bucket not in ('day', 'week', 'month') then raise exception 'invalid_finance_bucket'; end if;

  with selected_accounts as (
    select id, opening_balance, opening_balance_date
    from public.finance_accounts
    where status = 'active' and (p_account_id is null or id = p_account_id)
  ),
  opening_adjustments as (
    select coalesce(sum(opening_balance), 0) total
    from selected_accounts
    where opening_balance_date between p_start and p_end and opening_balance <> 0
  ),
  opening as (
    select coalesce(sum(a.opening_balance + coalesce(m.net, 0)), 0) total
    from selected_accounts a
    left join lateral (
      select sum(case
        when t.transaction_type = 'income' and t.account_id = a.id then t.amount
        when t.transaction_type = 'expense' and t.account_id = a.id then -t.amount
        when t.transaction_type = 'transfer' and t.account_id = a.id then -t.amount
        when t.transaction_type = 'transfer' and t.destination_account_id = a.id then t.amount
        else 0
      end) net
      from public.finance_transactions t
      where t.status = 'posted'
        and (t.account_id = a.id or t.destination_account_id = a.id)
        and t.transaction_date >= a.opening_balance_date
        and t.transaction_date < p_start
    ) m on a.opening_balance_date < p_start
    where a.opening_balance_date < p_start
  ),
  period_transactions as (
    select t.* from public.finance_transactions t
    where t.status = 'posted'
      and t.transaction_date between p_start and p_end
      and (p_account_id is null or t.account_id = p_account_id or t.destination_account_id = p_account_id)
      and (p_category_id is null or t.category_id = p_category_id)
      and (p_client_id is null or t.client_id = p_client_id)
      and (p_type is null or t.transaction_type = p_type)
  ),
  totals as (
    select
      coalesce(sum(case
        when transaction_type = 'income' then amount
        when transaction_type = 'transfer' and p_account_id is not null and destination_account_id = p_account_id then amount
        else 0
      end), 0) inflow,
      coalesce(sum(case
        when transaction_type = 'expense' then amount
        when transaction_type = 'transfer' and p_account_id is not null and account_id = p_account_id then amount
        else 0
      end), 0) outflow
    from period_transactions
  ),
  ledger_rows as (
    select
      t.id,
      t.transaction_date,
      t.created_at as sort_time,
      t.transaction_number,
      t.reference_number,
      t.status,
      t.description,
      t.transaction_type,
      t.amount,
      a.name account_name,
      d.name destination_account_name,
      c.name category_name,
      cl.brand_name client_name,
      case
        when t.transaction_type = 'income' then t.amount::text
        when t.transaction_type = 'transfer' and p_account_id is not null and t.destination_account_id = p_account_id then t.amount::text
        else '0' end cash_in,
      case
        when t.transaction_type = 'expense' then t.amount::text
        when t.transaction_type = 'transfer' and p_account_id is not null and t.account_id = p_account_id then t.amount::text
        else '0' end cash_out,
      '0'::text opening_balance_added
    from period_transactions t
    left join public.finance_accounts a on a.id = t.account_id
    left join public.finance_accounts d on d.id = t.destination_account_id
    left join public.finance_categories c on c.id = t.category_id
    left join public.clients cl on cl.id = t.client_id
    union all
    select
      a.id,
      a.opening_balance_date,
      a.opening_balance_date::timestamptz,
      null::text,
      null::text,
      null::text,
      'Saldo awal akun',
      'opening_balance',
      a.opening_balance,
      a.name,
      null::text,
      null::text,
      null::text,
      '0',
      '0',
      a.opening_balance::text
    from selected_accounts a
    where a.opening_balance_date between p_start and p_end and a.opening_balance <> 0
  )
  select jsonb_build_object(
    'opening_balance', opening.total::text,
    'opening_balance_added', opening_adjustments.total::text,
    'inflow', totals.inflow::text,
    'outflow', totals.outflow::text,
    'net', (totals.inflow - totals.outflow)::text,
    'closing_balance', (opening.total + opening_adjustments.total + totals.inflow - totals.outflow)::text,
    'trend', coalesce((
      select jsonb_agg(jsonb_build_object(
        'date', x.bucket_date::text, 'inflow', x.inflow::text, 'outflow', x.outflow::text,
        'net', (x.inflow - x.outflow)::text
      ) order by x.bucket_date)
      from (
        select date_trunc(p_bucket, t.transaction_date::timestamp)::date bucket_date,
          sum(case when t.transaction_type = 'income' then t.amount
            when t.transaction_type = 'transfer' and p_account_id is not null and t.destination_account_id = p_account_id then t.amount else 0 end) inflow,
          sum(case when t.transaction_type = 'expense' then t.amount
            when t.transaction_type = 'transfer' and p_account_id is not null and t.account_id = p_account_id then t.amount else 0 end) outflow
        from period_transactions t
        group by 1
      ) x
    ), '[]'::jsonb),
    'ledger', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'transaction_date', t.transaction_date::text, 'description', t.description,
        'transaction_number', t.transaction_number, 'reference_number', t.reference_number, 'status', t.status,
        'transaction_type', t.transaction_type, 'amount', t.amount::text,
        'account_name', t.account_name, 'destination_account_name', t.destination_account_name,
        'category_name', t.category_name, 'client_name', t.client_name,
        'cash_in', t.cash_in, 'cash_out', t.cash_out,
        'opening_balance_added', t.opening_balance_added
      ) order by t.transaction_date, t.sort_time, t.id)
      from ledger_rows t
    ), '[]'::jsonb)
  ) into result from opening cross join opening_adjustments cross join totals;
  return result;
end;
$$;

create or replace function public.get_finance_report(
  p_start date,
  p_end date,
  p_account_id uuid default null,
  p_category_id uuid default null,
  p_client_id uuid default null
)
returns jsonb
language plpgsql stable
set search_path = ''
as $$
declare result jsonb;
begin
  if not ((select public.has_finance_permission('finance.report.read')) or (select public.has_finance_permission('finance.read'))) then raise exception 'finance_report_permission_required'; end if;
  if p_start is null or p_end is null or p_end < p_start then raise exception 'invalid_finance_period'; end if;

  with filtered as (
    select t.* from public.finance_transactions t
    where t.status = 'posted' and t.transaction_date between p_start and p_end
      and (p_account_id is null or t.account_id = p_account_id or t.destination_account_id = p_account_id)
      and (p_category_id is null or t.category_id = p_category_id)
      and (p_client_id is null or t.client_id = p_client_id)
  ),
  summary as (
    select
      coalesce(sum(amount) filter (where transaction_type = 'income'), 0) income,
      coalesce(sum(amount) filter (where transaction_type = 'expense'), 0) expenses
    from filtered
  ),
  by_category as (
    select c.name, t.transaction_type, sum(t.amount) amount
    from filtered t join public.finance_categories c on c.id = t.category_id
    where t.transaction_type in ('income','expense')
    group by c.name, t.transaction_type
  ),
  by_client as (
    select coalesce(c.brand_name, 'Tanpa client') name, sum(t.amount) amount
    from filtered t left join public.clients c on c.id = t.client_id
    where t.transaction_type = 'income'
    group by c.brand_name
  ),
  account_rows as (
    select a.id, a.name, a.account_type,
      case when a.opening_balance_date < p_start then a.opening_balance + coalesce((
        select sum(case
          when t.transaction_type = 'income' and t.account_id = a.id then t.amount
          when t.transaction_type = 'expense' and t.account_id = a.id then -t.amount
          when t.transaction_type = 'transfer' and t.account_id = a.id then -t.amount
          when t.transaction_type = 'transfer' and t.destination_account_id = a.id then t.amount
          else 0 end)
        from public.finance_transactions t
        where t.status = 'posted' and t.transaction_date >= a.opening_balance_date and t.transaction_date < p_start
          and (t.account_id = a.id or t.destination_account_id = a.id)
          and (p_category_id is null or t.category_id = p_category_id)
          and (p_client_id is null or t.client_id = p_client_id)
      ), 0) else 0 end opening_balance,
      case when a.opening_balance_date between p_start and p_end then a.opening_balance else 0 end opening_balance_added,
      coalesce(sum(t.amount) filter (where t.transaction_type = 'income' and t.account_id = a.id), 0) income,
      coalesce(sum(t.amount) filter (where t.transaction_type = 'expense' and t.account_id = a.id), 0) expenses,
      coalesce(sum(t.amount) filter (where t.transaction_type = 'transfer' and t.destination_account_id = a.id), 0) transfer_in,
      coalesce(sum(t.amount) filter (where t.transaction_type = 'transfer' and t.account_id = a.id), 0) transfer_out,
      coalesce(sum(t.amount) filter (where t.transaction_type = 'income' and t.account_id = a.id), 0)
        - coalesce(sum(t.amount) filter (where t.transaction_type = 'expense' and t.account_id = a.id), 0)
        + coalesce(sum(t.amount) filter (where t.transaction_type = 'transfer' and t.destination_account_id = a.id), 0)
        - coalesce(sum(t.amount) filter (where t.transaction_type = 'transfer' and t.account_id = a.id), 0) period_net
    from public.finance_accounts a
    left join filtered t on t.account_id = a.id or t.destination_account_id = a.id
    where p_account_id is null or a.id = p_account_id
    group by a.id
  )
  select jsonb_build_object(
    'income', summary.income::text,
    'expenses', summary.expenses::text,
    'net_result', (summary.income - summary.expenses)::text,
    'income_by_category', coalesce((
      select jsonb_agg(jsonb_build_object('label', name, 'amount', amount::text) order by amount desc)
      from by_category where transaction_type = 'income'
    ), '[]'::jsonb),
    'expense_by_category', coalesce((
      select jsonb_agg(jsonb_build_object('label', name, 'amount', amount::text) order by amount desc)
      from by_category where transaction_type = 'expense'
    ), '[]'::jsonb),
    'income_by_client', coalesce((
      select jsonb_agg(jsonb_build_object('label', name, 'amount', amount::text) order by amount desc) from by_client
    ), '[]'::jsonb),
    'account_report', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'name', name, 'account_type', account_type,
        'opening_balance', opening_balance::text, 'opening_balance_added', opening_balance_added::text,
        'income', income::text, 'expenses', expenses::text,
        'transfer_in', transfer_in::text, 'transfer_out', transfer_out::text,
        'closing_balance', (opening_balance + opening_balance_added + period_net)::text
      ) order by name) from account_rows
    ), '[]'::jsonb)
  ) into result from summary;
  return result;
end;
$$;

revoke all on function public.get_finance_overview(date, date, text) from public, anon;
revoke all on function public.get_finance_cash_flow(date, date, uuid, uuid, uuid, text, text) from public, anon;
revoke all on function public.get_finance_report(date, date, uuid, uuid, uuid) from public, anon;
grant execute on function public.get_finance_overview(date, date, text) to authenticated;
grant execute on function public.get_finance_cash_flow(date, date, uuid, uuid, uuid, text, text) to authenticated;
grant execute on function public.get_finance_report(date, date, uuid, uuid, uuid) to authenticated;

alter table public.finance_permission_grants enable row level security;
alter table public.finance_accounts enable row level security;
alter table public.finance_categories enable row level security;
alter table public.finance_transactions enable row level security;
alter table public.finance_audit_logs enable row level security;
alter table public.finance_report_export_logs enable row level security;

revoke all on public.finance_permission_grants, public.finance_accounts, public.finance_categories,
  public.finance_transactions, public.finance_audit_logs, public.finance_report_export_logs from anon, authenticated;
grant select, insert, update on public.finance_permission_grants to authenticated;
grant select, insert, update on public.finance_accounts, public.finance_categories to authenticated;
grant select, insert, update on public.finance_transactions to authenticated;
grant select on public.finance_audit_logs, public.finance_account_balances to authenticated;
grant select, insert on public.finance_report_export_logs to authenticated;

create policy finance_permission_grants_read on public.finance_permission_grants
  for select to authenticated
  using (member_id = (select auth.uid()) or (select public.can_manage_finance_permissions()));
create policy finance_permission_grants_create on public.finance_permission_grants
  for insert to authenticated
  with check ((select public.can_manage_finance_permissions())
    and granted_by = (select auth.uid())
    and exists (select 1 from public.agency_members m where m.id = member_id and m.is_active));
create policy finance_permission_grants_revoke on public.finance_permission_grants
  for update to authenticated
  using ((select public.can_manage_finance_permissions()) and revoked_at is null)
  with check ((select public.can_manage_finance_permissions()) and revoked_by = (select auth.uid()) and revoked_at is not null);

create policy finance_accounts_read on public.finance_accounts
  for select to authenticated
  using ((select public.has_finance_permission('finance.account.read'))
    or (select public.has_finance_permission('finance.account.manage'))
    or (select public.has_finance_permission('finance.transaction.write'))
    or (select public.has_finance_permission('finance.read'))
    or (select public.has_finance_permission('finance.report.read')));
create policy finance_accounts_create on public.finance_accounts
  for insert to authenticated
  with check ((select public.has_finance_permission('finance.account.manage')) and created_by = (select auth.uid()));
create policy finance_accounts_update on public.finance_accounts
  for update to authenticated
  using ((select public.has_finance_permission('finance.account.manage')))
  with check ((select public.has_finance_permission('finance.account.manage')));

create policy finance_categories_read on public.finance_categories
  for select to authenticated
  using ((select public.has_finance_permission('finance.account.read'))
    or (select public.has_finance_permission('finance.account.manage'))
    or (select public.has_finance_permission('finance.transaction.write'))
    or (select public.has_finance_permission('finance.read'))
    or (select public.has_finance_permission('finance.report.read')));
create policy finance_categories_create on public.finance_categories
  for insert to authenticated
  with check ((select public.has_finance_permission('finance.account.manage')) and created_by = (select auth.uid()));
create policy finance_categories_update on public.finance_categories
  for update to authenticated
  using ((select public.has_finance_permission('finance.account.manage')))
  with check ((select public.has_finance_permission('finance.account.manage')));

create policy finance_transactions_read on public.finance_transactions
  for select to authenticated
  using ((select public.has_finance_permission('finance.read'))
    or (select public.has_finance_permission('finance.report.read'))
    or (select public.has_finance_permission('finance.account.read'))
    or (select public.has_finance_permission('finance.account.manage'))
    or (status = 'draft' and (
      (created_by = (select auth.uid()) and (select public.has_finance_permission('finance.transaction.write')))
      or (select public.has_finance_permission('finance.transaction.edit_draft'))
      or (select public.has_finance_permission('finance.transaction.post'))
    )));
create policy finance_transactions_create on public.finance_transactions
  for insert to authenticated
  with check ((select public.has_finance_permission('finance.transaction.write'))
    and created_by = (select auth.uid())
    and status = 'draft');
create policy finance_transactions_edit_draft on public.finance_transactions
  for update to authenticated
  using ((select public.has_finance_permission('finance.transaction.edit_draft')) and status = 'draft')
  with check ((select public.has_finance_permission('finance.transaction.edit_draft')) and status = 'draft');
create policy finance_transactions_post on public.finance_transactions
  for update to authenticated
  using ((select public.has_finance_permission('finance.transaction.post')) and status = 'draft')
  with check ((select public.has_finance_permission('finance.transaction.post')) and status = 'posted' and posted_by = (select auth.uid()));
create policy finance_transactions_void on public.finance_transactions
  for update to authenticated
  using ((select public.has_finance_permission('finance.transaction.void')) and status = 'posted')
  with check ((select public.has_finance_permission('finance.transaction.void')) and status = 'voided' and voided_by = (select auth.uid()));

create policy finance_audit_logs_read on public.finance_audit_logs
  for select to authenticated
  using ((select public.has_finance_permission('finance.read')));
create policy finance_report_export_logs_read on public.finance_report_export_logs
  for select to authenticated
  using ((select public.has_finance_permission('finance.report.read'))
    or (select public.has_finance_permission('finance.access.manage')));
create policy finance_report_export_logs_insert on public.finance_report_export_logs
  for insert to authenticated
  with check ((select public.has_finance_permission('finance.report.export')) and actor_id = (select auth.uid()));

insert into public.finance_categories(name, category_type, created_by)
select seed.name, seed.category_type, null::uuid
from (values
  ('Pendapatan Jasa Klien', 'income'),
  ('Pendapatan Produksi Konten', 'income'),
  ('Pendapatan Proyek Kreatif', 'income'),
  ('Pendapatan Campaign', 'income'),
  ('Pendapatan Lainnya', 'income'),
  ('Biaya Produksi', 'expense'),
  ('Operasional Studio', 'expense'),
  ('Software & Subscription', 'expense'),
  ('Transportasi', 'expense'),
  ('Peralatan', 'expense'),
  ('Freelance & Talent', 'expense'),
  ('Marketing', 'expense'),
  ('Administrasi', 'expense'),
  ('Pengeluaran Lainnya', 'expense')
) as seed(name, category_type)
on conflict (category_type, lower(name)) do nothing;
