begin;
do $$ begin
  if has_table_privilege('anon','public.hamper_drafts','select')
    or has_function_privilege('anon','public.save_hamper_draft(uuid,integer,text,text,text,integer,integer,jsonb)','execute')
    or has_function_privilege('anon','public.save_hamper_draft(uuid,integer,text,text,text,integer,integer,jsonb,jsonb)','execute') then
    raise exception 'FAIL: anonymous access to hamper drafts';
  end if;
end $$;
create temporary table hamper_fixture as
select gen_random_uuid() admin_id, gen_random_uuid() other_id, gen_random_uuid() factor_id,
  gen_random_uuid() session_id, v.id variant_id
from public.product_variants v limit 1;
grant select on hamper_fixture to authenticated;
insert into auth.users(id) select admin_id from hamper_fixture union all select other_id from hamper_fixture;
insert into public.catalogue_admins(user_id) select admin_id from hamper_fixture;
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at,secret)
select factor_id,admin_id,'totp','verified',now(),now(),'fixture' from hamper_fixture;
insert into auth.sessions(id,user_id,factor_id,aal,created_at,updated_at)
select session_id,admin_id,factor_id,'aal2',now(),now() from hamper_fixture;
create function pg_temp.hamper_claims(admin boolean) returns text language sql as $$
  select case when admin then jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal2','session_id',session_id,
    'amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',floor(extract(epoch from now())))))::text
  else jsonb_build_object('sub',other_id,'role','authenticated','aal','aal1')::text end from hamper_fixture
$$;
select set_config('request.jwt.claims',pg_temp.hamper_claims(false),true);
set local role authenticated;
do $$
declare rejected boolean := false;
begin
  begin
    perform public.save_hamper_draft(null,null,'Not an admin','','',0,0,'[]'::jsonb);
  exception when others then rejected := true; end;
  if not rejected then raise exception 'FAIL: non-admin saved a hamper draft'; end if;
  rejected := false;
  begin
    perform public.save_hamper_draft(null,null,'Not an admin','','',0,0,'[]'::jsonb,'{}'::jsonb);
  exception when others then rejected := true; end;
  if not rejected then raise exception 'FAIL: non-admin saved hamper pricing'; end if;
  if exists(select 1 from public.hamper_drafts) then raise exception 'FAIL: non-admin can read hamper drafts'; end if;
end $$;
select set_config('request.jwt.claims',pg_temp.hamper_claims(true),true);
do $$
declare
  result jsonb; next_result jsonb; items jsonb; pricing jsonb; rejected boolean;
begin
  rejected := false;
  begin insert into public.hamper_drafts(name) values ('Direct write');
  exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'FAIL: direct admin write accepted'; end if;
  items := jsonb_build_array(jsonb_build_object('variantId',(select variant_id from hamper_fixture),'quantity',2));
  result := public.save_hamper_draft(null,null,'Gift box','A gift','Box',25,5,items);
  if result->>'name' <> 'Gift box' or (result->>'revision')::int <> 1
    or result->'items' <> items or (result->'pricing'->>'shippingCost')::numeric <> 150 then raise exception 'FAIL: invalid saved draft'; end if;
  pricing := jsonb_set(result->'pricing','{shippingCost}','200'::jsonb);
  next_result := public.save_hamper_draft((result->>'id')::uuid,1,'Edited','A gift','Box',25,5,items,pricing);
  if (next_result->>'revision')::int <> 2 or next_result->'pricing' <> pricing then raise exception 'FAIL: draft pricing was not saved'; end if;
  rejected := false;
  begin
    perform public.save_hamper_draft((result->>'id')::uuid,2,'Invalid','','',0,0,items,
      jsonb_set(pricing,'{gstPercent}','101'::jsonb));
  exception when others then rejected := true; end;
  if not rejected or (select revision from public.hamper_drafts where id=(result->>'id')::uuid) <> 2 then
    raise exception 'FAIL: invalid pricing changed the draft';
  end if;
  rejected := false;
  begin
    perform public.save_hamper_draft((result->>'id')::uuid,1,'Stale','','',0,0,'[]'::jsonb);
  exception when others then rejected := true; end;
  if not rejected or (select name from public.hamper_drafts where id=(result->>'id')::uuid) <> 'Edited' then
    raise exception 'FAIL: stale update changed the draft';
  end if;
  rejected := false;
  begin
    perform public.save_hamper_draft(null,null,'Duplicate','','',0,0,items || items);
  exception when others then rejected := true; end;
  if not rejected then raise exception 'FAIL: duplicate variant accepted'; end if;
  rejected := false;
  begin
    perform public.save_hamper_draft(null,null,'Invalid','','',0,0,
      jsonb_build_array(jsonb_build_object('variantId',(select variant_id from hamper_fixture),'quantity',0)));
  exception when others then rejected := true; end;
  if not rejected then raise exception 'FAIL: invalid quantity accepted'; end if;
end $$;
select set_config('request.jwt.claims',pg_temp.hamper_claims(false),true);
do $$ begin
  if exists(select 1 from public.hamper_drafts) then raise exception 'FAIL: saved draft exposed to another user'; end if;
end $$;
reset role;
rollback;
