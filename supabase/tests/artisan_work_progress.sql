-- Rollback-only synthetic checks. Restored production cron must be disabled.
begin;
\ir artisan_work_progress_schema.sql
do $$ begin
  if current_setting('cron.launch_active_jobs')<>'off' then raise exception 'Run only in an isolated database with cron disabled.'; end if;
end $$;
create temporary table progress_fixture as select gen_random_uuid() admin_id,gen_random_uuid() session_id,
  gen_random_uuid() factor_id,gen_random_uuid() invitation_id,gen_random_uuid() artisan_id,gen_random_uuid() assignment_id,
  gen_random_uuid() update_id,encode(extensions.gen_random_bytes(32),'hex') original_token;
grant select on progress_fixture to authenticated,anon,service_role;
insert into auth.users(id) select admin_id from progress_fixture;
insert into public.catalogue_admins(user_id) select admin_id from progress_fixture;
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at,secret)
  select factor_id,admin_id,'totp','verified',now(),now(),'fixture' from progress_fixture;
insert into auth.sessions(id,user_id,factor_id,aal,created_at,updated_at)
  select session_id,admin_id,factor_id,'aal2',now(),now() from progress_fixture;
insert into public.artisan_invitations(id,token_hash,recipient_name,channel,contact)
  select invitation_id,invitation_id::text,'Synthetic Maker','email','maker@example.test' from progress_fixture;
insert into public.artisan_applications(id,invitation_id,details,consent_version,status,contact_email,identity_type,identity_live_reviewed_at)
  select artisan_id,invitation_id,'{"fullName":"Synthetic Maker"}'::jsonb,'2026-11-01.1','Approved','maker@example.test','alternative_id',now() from progress_fixture;
-- Isolate the synthetic scheduler fixture from restored, real assignments, within this rollback transaction.
update public.artisan_work_assignments set completed_at=coalesce(completed_at,now()) where accepted_at is not null;
update public.artisan_work_progress_emails set next_attempt_at=now()+interval '1 day' where accepted_at is null;
insert into public.artisan_work_assignments(id,application_id,request_data,offer,recipient_email,token_hash,expires_at,accepted_at)
  select assignment_id,artisan_id,'{}'::jsonb,jsonb_build_object('reference',assignment_id,'recipientName','Synthetic Maker',
    'subject','Synthetic work','message','Synthetic terms','deliveryDate',((now() at time zone 'Asia/Kolkata')::date+20)::text,
    'courierCap',50,'items',jsonb_build_array(jsonb_build_object('name','Flower','quantity',2,
      'rateWithYarn',100,'rateWithoutYarn',50,'patternFilename',null))),
    'maker@example.test',encode(extensions.digest(original_token,'sha256'),'hex'),now()-interval '1 day',now()-interval '1 day'
  from progress_fixture;
do $$
declare day date := '2026-12-18'; accepted timestamptz := '2026-12-01T04:00:00Z'; n integer;
begin
  if not public.artisan_work_reminder_due(accepted,day+20,day,day-7)
    or public.artisan_work_reminder_due(accepted,day+20,day,day-6)
    or public.artisan_work_reminder_due(accepted,day+20,day,day)
    or not public.artisan_work_reminder_due('2026-12-10T20:00:00Z',day+20,day)
    or public.artisan_work_reminder_due('2026-12-11T20:00:00Z',day+20,day)
    or public.artisan_work_reminder_due(null,day+20,day)
    or public.artisan_work_reminder_due('2026-12-18T00:00:00Z',day+20,day) then
    raise exception 'FAIL: weekly or India calendar boundary is incorrect.';
  end if;
  for n in 0..7 loop
    if public.artisan_work_reminder_due(accepted,day+n,day,day-2) is distinct from (n in (7,4,1)) then
      raise exception 'FAIL: final-week reminders must be 7, 4 and 1 day before delivery, replacing weekly reminders.';
    end if;
  end loop;
  if not public.artisan_work_reminder_due(accepted,day-7,day)
    or public.artisan_work_reminder_due(accepted,day-6,day)
    or public.artisan_work_reminder_due(accepted,day-10,day,day-6)
    or not public.artisan_work_reminder_due(accepted,day-10,day,day-7) then
    raise exception 'FAIL: overdue reminders must recur no more than weekly.';
  end if;
  if public.queue_artisan_work_reminders()<>0 or public.queue_artisan_work_reminders(true)<>1
    or public.queue_artisan_work_reminders(true)<>0 or public.queue_artisan_work_reminders()<>0 then
    raise exception 'FAIL: start-today reminders were missed or duplicated.';
  end if;
