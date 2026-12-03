alter table public.hamper_drafts add column pricing jsonb not null default
  '{"labourCost":null,"materialCost":null,"packagingCost":null,"shippingCost":150,"gstPercent":5,"gatewayFeePercent":2.5,"gatewayFeeGstPercent":18,"marketingPercent":15,"returnsReservePercent":4,"overheadPercent":5}'::jsonb;

create function public.save_hamper_draft(
  p_id uuid, p_revision integer, p_name text, p_description text,
  p_packaging_label text, p_packaging_price integer, p_discount_percent integer, p_items jsonb,
  p_pricing jsonb
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  key text;
  value jsonb;
  result jsonb;
  maximum numeric;
begin
  if not coalesce(public.is_catalogue_admin(), false) then
    raise exception 'Verified admin access required.';
  end if;
  if p_pricing is null or jsonb_typeof(p_pricing) <> 'object'
    or (select count(*) from jsonb_object_keys(p_pricing)) <> 10 then
    raise exception 'Invalid hamper pricing inputs.';
  end if;
  foreach key in array array['labourCost','materialCost','packagingCost','shippingCost','gstPercent',
    'gatewayFeePercent','gatewayFeeGstPercent','marketingPercent','returnsReservePercent','overheadPercent'] loop
    value := p_pricing -> key;
    if value is null then raise exception 'Invalid hamper pricing inputs.'; end if;
    if jsonb_typeof(value) = 'null' and key in ('labourCost','materialCost','packagingCost') then continue; end if;
    if jsonb_typeof(value) <> 'number' then raise exception 'Invalid hamper pricing inputs.'; end if;
    maximum := case when key like '%Percent' then 100 else 1000000 end;
    if (value #>> '{}')::numeric < 0 or (value #>> '{}')::numeric > maximum then
      raise exception 'Invalid hamper pricing inputs.';
    end if;
  end loop;
  result := public.save_hamper_draft(p_id, p_revision, p_name, p_description,
    p_packaging_label, p_packaging_price, p_discount_percent, p_items);
  update public.hamper_drafts set pricing = p_pricing where id = (result ->> 'id')::uuid
    returning to_jsonb(hamper_drafts) into result;
  return result;
end $$;
revoke all on function public.save_hamper_draft(uuid,integer,text,text,text,integer,integer,jsonb,jsonb) from public, anon;
grant execute on function public.save_hamper_draft(uuid,integer,text,text,text,integer,integer,jsonb,jsonb) to authenticated;
