-- Reconcile the live finance schema with the application write contract.
-- The finance foundation was created outside migration history, so this migration
-- is additive and does not replay its table creation or alter existing records.

alter table public.finance_transactions
  add column if not exists posted_by uuid references public.agency_members(id) on delete restrict,
  add column if not exists posted_at timestamptz;

create or replace function public.guard_finance_transaction_transition()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'draft' and new.status = 'draft' then
    if not (select public.has_finance_permission('finance.transaction.edit_draft'))
      or (to_jsonb(new) - array['transaction_date','description','amount','account_id',
        'destination_account_id','category_id','client_id','project_reference','payment_method',
        'reference_number','notes','updated_at'])
        is distinct from (to_jsonb(old) - array['transaction_date','description','amount','account_id',
        'destination_account_id','category_id','client_id','project_reference','payment_method',
        'reference_number','notes','updated_at']) then
      raise exception 'finance_draft_update_not_allowed';
    end if;
    if new.amount <= 0 or length(trim(new.description)) not between 1 and 500
      or new.transaction_date > (now() at time zone 'Asia/Jakarta')::date
      or not exists (select 1 from public.finance_accounts a where a.id = new.account_id
        and a.status = 'active' and new.transaction_date >= a.opening_balance_date) then
      raise exception 'finance_account_or_date_invalid';
    end if;
    if new.transaction_type = 'transfer' then
      if new.destination_account_id is null or new.destination_account_id = new.account_id
        or new.category_id is not null or new.client_id is not null
        or not exists (select 1 from public.finance_accounts source
          join public.finance_accounts destination on destination.id = new.destination_account_id
          where source.id = new.account_id and source.status = 'active'
            and destination.status = 'active' and source.currency = destination.currency
            and new.transaction_date >= source.opening_balance_date
            and new.transaction_date >= destination.opening_balance_date) then
        raise exception 'invalid_finance_transfer';
      end if;
    elsif new.destination_account_id is not null or new.category_id is null
      or not exists (select 1 from public.finance_categories c where c.id = new.category_id
        and c.status = 'active' and c.category_type = new.transaction_type) then
      raise exception 'invalid_finance_category_or_destination';
    end if;
  elsif old.status = 'draft' and new.status = 'posted' then
    if not (select public.has_finance_permission('finance.transaction.post'))
      or (to_jsonb(new) - array['status','posted_by','posted_at','updated_at'])
        is distinct from (to_jsonb(old) - array['status','posted_by','posted_at','updated_at']) then
      raise exception 'finance_post_transition_not_allowed';
    end if;
    new.posted_by := (select auth.uid());
    new.posted_at := now();
  elsif old.status = 'posted' and new.status = 'voided' then
    if not (select public.has_finance_permission('finance.transaction.void'))
      or (to_jsonb(new) - array['status','void_reason','voided_by','voided_at','updated_at'])
        is distinct from (to_jsonb(old) - array['status','void_reason','voided_by','voided_at','updated_at']) then
      raise exception 'finance_void_transition_not_allowed';
    end if;
    new.voided_by := (select auth.uid());
    new.voided_at := now();
  else
    raise exception 'invalid_finance_transaction_transition';
  end if;
  return new;
end;
$$;

drop trigger if exists finance_transactions_guard_transition on public.finance_transactions;
create trigger finance_transactions_guard_transition
  before update on public.finance_transactions
  for each row execute function public.guard_finance_transaction_transition();

