begin;
create temporary table checkout_settings_fixture as
select gen_random_uuid() admin_id, gen_random_uuid() session_id, gen_random_uuid() factor_id, gen_random_uuid() customer_id;
grant select on checkout_settings_fixture to authenticated;
insert into auth.users(id) select admin_id from checkout_settings_fixture;
insert into auth.users(id) select customer_id from checkout_settings_fixture;
insert into public.catalogue_admins(user_id) select admin_id from checkout_settings_fixture;
insert into auth.mfa_factors(id, user_id, factor_type, status, created_at, updated_at, secret)
select factor_id, admin_id, 'totp', 'verified', now(), now(), 'fixture' from checkout_settings_fixture;
insert into auth.sessions(id, user_id, factor_id, aal, created_at, updated_at)
select session_id, admin_id, factor_id, 'aal2', now(), now() from checkout_settings_fixture;
update public.admin_security_settings set locked = false;
select set_config('request.jwt.claims', jsonb_build_object(
  'sub', admin_id, 'role', 'authenticated', 'aal', 'aal2', 'session_id', session_id,
  'amr', jsonb_build_array(jsonb_build_object('method', 'totp', 'timestamp', floor(extract(epoch from now()))))
)::text, true) from checkout_settings_fixture;
set local role authenticated;
do $$
declare denied boolean := false;
begin
  if not public.update_live_checkout_enabled(false) then
    raise exception 'Verified admin could not disable payments.';
  end if;
  if (select live_enabled from public.checkout_settings where id) then
    raise exception 'Verified admin could not disable payments.';
  end if;
  if not public.update_live_checkout_enabled(true) then
    raise exception 'Verified admin could not enable payments.';
  end if;
  if not (select live_enabled from public.checkout_settings where id) then
    raise exception 'Verified admin could not enable payments.';
  end if;
  begin update public.checkout_settings set live_enabled = false;
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then raise exception 'Direct settings write was allowed.'; end if;
  denied := false;
  begin perform public.update_live_checkout_enabled(null);
  exception when invalid_parameter_value then denied := true;
  end;
  if not denied then raise exception 'Null setting was accepted.'; end if;
end $$;
reset role;
select set_config('request.jwt.claims', jsonb_build_object(
  'sub', admin_id, 'role', 'authenticated', 'aal', 'aal1', 'session_id', session_id
)::text, true) from checkout_settings_fixture;
set local role authenticated;
do $$
declare denied boolean := false;
begin
  begin perform public.update_live_checkout_enabled(false);
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then raise exception 'Unverified admin could change payment settings.'; end if;
end $$;
reset role;
select set_config('request.jwt.claims', jsonb_build_object(
  'sub', customer_id, 'role', 'authenticated', 'aal', 'aal2'
)::text, true) from checkout_settings_fixture;
set local role authenticated;
do $$
declare denied boolean := false;
begin
  begin perform public.update_live_checkout_enabled(false);
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then raise exception 'Non-admin customer could change payment settings.'; end if;
end $$;
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
do $$
declare denied boolean := false;
begin
  begin perform public.update_live_checkout_enabled(false);
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then raise exception 'Anonymous user could change payment settings.'; end if;
end $$;
reset role;
rollback;
