create or replace function public.save_invoice_draft(
  p_invoice_id uuid,
  p_client_id uuid,
  p_client_package_id uuid,
  p_invoice_date date,
  p_due_date date,
  p_service_period text,
  p_service_period_start date,
  p_service_period_end date,
  p_discount numeric,
  p_tax_rate numeric,
  p_notes text,
  p_items jsonb,
  p_signature jsonb
) returns table(out_invoice_id uuid, out_invoice_number text)
language plpgsql security definer set search_path = '' as $$
declare
  allocated_number text;
  item jsonb;
  item_description text;
  item_quantity numeric;
  item_price numeric;
  stroke_value jsonb;
  point_value jsonb;
  point_count integer := 0;
  item_order integer := 0;
begin
  if not coalesce((select public.is_active_agency_member()),false) then raise exception 'active_agency_member_required'; end if;
  if p_client_id is null or not exists(select 1 from public.clients where id=p_client_id and status <> 'archived') then raise exception 'client_not_available'; end if;
  if p_due_date < p_invoice_date or (p_service_period_start is not null and p_service_period_end is not null and p_service_period_start > p_service_period_end) then raise exception 'invalid_invoice_period'; end if;
  if p_discount < 0 or p_tax_rate < 0 or p_tax_rate > 1 or p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 50 then raise exception 'invalid_invoice_values'; end if;
  if p_client_package_id is not null and not exists(select 1 from public.client_packages where id=p_client_package_id and client_id=p_client_id) then raise exception 'package_client_mismatch'; end if;
  if p_signature is null or jsonb_typeof(p_signature) is distinct from 'array' or jsonb_array_length(p_signature) > 20 or length(p_signature::text) > 32000 then raise exception 'invalid_invoice_signature'; end if;

  for stroke_value in select value from jsonb_array_elements(p_signature) loop
    if jsonb_typeof(stroke_value) is distinct from 'object' or jsonb_typeof(stroke_value->'points') is distinct from 'array' then
      raise exception 'invalid_invoice_signature';
    end if;
    if jsonb_array_length(stroke_value->'points') < 2 or jsonb_array_length(stroke_value->'points') > 250 then
      raise exception 'invalid_invoice_signature';
    end if;
    for point_value in select value from jsonb_array_elements(stroke_value->'points') loop
      if jsonb_typeof(point_value) is distinct from 'array' or jsonb_array_length(point_value) <> 2 then
        raise exception 'invalid_invoice_signature';
      end if;
      if jsonb_typeof(point_value->0) is distinct from 'number' or jsonb_typeof(point_value->1) is distinct from 'number' then
        raise exception 'invalid_invoice_signature';
      end if;
      if (point_value->>0)::numeric not between 0 and 480 or (point_value->>1)::numeric not between 0 and 120 then
        raise exception 'invalid_invoice_signature';
      end if;
      point_count := point_count + 1;
      if point_count > 1000 then raise exception 'invalid_invoice_signature'; end if;
    end loop;
  end loop;

  if p_invoice_id is null then
    select public.allocate_invoice_number() into allocated_number;
    insert into public.invoices(invoice_number,client_id,client_package_id,invoice_date,due_date,service_period,service_period_start,service_period_end,discount,tax_rate,notes,agency_snapshot,created_by)
    values(allocated_number,p_client_id,p_client_package_id,p_invoice_date,p_due_date,coalesce(p_service_period,''),p_service_period_start,p_service_period_end,p_discount,p_tax_rate,coalesce(p_notes,''),jsonb_build_object('signature_strokes',p_signature),(select auth.uid()))
    returning id into out_invoice_id;
  else
    perform 1 from public.invoices where id=p_invoice_id and created_by=(select auth.uid()) and status='draft' for update;
    if not found then raise exception 'editable_draft_invoice_not_found'; end if;
    update public.invoices set client_id=p_client_id,client_package_id=p_client_package_id,invoice_date=p_invoice_date,due_date=p_due_date,service_period=coalesce(p_service_period,''),service_period_start=p_service_period_start,service_period_end=p_service_period_end,discount=p_discount,tax_rate=p_tax_rate,notes=coalesce(p_notes,''),agency_snapshot=coalesce(agency_snapshot,'{}'::jsonb)||jsonb_build_object('signature_strokes',p_signature),updated_at=now()
      where id=p_invoice_id returning id,invoice_number into out_invoice_id,allocated_number;
    delete from public.invoice_items where invoice_id=out_invoice_id;
  end if;

  if allocated_number is null then select invoice_number into allocated_number from public.invoices where id=out_invoice_id; end if;
  for item in select value from jsonb_array_elements(p_items) loop
    item_description := nullif(trim(item->>'description'),'');
    item_quantity := (item->>'quantity')::numeric;
    item_price := (item->>'unit_price')::numeric;
    if item_description is null or length(item_description)>500 or item_quantity<=0 or item_quantity>100000 or item_price<0 or item_price>1000000000000 then raise exception 'invalid_invoice_item'; end if;
    insert into public.invoice_items(invoice_id,description,quantity,unit_price,sort_order)
    values(out_invoice_id,item_description,item_quantity,item_price,item_order);
    item_order := item_order+1;
  end loop;
  out_invoice_number := allocated_number;
  return next;
