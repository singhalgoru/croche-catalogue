begin;
create temporary table standalone_fixture as select gen_random_uuid() actor_id,gen_random_uuid() id;
insert into auth.users(id) select actor_id from standalone_fixture;
do $$
declare f record; s jsonb; quoted timestamptz; failed boolean; op uuid:=gen_random_uuid(); second_id uuid:=gen_random_uuid();
  address jsonb:='{"name":"Buyer","phone":"9876543210","email":"buyer@example.invalid","addressLine1":"12 Test Street","addressLine2":"","city":"Delhi","state":"Delhi","pincode":"110001"}';
  items jsonb:='[{"product_name":"Toy","variant_id":"TOY-1","quantity":1,"unit_price_paise":50000,"line_total_paise":50000,"seller_sales":[]}]';
  parcel jsonb:='{"weight":0.5,"length":20,"breadth":15,"height":10}';
  test_quotes jsonb:='[{"id":10,"name":"Courier","charge":85.25,"days":3,"recommended":true}]';
begin
  select * into f from standalone_fixture;
  if has_table_privilege('authenticated','public.standalone_shipments','select')
    or has_table_privilege('anon','public.standalone_shipping_reconciliation','select')
    or has_function_privilege('authenticated','public.claim_standalone_shipping(uuid,uuid,uuid,bigint,timestamptz)','execute') then
    raise exception 'FAIL: browser roles can access standalone shipping records.';
  end if;
  s:=public.create_standalone_shipping(f.id,address,items,50000,parcel,'shiprocket',null,null,f.actor_id);
  if s->>'reference'<>'LUV-S-'||replace(f.id::text,'-','') then raise exception 'FAIL: unstable shipment reference.'; end if;
  perform public.create_standalone_shipping(f.id,address,items,50000,parcel,'shiprocket',null,null,f.actor_id);
  failed:=false;
  begin perform public.create_standalone_shipping(f.id,address,items,50001,parcel,'shiprocket',null,null,f.actor_id);
  exception when others then failed:=true; end;
  if not failed then raise exception 'FAIL: retry changed immutable draft.'; end if;
  perform public.save_standalone_shipping_quote(f.id,test_quotes,f.actor_id);
  select quoted_at into quoted from public.standalone_shipments where id=f.id;
  failed:=false;
  begin perform public.claim_standalone_shipping(f.id,op,f.actor_id,10,quoted-interval '1 second');
  exception when others then failed:=true; end;
  if not failed then raise exception 'FAIL: stale quote accepted.'; end if;
  update public.standalone_shipments set quoted_at=now()-interval '16 minutes' where id=f.id;
  failed:=false;
  begin perform public.claim_standalone_shipping(f.id,op,f.actor_id,10,now()-interval '16 minutes');
  exception when others then failed:=true; end;
  if not failed then raise exception 'FAIL: expired quote accepted.'; end if;
  update public.standalone_shipments set quoted_at=quoted where id=f.id;
  failed:=false;
  begin perform public.claim_standalone_shipping(f.id,op,f.actor_id,99,quoted);
  exception when others then failed:=true; end;
  if not failed then raise exception 'FAIL: unquoted courier accepted.'; end if;
  s:=public.claim_standalone_shipping(f.id,op,f.actor_id,10,quoted);
  if s->>'operation'<>op::text or s->>'approved_charge'<>'85.25' or s->>'approved_by'<>f.actor_id::text then
    raise exception 'FAIL: approved booking was not durably claimed.';
  end if;
  failed:=false;
  begin perform public.claim_standalone_shipping(f.id,gen_random_uuid(),f.actor_id,10,quoted);
  exception when others then failed:=true; end;
  if not failed then raise exception 'FAIL: simultaneous booking accepted.'; end if;
  failed:=false;
  begin perform public.save_standalone_shipping_quote(f.id,test_quotes,f.actor_id);
  exception when others then failed:=true; end;
  if not failed then raise exception 'FAIL: quote changed during booking.'; end if;
  failed:=false;
  begin perform public.resolve_standalone_shipping(f.id,f.actor_id,'not_created','Verified with courier',null,null,null);
  exception when others then failed:=true; end;
  if not failed then raise exception 'FAIL: fresh running operation could be cleared.'; end if;
  update public.standalone_shipments set operation=null,review_required=true,shipment_id=123,provider_order_id=456 where id=f.id;
  failed:=false;
  begin perform public.claim_standalone_shipping(f.id,gen_random_uuid(),f.actor_id,10,quoted);
  exception when others then failed:=true; end;
  if not failed then raise exception 'FAIL: uncertain booking retried.'; end if;
  failed:=false;
  begin perform public.resolve_standalone_shipping(f.id,f.actor_id,'booked','Verified in courier portal','AWB123',999,null);
  exception when others then failed:=true; end;
  if not failed then raise exception 'FAIL: conflicting shipment identifier accepted.'; end if;
  perform public.resolve_standalone_shipping(f.id,f.actor_id,'booked','Verified in courier portal','AWB123',null,null);
  if not exists(select 1 from public.standalone_shipments where id=f.id and awb='AWB123' and shipment_id=123
    and not review_required and operation is null)
    or not exists(select 1 from public.standalone_shipping_reconciliation where shipment_id=f.id and actor_id=f.actor_id) then
    raise exception 'FAIL: reconciled booking or audit record missing.';
  end if;
  failed:=false;
  begin perform public.claim_standalone_shipping(f.id,gen_random_uuid(),f.actor_id,10,quoted);
  exception when others then failed:=true; end;
  if not failed then raise exception 'FAIL: reconciled shipment booked twice.'; end if;
  perform public.create_standalone_shipping(second_id,address,items,50000,parcel,'shiprocket',null,null,f.actor_id);
  perform public.save_standalone_shipping_quote(second_id,test_quotes,f.actor_id);
  select quoted_at into quoted from public.standalone_shipments where id=second_id;
  perform public.claim_standalone_shipping(second_id,gen_random_uuid(),f.actor_id,10,quoted);
  update public.standalone_shipments set operation_started_at=now()-interval '6 minutes',
    shipment_id=777,provider_order_id=888 where id=second_id;
  perform public.resolve_standalone_shipping(second_id,f.actor_id,'not_created','Verified no provider order',null,null,null);
  if not exists(select 1 from public.standalone_shipments where id=second_id and operation is null
    and not review_required and awb is null and shipment_id is null and provider_order_id is null
    and quoted_at is null and quotes='[]'::jsonb) then
    raise exception 'FAIL: verified absent shipment did not require a fresh quote.';
  end if;
end $$;
rollback;