end $$;
create temporary table progress_token as
  select token from public.artisan_work_progress_emails where assignment_id=(select assignment_id from progress_fixture) and kind='reminder';
grant select on progress_token to anon,service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$
declare jobs jsonb;
begin
  jobs := public.claim_artisan_work_progress_emails();
  if jsonb_array_length(jobs)<>1 or jobs->0->>'kind'<>'reminder'
    or jobs->0->>'recipientEmail'<>'maker@example.test'
    or jobs->0->>'token'<>(select token from progress_token)
    or public.claim_artisan_work_progress_emails()<>'[]'::jsonb then
    raise exception 'FAIL: reminder claim, recipient, private link or lease incorrect.';
  end if;
end $$;
reset role;
select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
do $$
declare private_token text; result jsonb; fixture record; details jsonb; invalid jsonb;
begin
  select * into fixture from progress_fixture;
  select token into private_token from progress_token;
  begin
    perform public.read_artisan_work_progress(fixture.original_token);
    raise exception 'FAIL: expired original link accepted.';
  exception when others then if sqlerrm not like 'Invalid or expired progress link.%' then raise; end if; end;
  begin
    perform public.read_artisan_work_progress(repeat('0',64));
    raise exception 'FAIL: unknown token accepted.';
  exception when others then if sqlerrm not like 'Invalid or expired progress link.%' then raise; end if; end;
  result := public.read_artisan_work_progress(private_token);
  if result->>'assignmentId'<>fixture.assignment_id::text or result->'latestUpdate'<>'null'::jsonb
    or result->'items'<>'[{"name":"Flower","quantity":2}]'::jsonb
    or result::text like '%maker@example.test%' or result::text like '%rateWithYarn%' or result::text like '%token_hash%' then
    raise exception 'FAIL: progress view is incorrect or exposes unnecessary private data.';
  end if;
  details := '{"completedQuantities":[2],"status":"help_needed","expectedDate":null,"comment":"Need packaging material."}'::jsonb;
  for invalid in select value from jsonb_array_elements(jsonb_build_array(
    jsonb_set(details,'{completedQuantities}','[3]'),jsonb_set(details,'{completedQuantities}','[-1]'),
    jsonb_set(details,'{completedQuantities}','[0.5]'),jsonb_set(details,'{completedQuantities}','[]'),
    jsonb_set(details,'{comment}','""'),jsonb_set(details,'{comment}',to_jsonb(repeat('x',2001))),
    jsonb_set(details,'{status}','"invalid"'),
    jsonb_set(details,'{expectedDate}',to_jsonb(((now() at time zone 'Asia/Kolkata')::date-1)::text))
  )) loop
    begin
      perform public.submit_artisan_work_progress(private_token,gen_random_uuid(),invalid);
      raise exception 'FAIL: invalid progress accepted.';
    exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  end loop;
  perform public.submit_artisan_work_progress(private_token,fixture.update_id,details);
  perform public.submit_artisan_work_progress(private_token,fixture.update_id,details);
  begin
    perform public.submit_artisan_work_progress(private_token,fixture.update_id,jsonb_set(details,'{comment}','"Changed"'));
    raise exception 'FAIL: changed request replay accepted.';
  exception when others then if sqlerrm not like 'This progress request changed.%' then raise; end if; end;
  begin
    perform public.submit_artisan_work_progress(private_token,gen_random_uuid(),details);
    raise exception 'FAIL: submission throttle missing.';
  exception when others then if sqlerrm not like 'Please wait one minute%' then raise; end if; end;
end $$;
reset role;
do $$ begin
  if (select count(*) from public.artisan_work_progress where assignment_id=(select assignment_id from progress_fixture))<>1
    or (select count(*) from public.artisan_work_progress_emails where progress_id=(select update_id from progress_fixture))<>1
    or (select completed_at from public.artisan_work_assignments where id=(select assignment_id from progress_fixture)) is not null then
    raise exception 'FAIL: duplicate submissions, duplicate notifications, or progress auto-completed work.';
  end if;
end $$;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$
declare jobs jsonb;
begin
  jobs := public.claim_artisan_work_progress_emails();
  if jsonb_array_length(jobs)<>1 or jobs->0->>'kind'<>'progress'
    or jobs->0->>'recipientEmail'<>'info@luviacreations.com'
    or jobs->0->'progress'->'details'->>'comment'<>'Need packaging material.'
    or jobs->0->'token'<>'null'::jsonb then raise exception 'FAIL: admin notification snapshot incorrect.'; end if;
end $$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal2','session_id',session_id,
  'amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',floor(extract(epoch from now())))))::text,true) from progress_fixture;
