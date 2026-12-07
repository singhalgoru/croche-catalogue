begin;
set local role service_role;
insert into public.recovery_backup_audit(entry_count) values (2);
reset role;
set local role authenticated;
do $$ declare rejected boolean := false; begin
  begin perform count(*) from public.recovery_backup_audit;
  exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'FAIL: authenticated user can read backup audit.'; end if;
  rejected := false;
  begin insert into public.recovery_backup_audit(entry_count) values (2);
  exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'FAIL: authenticated user can write backup audit.'; end if;
end $$;
reset role;
rollback;