create or replace function public.post_finance_transaction(p_transaction_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  changed_id uuid;
begin
  if actor_id is null then raise exception 'finance_authentication_required'; end if;
  if not (select public.has_finance_permission('finance.transaction.post')) then
    raise exception 'finance_transaction_post_permission_required';
  end if;

  update public.finance_transactions
    set status = 'posted'
    where id = p_transaction_id and status = 'draft'
    returning id into changed_id;
  if changed_id is null then raise exception 'finance_draft_not_found_or_already_posted'; end if;
end;
$$;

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
declare
  actor_id uuid := (select auth.uid());
  saved_id uuid;
begin
  if actor_id is null then raise exception 'finance_authentication_required'; end if;
  if not (select public.has_finance_permission('finance.transaction.write')) then
    raise exception 'finance_transaction_write_permission_required';
  end if;
  if p_post_immediately and not (select public.has_finance_permission('finance.transaction.post')) then
    raise exception 'finance_transaction_post_permission_required';
  end if;
  if p_id is null or p_idempotency_key is null or p_transaction_type is null
    or p_transaction_type not in ('income','expense','transfer')
    or p_transaction_date is null or length(trim(coalesce(p_description,''))) not between 1 and 500
    or p_amount is null or p_amount <= 0 or p_account_id is null then
    raise exception 'invalid_finance_transaction';
  end if;
  if p_transaction_type = 'transfer' then
    if p_destination_account_id is null or p_destination_account_id = p_account_id or p_category_id is not null or p_client_id is not null then
      raise exception 'invalid_finance_transfer';
    end if;
  elsif p_destination_account_id is not null or p_category_id is null then
    raise exception 'invalid_finance_category_or_destination';
  end if;

  insert into public.finance_transactions (
    id, transaction_type, transaction_date, description, amount, account_id,
    destination_account_id, category_id, client_id, project_reference,
    payment_method, reference_number, notes, receipt_document_id,
    status, idempotency_key, created_by
  ) values (
    p_id, p_transaction_type, p_transaction_date, trim(p_description), p_amount, p_account_id,
    p_destination_account_id, p_category_id, p_client_id, nullif(trim(coalesce(p_project_reference,'')),''),
    nullif(trim(coalesce(p_payment_method,'')),''), nullif(trim(coalesce(p_reference_number,'')),''),
    coalesce(p_notes,''), p_receipt_document_id, 'draft', p_idempotency_key, actor_id
  ) on conflict (created_by, idempotency_key) do nothing
  returning id into saved_id;

  if saved_id is null then
    select id into saved_id from public.finance_transactions
      where created_by = actor_id and idempotency_key = p_idempotency_key;
    if saved_id is null then raise exception 'finance_idempotency_conflict'; end if;
  end if;

  if p_post_immediately and exists (
    select 1 from public.finance_transactions where id = saved_id and status = 'draft'
  ) then
    perform public.post_finance_transaction(saved_id);
  end if;
  return saved_id;
end;
$$;

create or replace function public.get_finance_transaction_summary(p_start date, p_end date)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  result jsonb;
begin
  if not ((select public.has_finance_permission('finance.read'))
    or (select public.has_finance_permission('finance.report.read'))) then
    raise exception 'finance_read_permission_required';
  end if;
  if p_start is null or p_end is null or p_end < p_start then
    raise exception 'invalid_finance_period';
  end if;

  select jsonb_build_object(
    'income', coalesce(sum(amount) filter (where transaction_type = 'income'), 0)::text,
    'expenses', coalesce(sum(amount) filter (where transaction_type = 'expense'), 0)::text,
    'net', (coalesce(sum(amount) filter (where transaction_type = 'income'), 0)
      - coalesce(sum(amount) filter (where transaction_type = 'expense'), 0))::text,
    'transaction_count', count(*)
  ) into result
  from public.finance_transactions
  where status = 'posted' and transaction_date between p_start and p_end;
  return result;
end;
$$;

drop policy if exists finance_transactions_edit_draft on public.finance_transactions;
create policy finance_transactions_edit_draft on public.finance_transactions
  for update to authenticated
  using ((select public.has_finance_permission('finance.transaction.edit_draft')) and status = 'draft')
  with check ((select public.has_finance_permission('finance.transaction.edit_draft')) and status = 'draft');

drop policy if exists finance_transactions_post on public.finance_transactions;
create policy finance_transactions_post on public.finance_transactions
  for update to authenticated
  using ((select public.has_finance_permission('finance.transaction.post')) and status = 'draft')
  with check ((select public.has_finance_permission('finance.transaction.post'))
    and status = 'posted' and posted_by = (select auth.uid()) and posted_at is not null);

revoke all on function public.create_finance_transaction(uuid,text,date,text,numeric,uuid,uuid,uuid,uuid,text,text,text,text,uuid,uuid,boolean) from public, anon;
revoke all on function public.post_finance_transaction(uuid) from public, anon;
revoke all on function public.get_finance_transaction_summary(date,date) from public, anon;
revoke all on function public.guard_finance_transaction_transition() from public, anon;
grant execute on function public.create_finance_transaction(uuid,text,date,text,numeric,uuid,uuid,uuid,uuid,text,text,text,text,uuid,uuid,boolean) to authenticated;
grant execute on function public.post_finance_transaction(uuid) to authenticated;
grant execute on function public.get_finance_transaction_summary(date,date) to authenticated;
