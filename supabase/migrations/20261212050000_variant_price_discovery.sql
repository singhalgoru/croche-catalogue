create function public.valid_variant_pricing_inputs(inputs jsonb)
returns boolean language plpgsql immutable set search_path = ''
as $$
declare
  field text;
  value jsonb;
  amount numeric;
begin
  if jsonb_typeof(inputs) is distinct from 'object' then return false; end if;
  for field, value in select * from jsonb_each(inputs) loop
    if jsonb_typeof(value) is distinct from 'string' then return false; end if;
    if field = 'timeUnit' then
      if value #>> '{}' not in ('hours', 'minutes') or not inputs ? 'timeSpent' then return false; end if;
    elsif field in ('timeSpent', 'labourRate', 'materialCost', 'shippingCost',
      'packagingCost', 'gstPercent', 'targetMarginPercent') then
      if btrim(value #>> '{}') = '' then return false; end if;
      begin
        amount := (value #>> '{}')::numeric;
      exception when invalid_text_representation or numeric_value_out_of_range then
        return false;
      end;
      if amount < 0 or amount::text in ('NaN', 'Infinity', '-Infinity')
        or (field = 'labourRate' and amount > 10000)
        or (field = 'gstPercent' and amount > 100)
        or (field = 'targetMarginPercent' and amount >= 100) then return false; end if;
    else
      return false;
    end if;
  end loop;
  return true;
end;
$$;

create table public.product_variant_pricing (
  variant_id uuid primary key references public.product_variants(id) on delete cascade,
  inputs jsonb not null check (public.valid_variant_pricing_inputs(inputs)),
  updated_at timestamptz not null default now()
);
alter table public.product_variant_pricing enable row level security;
revoke all on public.product_variant_pricing from public;
grant select on public.product_variant_pricing to anon, authenticated;
grant insert, update, delete on public.product_variant_pricing to authenticated;
create policy "Catalogue admins manage variant pricing"
on public.product_variant_pricing for all to authenticated
using (public.is_catalogue_admin()) with check (public.is_catalogue_admin());

-- Retain the inventory/reservation checks and save pricing in the same transaction.
alter function public.save_product_variant_edits(uuid, jsonb) rename to save_product_variant_details;
revoke all on function public.save_product_variant_details(uuid, jsonb) from public, anon, authenticated;

create function public.save_product_variant_edits(p_product_id uuid, p_edits jsonb)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  edit jsonb;
  current_inputs jsonb;
begin
  perform public.save_product_variant_details(p_product_id, p_edits);
  for edit in select value from jsonb_array_elements(p_edits) order by value->>'id' loop
    if not edit ? 'pricing_inputs' then continue; end if;
    if not edit ? 'expected_pricing_inputs'
      or not public.valid_variant_pricing_inputs(edit->'pricing_inputs') then
      raise exception 'Invalid variant price discovery values.' using errcode = '22023';
    end if;
    select inputs into current_inputs from public.product_variant_pricing
      where variant_id = (edit->>'id')::uuid for update;
    if coalesce(current_inputs, '{}'::jsonb) is distinct from edit->'expected_pricing_inputs' then
      raise exception 'Variant price discovery changed since editing started. Reload the product before saving.';
    end if;
    if edit->'pricing_inputs' = '{}'::jsonb then
      delete from public.product_variant_pricing where variant_id = (edit->>'id')::uuid;
    else
      insert into public.product_variant_pricing(variant_id, inputs)
      values ((edit->>'id')::uuid, edit->'pricing_inputs')
      on conflict (variant_id) do update set inputs = excluded.inputs, updated_at = now();
    end if;
  end loop;
  return true;
end;
$$;
revoke all on function public.save_product_variant_edits(uuid, jsonb) from public, anon;
grant execute on function public.save_product_variant_edits(uuid, jsonb) to authenticated;
