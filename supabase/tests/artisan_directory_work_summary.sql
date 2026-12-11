-- Synthetic fixtures only; all changes roll back.
begin;
create temporary table directory_fixture as select gen_random_uuid() admin_id,gen_random_uuid() session_id,
  gen_random_uuid() factor_id,'Directory test '||gen_random_uuid()::text marker;
grant select on directory_fixture to authenticated,anon;
insert into auth.users(id) select admin_id from directory_fixture;
insert into public.catalogue_admins(user_id) select admin_id from directory_fixture;
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at,secret)
  select factor_id,admin_id,'totp','verified',now(),now(),'fixture' from directory_fixture;
insert into auth.sessions(id,user_id,factor_id,aal,created_at,updated_at)
  select session_id,admin_id,factor_id,'aal2',now(),now() from directory_fixture;
create temporary table directory_artisans as
  select n,gen_random_uuid() application_id,gen_random_uuid() invitation_id from generate_series(1,30) n;
grant select on directory_artisans to authenticated;
insert into public.artisan_invitations(id,token_hash,recipient_name,channel,contact)
  select invitation_id,invitation_id::text,'Synthetic','email','maker@example.test' from directory_artisans;
insert into public.artisan_applications(id,invitation_id,details,consent_version,identity_type,identity_verification_required,created_at)
  select a.application_id,a.invitation_id,jsonb_build_object('fullName',f.marker),'fixture',
    'alternative_id',false,now()+a.n*interval '1 minute'
  from directory_artisans a cross join directory_fixture f;
insert into public.artisan_payment_details(application_id,encrypted_details,verified_at,consent_source,consent_version)
  select application_id,decode('00','hex'),now(),'admin','fixture' from directory_artisans where n=25;
update public.artisan_applications app set status=case when a.n<=24 then 'Approved'
  when a.n=25 then 'Trial' when a.n=26 then 'New' when a.n=27 then 'Contacted'
  when a.n=28 then 'More information required' when a.n=29 then 'Inactive' else 'Declined' end
from directory_artisans a where app.id=a.application_id;
insert into public.artisan_work_assignments(id,application_id,request_data,offer,recipient_email,token_hash,expires_at,accepted_at,completed_at)
select gen_random_uuid(),a.application_id,'{}'::jsonb,jsonb_build_object('deliveryDate',v.due),
  'maker@example.test',gen_random_uuid()::text,now()+interval '1 day',
  case when v.state in ('active','complete') then now() end,
  case when v.state='complete' then now() end
from directory_artisans a cross join (values
  ('active','2020-01-01'),('active','2099-12-01'),('complete','2019-01-01'),('pending','2018-01-01')
) as v(state,due) where a.n=1;
select set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal2','session_id',session_id,
  'amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',floor(extract(epoch from now())))))::text,true) from directory_fixture;
set local role authenticated;
do $$ declare marker text; first_page jsonb; second_page jsonb; row_data jsonb; begin
  select f.marker into marker from directory_fixture f;
  first_page:=public.list_artisan_applications(marker,'',0);
  second_page:=public.list_artisan_applications(marker,'',1);
  if (first_page->>'total')::integer<>30 or jsonb_array_length(first_page->'applications')<>25
    or first_page->'applications'->0->>'status'<>'Approved'
    or first_page->'applications'->24->>'status'<>'Trial'
    or second_page->'applications'->0->>'status'<>'New'
    or second_page->'applications'->1->>'status'<>'Contacted'
    or second_page->'applications'->2->>'status'<>'More information required'
    or second_page->'applications'->3->>'status'<>'Inactive'
    or second_page->'applications'->4->>'status'<>'Declined' then
    raise exception 'FAIL: priority ordering or pagination incorrect.';
  end if;
  select value into row_data from jsonb_array_elements(first_page->'applications')
    where value->>'id'=(select application_id::text from directory_artisans where n=1);
  if (row_data->>'work_assigned')::integer<>4 or (row_data->>'work_completed')::integer<>1
    or (row_data->>'work_in_progress')::integer<>2 or row_data->>'work_next_due'<>'2020-01-01'
    or row_data ? 'directory_order' then
    raise exception 'FAIL: assignment summary or overdue date incorrect.';
  end if;
  row_data:=public.list_artisan_applications(marker,'New',0)->'applications'->0;
  if (row_data->>'work_assigned')::integer<>0 or row_data->'work_next_due'<>'null'::jsonb then
    raise exception 'FAIL: empty assignment summary incorrect.';
  end if;
end $$;
reset role;
set local role anon;
do $$ begin
  begin
    perform public.list_artisan_applications();
    raise exception 'FAIL: anonymous directory access allowed.';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
rollback;