end
$$;
revoke all on function public.save_invoice_draft(uuid,uuid,uuid,date,date,text,date,date,numeric,numeric,text,jsonb,jsonb) from public, anon;
grant execute on function public.save_invoice_draft(uuid,uuid,uuid,date,date,text,date,date,numeric,numeric,text,jsonb,jsonb) to authenticated;

create or replace function public.finalize_invoice(p_invoice_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare i public.invoices%rowtype; c public.clients%rowtype; profile public.agency_billing_profiles%rowtype;
  subtotal_value numeric(14,2); discount_value numeric(14,2); tax_value numeric(14,2); total_value numeric(14,2); package_value jsonb;
begin
  if not coalesce((select public.is_active_agency_member()),false) then raise exception 'active_agency_member_required'; end if;
  select * into i from public.invoices where id=p_invoice_id and created_by=(select auth.uid()) for update;
  if not found or i.status<>'draft' then raise exception 'draft_invoice_not_found'; end if;
  if not exists(select 1 from public.invoice_items where invoice_id=i.id) then raise exception 'invoice_items_required'; end if;
  select * into profile from public.agency_billing_profiles where is_singleton=true;
  if not found or length(trim(profile.agency_name))=0 or length(trim(profile.address))=0 or length(trim(profile.bank_name))=0 or length(trim(profile.bank_account_number))=0 or length(trim(profile.bank_account_holder))=0 then raise exception 'agency_billing_profile_incomplete'; end if;
  if i.tax_rate>0 and (not coalesce((profile.tax_configuration->>'enabled')::boolean,false) or (profile.tax_configuration->>'rate')::numeric is distinct from i.tax_rate) then raise exception 'invoice_tax_not_configured'; end if;
  select * into c from public.clients where id=i.client_id;
  if not found then raise exception 'invoice_client_not_found'; end if;
  if i.client_package_id is not null then
    select jsonb_build_object('id',p.id,'package_name',p.package_name_snapshot,'description',p.package_description_snapshot,'price',p.package_price_snapshot,'start_date',p.start_date,'end_date',p.end_date,
      'content_quotas',(select coalesce(jsonb_agg(jsonb_build_object('content_type',q.content_type,'quota',q.quota) order by q.content_type),'[]'::jsonb) from public.client_package_quotas q where q.client_package_id=p.id))
      into package_value from public.client_packages p where p.id=i.client_package_id and p.client_id=i.client_id;
    if package_value is null then raise exception 'invoice_package_client_mismatch'; end if;
  end if;
  select round(coalesce(sum(quantity*unit_price),0),2) into subtotal_value from public.invoice_items where invoice_id=i.id;
  discount_value:=least(i.discount,subtotal_value); tax_value:=round(greatest(0,subtotal_value-discount_value)*i.tax_rate,2); total_value:=round(greatest(0,subtotal_value-discount_value)+tax_value,2);
  update public.invoices set
    agency_snapshot=jsonb_build_object('agency_name',profile.agency_name,'address',profile.address,'email',profile.email,'phone',profile.phone,'bank_name',profile.bank_name,'bank_account_number',profile.bank_account_number,'bank_account_holder',profile.bank_account_holder,'logo_url',profile.logo_url,'authorized_signatory',profile.authorized_signatory,'signatory_title',profile.signatory_title,'payment_terms',profile.default_payment_terms,'tax_configuration',profile.tax_configuration,'signature_strokes',coalesce(i.agency_snapshot->'signature_strokes','[]'::jsonb)),
    client_snapshot=jsonb_build_object('id',c.id,'client_name',c.client_name,'brand_name',c.brand_name,'contact_person',c.contact_person,'email',c.email,'phone',c.phone,'address',c.address,'industry',c.industry),
    package_snapshot=coalesce(package_value,'{}'::jsonb),
    totals_snapshot=jsonb_build_object('subtotal',subtotal_value,'discount',discount_value,'tax_rate',i.tax_rate,'tax_amount',tax_value,'total',total_value),
    payment_snapshot=jsonb_build_object('bank_name',profile.bank_name,'bank_account_number',profile.bank_account_number,'bank_account_holder',profile.bank_account_holder,'payment_terms',profile.default_payment_terms,'amount_paid',0,'remaining_amount',total_value),
    status='issued',issued_at=now(),updated_at=now()
  where id=i.id;
end
$$;
revoke all on function public.finalize_invoice(uuid) from public, anon;
grant execute on function public.finalize_invoice(uuid) to authenticated;

notify pgrst, 'reload schema';
