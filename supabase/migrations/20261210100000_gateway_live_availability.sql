alter table public.checkout_settings
  add column gateway_live_availability jsonb not null default
    '{"razorpay":false,"cashfree":false,"easebuzz":false,"payu":false,"ccavenue":false,"phonepe":false}'::jsonb;

update public.checkout_settings
set gateway_live_availability = jsonb_set(
  jsonb_set(gateway_live_availability, '{razorpay}', to_jsonb(live_enabled)),
  '{cashfree}', to_jsonb(cashfree_live_enabled)
);

alter table public.checkout_settings add constraint gateway_live_availability_valid check (
  jsonb_typeof(gateway_live_availability) = 'object'
  and gateway_live_availability ?& array['razorpay','cashfree','easebuzz','payu','ccavenue','phonepe']
  and jsonb_typeof(gateway_live_availability->'razorpay') = 'boolean'
  and jsonb_typeof(gateway_live_availability->'cashfree') = 'boolean'
  and jsonb_typeof(gateway_live_availability->'easebuzz') = 'boolean'
  and jsonb_typeof(gateway_live_availability->'payu') = 'boolean'
  and jsonb_typeof(gateway_live_availability->'ccavenue') = 'boolean'
  and jsonb_typeof(gateway_live_availability->'phonepe') = 'boolean'
  and (not live_enabled or gateway_live_availability->'razorpay' = 'true'::jsonb)
  and (not cashfree_live_enabled or gateway_live_availability->'cashfree' = 'true'::jsonb)
);

create function public.update_gateway_live_availability(p_provider text, p_available boolean)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if not coalesce(public.is_catalogue_admin(), false) then
    raise exception 'Verified catalogue admin access is required.' using errcode = '42501';
  end if;
  if p_provider is null or p_provider not in ('razorpay','cashfree','easebuzz','payu','ccavenue','phonepe')
    or p_available is null then
    raise exception 'A valid payment gateway and availability are required.' using errcode = '22023';
  end if;
  update public.checkout_settings set
    gateway_live_availability = jsonb_set(gateway_live_availability, array[p_provider], to_jsonb(p_available)),
    live_enabled = case when p_provider = 'razorpay' and not p_available then false else live_enabled end,
    cashfree_live_enabled = case when p_provider = 'cashfree' and not p_available then false else cashfree_live_enabled end
  where id;
  if not found then raise exception 'Checkout settings are not initialized.'; end if;
  return true;
end;
$$;
revoke all on function public.update_gateway_live_availability(text,boolean) from public, anon;
grant execute on function public.update_gateway_live_availability(text,boolean) to authenticated;
