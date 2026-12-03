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
    select id, name, opening_balance, opening_balance_date
    from public.finance_accounts
    where p_account_id is null or id = p_account_id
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
