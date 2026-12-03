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
  signature_mime_type text;
  signature_bytes bytea;
  signature_offset integer;
  signature_marker integer;
  signature_segment_length integer;
  signature_width bigint;
  signature_height bigint;
  signature_components integer;
  signature_has_dimensions boolean := false;
  signature_has_scan boolean := false;
begin
  if not coalesce((select public.is_active_agency_member()),false) then raise exception 'active_agency_member_required'; end if;

  if p_signature_image is not null then
    if jsonb_typeof(p_signature_image) is distinct from 'object' then raise exception 'invalid_invoice_signature_image'; end if;
    if p_signature_image <> '{}'::jsonb then
      signature_data := p_signature_image->>'data';
      signature_mime_type := p_signature_image->>'mime_type';
      if p_signature_image - 'mime_type' - 'data' <> '{}'::jsonb
        or signature_mime_type is null
        or signature_mime_type not in ('image/png','image/jpeg')
        or signature_data is null
        or length(signature_data) < 4
        or length(signature_data) > 350000
        or mod(length(signature_data),4) <> 0
        or signature_data !~ '^([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$'
      then
        raise exception 'invalid_invoice_signature_image';
      end if;

      signature_bytes := decode(signature_data,'base64');
      if signature_mime_type='image/png' then
        if octet_length(signature_bytes)<45
          or substring(signature_bytes from 1 for 8) is distinct from decode('89504e470d0a1a0a','hex')
          or substring(signature_bytes from 13 for 4) is distinct from convert_to('IHDR','UTF8')
        then
          raise exception 'invalid_invoice_signature_image';
        end if;
        signature_width := get_byte(signature_bytes,16)::bigint*16777216
          + get_byte(signature_bytes,17)::bigint*65536
          + get_byte(signature_bytes,18)::bigint*256
          + get_byte(signature_bytes,19)::bigint;
        signature_height := get_byte(signature_bytes,20)::bigint*16777216
          + get_byte(signature_bytes,21)::bigint*65536
          + get_byte(signature_bytes,22)::bigint*256
          + get_byte(signature_bytes,23)::bigint;
      else
        if octet_length(signature_bytes)<12
          or substring(signature_bytes from 1 for 3) is distinct from decode('ffd8ff','hex')
          or substring(signature_bytes from octet_length(signature_bytes)-1 for 2) is distinct from decode('ffd9','hex')
        then
          raise exception 'invalid_invoice_signature_image';
        end if;

        signature_offset := 3;
        while signature_offset <= octet_length(signature_bytes)-2 loop
          if get_byte(signature_bytes,signature_offset-1)<>255 then raise exception 'invalid_invoice_signature_image'; end if;
          while signature_offset<=octet_length(signature_bytes) and get_byte(signature_bytes,signature_offset-1)=255 loop
            signature_offset:=signature_offset+1;
          end loop;
          if signature_offset>octet_length(signature_bytes) then raise exception 'invalid_invoice_signature_image'; end if;
          signature_marker:=get_byte(signature_bytes,signature_offset-1);
          signature_offset:=signature_offset+1;
          if signature_marker=217 then exit; end if;
          if signature_marker=1 or signature_marker between 208 and 215 then continue; end if;
          if signature_offset+1>octet_length(signature_bytes) then raise exception 'invalid_invoice_signature_image'; end if;
          signature_segment_length:=get_byte(signature_bytes,signature_offset-1)*256+get_byte(signature_bytes,signature_offset);
          if signature_segment_length<2 or signature_offset+signature_segment_length-1>octet_length(signature_bytes) then
            raise exception 'invalid_invoice_signature_image';
          end if;

          if signature_marker in (192,193,194,195,197,198,199,201,202,203,205,206,207) then
            if signature_segment_length<8 or get_byte(signature_bytes,signature_offset+1) not in (8,12) then
              raise exception 'invalid_invoice_signature_image';
            end if;
            signature_height:=get_byte(signature_bytes,signature_offset+2)::bigint*256+get_byte(signature_bytes,signature_offset+3)::bigint;
            signature_width:=get_byte(signature_bytes,signature_offset+4)::bigint*256+get_byte(signature_bytes,signature_offset+5)::bigint;
            signature_components:=get_byte(signature_bytes,signature_offset+6);
            if signature_segment_length<8+signature_components*3 then raise exception 'invalid_invoice_signature_image'; end if;
            signature_has_dimensions:=true;
          end if;

          if signature_marker=218 then
            if not signature_has_dimensions or signature_segment_length<6
              or signature_offset+signature_segment_length>=octet_length(signature_bytes)-1
            then
              raise exception 'invalid_invoice_signature_image';
            end if;
            signature_has_scan:=true;
            exit;
          end if;
          signature_offset:=signature_offset+signature_segment_length;
        end loop;

        if not signature_has_dimensions or not signature_has_scan then raise exception 'invalid_invoice_signature_image'; end if;
      end if;

      if signature_width is null or signature_height is null
        or signature_width<1 or signature_height<1
        or signature_width>4096 or signature_height>4096
      then
        raise exception 'invalid_invoice_signature_image';
      end if;
      if signature_width*signature_height>2000000 then raise exception 'invalid_invoice_signature_image'; end if;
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

notify pgrst, 'reload schema';