set local role authenticated;
do $$
declare entry jsonb; fixture record;
begin
  select * into fixture from progress_fixture;
  entry := public.list_artisan_work_assignments(fixture.artisan_id)->0;
  -- The base history joins an offer email, as it does for every real assignment.
  if entry is not null then raise exception 'FAIL: incomplete synthetic assignment unexpectedly has offer history.'; end if;
end $$;
reset role;
insert into public.artisan_work_emails(assignment_id,kind) select assignment_id,'offer' from progress_fixture;
set local role authenticated;
do $$
declare entry jsonb; fixture record;
begin
  select * into fixture from progress_fixture;
  entry := public.list_artisan_work_assignments(fixture.artisan_id)->0;
  if entry->'progress'->'updates'->0->'details'->>'status'<>'help_needed'
    or jsonb_array_length(entry->'progress'->'reminders')<>1
    or entry::text like '%token_hash%' then raise exception 'FAIL: admin progress history missing or includes token hashes.'; end if;
  perform public.complete_artisan_work_assignment(fixture.assignment_id);
end $$;
reset role;
-- Completed work cancels unsent reminders and cannot accept a new progress request.
update public.artisan_work_progress_emails set next_attempt_at=now() where assignment_id=(select assignment_id from progress_fixture);
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$ begin
  perform public.claim_artisan_work_progress_emails();
  if exists(select 1 from public.artisan_work_progress_emails where assignment_id=(select assignment_id from progress_fixture)
    and kind='reminder' and (attempts<>8 or token is not null)) then raise exception 'FAIL: completed work reminder not cancelled.'; end if;
end $$;
reset role;
select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
do $$ begin
  if public.read_artisan_work_progress((select token from progress_token))->>'completedAt' is null then
    raise exception 'FAIL: completed status is missing from artisan view.';
  end if;
  begin
    perform public.submit_artisan_work_progress((select token from progress_token),gen_random_uuid(),
      '{"completedQuantities":[2],"status":"on_track","expectedDate":null,"comment":""}'::jsonb);
    raise exception 'FAIL: completed work accepted a new progress update.';
  exception when others then if sqlerrm not like 'This assignment is already completed.%' then raise; end if; end;
end $$;
reset role;
update public.artisan_work_progress_links set expires_at=now()-interval '1 second' where assignment_id=(select assignment_id from progress_fixture);
set local role anon;
do $$ begin
  begin
    perform public.read_artisan_work_progress((select token from progress_token));
    raise exception 'FAIL: expired progress link accepted.';
  exception when others then if sqlerrm not like 'Invalid or expired progress link.%' then raise; end if; end;
end $$;
reset role;
update public.artisan_work_assignments set completed_at=null where id=(select assignment_id from progress_fixture);
update public.artisan_work_progress_links set expires_at=now()+interval '1 day' where assignment_id=(select assignment_id from progress_fixture);
update public.artisan_work_progress set created_at=now()-interval '2 minutes' where assignment_id=(select assignment_id from progress_fixture);
insert into public.artisan_work_progress(id,assignment_id,details,created_at)
  select gen_random_uuid(),assignment_id,'{"completedQuantities":[2],"status":"on_track","expectedDate":null,"comment":""}'::jsonb,
    now()-interval '2 minutes' from progress_fixture cross join generate_series(1,9);
set local role anon;
do $$ begin
  begin
    perform public.submit_artisan_work_progress((select token from progress_token),gen_random_uuid(),
      '{"completedQuantities":[2],"status":"on_track","expectedDate":null,"comment":""}'::jsonb);
    raise exception 'FAIL: rolling daily limit is missing.';
  exception when others then if sqlerrm not like 'The limit of 10 updates in 24 hours%' then raise; end if; end;
end $$;
reset role;
update public.artisan_applications set status='Inactive' where id=(select artisan_id from progress_fixture);
set local role anon;
do $$ begin
  begin
    perform public.read_artisan_work_progress((select token from progress_token));
    raise exception 'FAIL: progress link for an inactive artisan accepted.';
  exception when others then if sqlerrm not like 'Invalid or expired progress link.%' then raise; end if; end;
end $$;
reset role;
select set_config('request.jwt.claims','{"role":"authenticated"}',true);
set local role authenticated;
do $$ begin
  begin
    perform public.list_artisan_work_assignments((select artisan_id from progress_fixture));
    raise exception 'FAIL: unverified session can read progress history.';
  exception when others then if sqlerrm not like 'Verified admin access required.%' then raise; end if; end;
end $$;
reset role;
rollback;
