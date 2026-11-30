begin;

create temporary table spotlight_fixture as
select gen_random_uuid() admin_id, gen_random_uuid() session_id, gen_random_uuid() factor_id;
grant select on spotlight_fixture to authenticated;
insert into auth.users(id) select admin_id from spotlight_fixture;
insert into public.catalogue_admins(user_id) select admin_id from spotlight_fixture;
insert into auth.mfa_factors(id, user_id, factor_type, status, created_at, updated_at, secret)
select factor_id, admin_id, 'totp', 'verified', now(), now(), 'fixture' from spotlight_fixture;
insert into auth.sessions(id, user_id, factor_id, aal, created_at, updated_at)
select session_id, admin_id, factor_id, 'aal2', now(), now() from spotlight_fixture;
update public.admin_security_settings set locked = false;
alter table public.homepage_spotlight_settings disable trigger request_site_rebuild;

select set_config('request.jwt.claims', jsonb_build_object(
  'sub', admin_id, 'role', 'authenticated', 'aal', 'aal2', 'session_id', session_id,
  'amr', jsonb_build_array(jsonb_build_object('method', 'totp', 'timestamp', floor(extract(epoch from now()))))
)::text, true) from spotlight_fixture;
set local role authenticated;
do $$
declare denied boolean := false;
begin
  if not public.is_catalogue_admin() then raise exception 'Verified admin fixture failed.'; end if;
  if not public.update_homepage_spotlight(null, '  Seasonal  ', ' Winter ', '', '') then
    raise exception 'Spotlight save was not confirmed.';
  end if;
  if not exists (select 1 from public.homepage_spotlight_settings
    where product_id is null and eyebrow = 'Seasonal' and heading = 'Winter' and description is null) then
    raise exception 'Spotlight defaults or normalized wording were not saved.';
  end if;
  begin
    perform public.update_homepage_spotlight(gen_random_uuid(), '', '', '', '');
  exception when invalid_parameter_value then denied := true;
  end;
  if not denied then raise exception 'Unavailable product was accepted.'; end if;
  denied := false;
  begin update public.homepage_spotlight_settings set heading = 'Direct write';
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then raise exception 'Direct table write was permitted.'; end if;
end $$;
reset role;

select set_config('request.jwt.claims', jsonb_build_object(
  'sub', admin_id, 'role', 'authenticated', 'aal', 'aal1', 'session_id', session_id
)::text, true) from spotlight_fixture;
set local role authenticated;
do $$
declare denied boolean := false;
begin
  begin perform public.update_homepage_spotlight(null, '', '', '', '');
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then raise exception 'Unverified admin was allowed to save.'; end if;
end $$;
reset role;

select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
do $$
declare denied boolean := false;
begin
  perform heading from public.homepage_spotlight_settings;
  begin perform public.update_homepage_spotlight(null, '', '', '', '');
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then raise exception 'Anonymous save was permitted.'; end if;
end $$;
reset role;
rollback;
