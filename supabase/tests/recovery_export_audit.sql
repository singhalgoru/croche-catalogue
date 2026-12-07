begin;
create temporary table recovery_export_fixture as select gen_random_uuid() as owner_id;
grant select on recovery_export_fixture to authenticated, service_role;
insert into auth.users(id, email, email_confirmed_at, is_anonymous)
select owner_id, owner_id || '@example.invalid', now(), false from recovery_export_fixture;
set local role service_role;
insert into public.recovery_export_audit(actor_id, entry_count)
select owner_id, 2 from recovery_export_fixture;
do $$ begin
  if (select count(*) from public.recovery_export_audit
    where actor_id = (select owner_id from recovery_export_fixture) and entry_count = 2) <> 1 then
    raise exception 'FAIL: service role could not record the export.';
  end if;
end $$;
reset role;
set local role authenticated;
do $$ declare rejected boolean := false; begin
  begin perform count(*) from public.recovery_export_audit;
  exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'FAIL: authenticated user can read export audit.'; end if;
  rejected := false;
  begin insert into public.recovery_export_audit(actor_id, entry_count)
    select owner_id, 2 from recovery_export_fixture;
  exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'FAIL: authenticated user can write export audit.'; end if;
end $$;
reset role;
rollback;
