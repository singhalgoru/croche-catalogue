do $$
begin
  if (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname in ('artisan_work_progress','artisan_work_progress_links','artisan_work_progress_emails')
      and c.relrowsecurity)<>3 then raise exception 'Work progress tables or row-level security are missing.'; end if;
  if has_table_privilege('anon','public.artisan_work_progress','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('authenticated','public.artisan_work_progress','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('anon','public.artisan_work_progress_links','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('authenticated','public.artisan_work_progress_links','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('anon','public.artisan_work_progress_emails','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('authenticated','public.artisan_work_progress_emails','SELECT,INSERT,UPDATE,DELETE')
    or has_function_privilege('anon','public.queue_artisan_work_reminders(boolean)','EXECUTE')
    or has_function_privilege('authenticated','public.queue_artisan_work_reminders(boolean)','EXECUTE')
    or has_function_privilege('anon','public.claim_artisan_work_progress_emails()','EXECUTE')
    or has_function_privilege('authenticated','public.claim_artisan_work_progress_emails()','EXECUTE')
    or has_function_privilege('anon','public.resolve_artisan_work_progress_link(text)','EXECUTE')
    or has_function_privilege('authenticated','public.resolve_artisan_work_progress_link(text)','EXECUTE')
    or has_function_privilege('authenticated','public.list_artisan_work_assignments_before_progress(uuid)','EXECUTE')
    or has_function_privilege('anon','public.list_artisan_work_assignments(uuid)','EXECUTE')
    or not has_function_privilege('authenticated','public.list_artisan_work_assignments(uuid)','EXECUTE')
    or not has_function_privilege('anon','public.read_artisan_work_progress(text)','EXECUTE')
    or not has_function_privilege('anon','public.submit_artisan_work_progress(text,uuid,jsonb)','EXECUTE')
    or not has_function_privilege('service_role','public.claim_artisan_work_progress_emails()','EXECUTE')
    or has_table_privilege('anon','public.artisan_work_assignments','SELECT')
    or has_table_privilege('authenticated','public.artisan_work_attachments','SELECT')
    or has_function_privilege('anon','public.create_artisan_work_assignment(uuid,uuid,jsonb)','EXECUTE')
    or has_function_privilege('authenticated','public.claim_artisan_work_emails()','EXECUTE')
    or has_function_privilege('authenticated','public.create_artisan_work_assignment_base(uuid,uuid,jsonb)','EXECUTE') then
    raise exception 'Work progress privileges are incorrect.';
  end if;
  if not exists(select 1 from cron.job where jobname='artisan-work-progress-reminders' and schedule='30 3 * * *')
    or not exists(select 1 from cron.job where jobname='purge-artisan-work-progress-tokens') then
    raise exception 'Work progress cron configuration is missing.';
  end if;
end $$;
