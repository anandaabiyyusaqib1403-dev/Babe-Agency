create or replace function public.save_invoice_draft_with_signature(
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
  p_signature_image jsonb
) returns table(out_invoice_id uuid, out_invoice_number text)
language plpgsql security definer set search_path = '' as $$
declare
  saved_invoice_id uuid;
  saved_invoice_number text;
  signature_data text;
begin
  if not coalesce((select public.is_active_agency_member()),false) then raise exception 'active_agency_member_required'; end if;

  if p_signature_image is not null then
    if jsonb_typeof(p_signature_image) is distinct from 'object' then raise exception 'invalid_invoice_signature_image'; end if;
    if p_signature_image <> '{}'::jsonb then
      signature_data := p_signature_image->>'data';
      if p_signature_image - 'mime_type' - 'data' <> '{}'::jsonb
        or p_signature_image->>'mime_type' not in ('image/png','image/jpeg')
        or signature_data is null
        or length(signature_data) > 350000
        or mod(length(signature_data),4) <> 0
        or signature_data !~ '^[A-Za-z0-9+/]+={0,2}$'
      then
        raise exception 'invalid_invoice_signature_image';
      end if;
    end if;
  end if;

  select saved.out_invoice_id, saved.out_invoice_number
    into saved_invoice_id, saved_invoice_number
    from public.save_invoice_draft(
      p_invoice_id,
      p_client_id,
      p_client_package_id,
      p_invoice_date,
      p_due_date,
      p_service_period,
      p_service_period_start,
      p_service_period_end,
      p_discount,
      p_tax_rate,
      p_notes,
      p_items,
      '[]'::jsonb
    ) as saved;

  if p_signature_image is not null then
    update public.invoices
      set agency_snapshot = case
        when p_signature_image = '{}'::jsonb then coalesce(agency_snapshot,'{}'::jsonb) - 'signature_image'
        else coalesce(agency_snapshot,'{}'::jsonb) || jsonb_build_object('signature_image',p_signature_image)
      end
      where id=saved_invoice_id and created_by=(select auth.uid()) and status='draft';
    if not found then raise exception 'editable_draft_invoice_not_found'; end if;
  end if;

  out_invoice_id := saved_invoice_id;
  out_invoice_number := saved_invoice_number;
  return next;
end
$$;
revoke all on function public.save_invoice_draft_with_signature(uuid,uuid,uuid,date,date,text,date,date,numeric,numeric,text,jsonb,jsonb) from public, anon;
grant execute on function public.save_invoice_draft_with_signature(uuid,uuid,uuid,date,date,text,date,date,numeric,numeric,text,jsonb,jsonb) to authenticated;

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
    agency_snapshot=jsonb_build_object('agency_name',profile.agency_name,'address',profile.address,'email',profile.email,'phone',profile.phone,'bank_name',profile.bank_name,'bank_account_number',profile.bank_account_number,'bank_account_holder',profile.bank_account_holder,'logo_url',profile.logo_url,'authorized_signatory',profile.authorized_signatory,'signatory_title',profile.signatory_title,'payment_terms',profile.default_payment_terms,'tax_configuration',profile.tax_configuration,'signature_strokes',coalesce(i.agency_snapshot->'signature_strokes','[]'::jsonb),'signature_image',coalesce(i.agency_snapshot->'signature_image','null'::jsonb)),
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
