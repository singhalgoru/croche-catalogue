create table public.artisan_work_progress (
  id uuid primary key,
  assignment_id uuid not null references public.artisan_work_assignments(id) on delete restrict,
  details jsonb not null,
  created_at timestamptz not null default now()
);
create index artisan_work_progress_history on public.artisan_work_progress(assignment_id, created_at desc);

create table public.artisan_work_progress_links (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.artisan_work_assignments(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table public.artisan_work_progress_emails (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.artisan_work_assignments(id) on delete restrict,
  kind text not null check (kind in ('reminder', 'progress')),
  reminder_date date,
  progress_id uuid unique references public.artisan_work_progress(id) on delete restrict,
  token text,
  link_expires_at timestamptz,
  attempts integer not null default 0,
  first_attempt_at timestamptz,
  next_attempt_at timestamptz not null default now(),
  accepted_at timestamptz,
  provider_id text,
  last_error text,
  unique (assignment_id, reminder_date),
  check ((kind='reminder' and reminder_date is not null and progress_id is null and link_expires_at is not null)
    or (kind='progress' and reminder_date is null and progress_id is not null and token is null))
);
create index artisan_work_progress_emails_due on public.artisan_work_progress_emails(next_attempt_at)
  where accepted_at is null and attempts<8;

alter table public.artisan_work_progress enable row level security;
alter table public.artisan_work_progress_links enable row level security;
alter table public.artisan_work_progress_emails enable row level security;
revoke all on public.artisan_work_progress, public.artisan_work_progress_links, public.artisan_work_progress_emails
  from public, anon, authenticated;
grant all on public.artisan_work_progress, public.artisan_work_progress_links, public.artisan_work_progress_emails to service_role;

create function public.artisan_work_reminder_due(accepted_at timestamptz, delivery date, today date, last_reminder date default null)
returns boolean language sql immutable set search_path=''
as $$
  select accepted_at is not null and today>(accepted_at at time zone 'Asia/Kolkata')::date and (
    (today<delivery-7 and today>=coalesce(last_reminder,(accepted_at at time zone 'Asia/Kolkata')::date)+7)
    or delivery-today in (7,4,1)
    or (today>delivery and today>=greatest(coalesce(last_reminder,delivery),delivery)+7)
  );
$$;

create function public.queue_artisan_work_reminders(include_existing boolean default false)
returns integer language plpgsql security definer set search_path=''
as $$
declare assignment public.artisan_work_assignments; private_token text; email_id uuid;
  today date := (now() at time zone 'Asia/Kolkata')::date; queued integer := 0;
begin
  for assignment in
    select a.* from public.artisan_work_assignments a
    join public.artisan_applications app on app.id=a.application_id
    where a.accepted_at is not null and a.completed_at is null and app.status='Approved'
      and app.contact_email=a.recipient_email
      and ((include_existing and not exists(select 1 from public.artisan_work_progress_emails e
          where e.assignment_id=a.id and e.kind='reminder'))
        or public.artisan_work_reminder_due(a.accepted_at,(a.offer->>'deliveryDate')::date,today,
          (select max(e.reminder_date) from public.artisan_work_progress_emails e where e.assignment_id=a.id and e.kind='reminder')))
    for update of a skip locked
  loop
    private_token := encode(extensions.gen_random_bytes(32),'hex');
    email_id := null;
    insert into public.artisan_work_progress_emails(assignment_id,kind,reminder_date,token,link_expires_at)
      values(assignment.id,'reminder',today,private_token,now()+interval '30 days')
      on conflict (assignment_id,reminder_date) do nothing returning id into email_id;
    if email_id is not null then
      insert into public.artisan_work_progress_links(assignment_id,token_hash,expires_at)
        values(assignment.id,encode(extensions.digest(private_token,'sha256'),'hex'),now()+interval '30 days');
      queued := queued+1;
    end if;
  end loop;
  return queued;
end $$;

create function public.resolve_artisan_work_progress_link(private_token text)
returns uuid language plpgsql stable security definer set search_path=''
as $$
declare assignment_id uuid; token_digest text;
begin
  if private_token is null or private_token !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid or expired progress link. Contact Luvia.';
  end if;
  token_digest := encode(extensions.digest(private_token,'sha256'),'hex');
  select a.id into assignment_id from public.artisan_work_assignments a
    join public.artisan_applications app on app.id=a.application_id
    where a.accepted_at is not null and app.status='Approved' and app.contact_email=a.recipient_email
      and ((a.token_hash=token_digest and a.expires_at>now())
        or exists(select 1 from public.artisan_work_progress_links l
          where l.assignment_id=a.id and l.token_hash=token_digest and l.expires_at>now()));
  if assignment_id is null then raise exception 'Invalid or expired progress link. Contact Luvia.'; end if;
  return assignment_id;
end $$;

create function public.read_artisan_work_progress(token text)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare assignment public.artisan_work_assignments;
begin
  select * into assignment from public.artisan_work_assignments
    where id=public.resolve_artisan_work_progress_link(token);
  return jsonb_build_object('assignmentId',assignment.id,'recipientName',assignment.offer->>'recipientName',
    'subject',assignment.offer->>'subject','deliveryDate',assignment.offer->>'deliveryDate','completedAt',assignment.completed_at,
    'items',(select jsonb_agg(jsonb_build_object('name',i->>'name','quantity',i->'quantity') order by ordinal)
      from jsonb_array_elements(assignment.offer->'items') with ordinality as x(i,ordinal)),
    'latestUpdate',(select jsonb_build_object('id',p.id,'details',p.details,'createdAt',p.created_at)
      from public.artisan_work_progress p where p.assignment_id=assignment.id order by p.created_at desc,p.id limit 1));
end $$;

create function public.submit_artisan_work_progress(token text, request_id uuid, details jsonb)
returns uuid language plpgsql security definer set search_path=''
as $$
declare assignment public.artisan_work_assignments; existing public.artisan_work_progress;
  quantity jsonb; position bigint; expected_date date;
begin
  select * into assignment from public.artisan_work_assignments
    where id=public.resolve_artisan_work_progress_link(token) for update;
  if request_id is null then raise exception 'A progress request ID is required.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(request_id::text,0));
  select * into existing from public.artisan_work_progress p where p.id=request_id;
  if found then
    if existing.assignment_id is distinct from assignment.id or existing.details is distinct from details then
      raise exception 'This progress request changed. Reload before sending another update.';
    end if;
    return request_id;
  end if;
  if assignment.completed_at is not null then raise exception 'This assignment is already completed.'; end if;
  if jsonb_typeof(details) is distinct from 'object'
    or jsonb_typeof(details->'status') is distinct from 'string'
    or details->>'status' not in ('on_track','help_needed','delayed')
    or jsonb_typeof(details->'comment') is distinct from 'string' or length(details->>'comment')>2000
    or (details->>'status'<>'on_track' and length(btrim(details->>'comment'))=0)
    or jsonb_typeof(details->'completedQuantities') is distinct from 'array'
    or jsonb_array_length(details->'completedQuantities')<>jsonb_array_length(assignment.offer->'items')
    or coalesce(jsonb_typeof(details->'expectedDate'),'missing') not in ('string','null')
    or details - array['status','comment','completedQuantities','expectedDate'] <> '{}'::jsonb then
    raise exception 'Check completed quantities, progress status, expected date and comments (maximum 2000 characters).';
  end if;
  if details->>'expectedDate' is not null then
    if details->>'expectedDate' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Check the expected completion date.'; end if;
    expected_date := (details->>'expectedDate')::date;
    if expected_date < (now() at time zone 'Asia/Kolkata')::date then raise exception 'Expected completion cannot be in the past.'; end if;
  end if;
  for quantity,position in select value,ordinality from jsonb_array_elements(details->'completedQuantities') with ordinality
  loop
    if jsonb_typeof(quantity) is distinct from 'number' or quantity::text !~ '^[0-9]{1,5}$' then
      raise exception 'Completed quantities must be whole numbers between zero and the assigned quantity.';
    end if;
    if quantity::text::integer>(assignment.offer->'items'->(position::integer-1)->>'quantity')::integer then
      raise exception 'Completed quantities cannot exceed the assigned quantities.';
    end if;
  end loop;
  if exists(select 1 from public.artisan_work_progress p where p.assignment_id=assignment.id and p.created_at>now()-interval '1 minute') then
    raise exception 'Please wait one minute before sending another update.';
  end if;
  if (select count(*) from public.artisan_work_progress p where p.assignment_id=assignment.id
    and p.created_at>now()-interval '24 hours')>=10 then
    raise exception 'The limit of 10 updates in 24 hours has been reached. Contact Luvia directly for urgent help.';
  end if;
  insert into public.artisan_work_progress(id,assignment_id,details) values(request_id,assignment.id,details);
  insert into public.artisan_work_progress_emails(assignment_id,kind,progress_id) values(assignment.id,'progress',request_id);
  return request_id;
end $$;

alter function public.list_artisan_work_assignments(uuid) rename to list_artisan_work_assignments_before_progress;
revoke all on function public.list_artisan_work_assignments_before_progress(uuid) from public,anon,authenticated,service_role;
create function public.list_artisan_work_assignments(artisan_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
begin
  if not public.is_catalogue_admin() then raise exception 'Verified admin access required.'; end if;
  return coalesce((select jsonb_agg(entry || jsonb_build_object('progress',jsonb_build_object(
    'updates',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'details',p.details,'createdAt',p.created_at,
      'notificationSentAt',e.accepted_at,'notificationError',e.last_error,'notificationAttempts',e.attempts) order by p.created_at desc,p.id)
      from public.artisan_work_progress p left join public.artisan_work_progress_emails e on e.progress_id=p.id
      where p.assignment_id=(entry->>'id')::uuid),'[]'::jsonb),
    'reminders',coalesce((select jsonb_agg(jsonb_build_object('date',r.reminder_date,'sentAt',r.accepted_at,
      'error',r.last_error,'attempts',r.attempts) order by r.reminder_date desc)
      from public.artisan_work_progress_emails r where r.assignment_id=(entry->>'id')::uuid and r.kind='reminder'),'[]'::jsonb)
    )) order by ordinal)
    from jsonb_array_elements(public.list_artisan_work_assignments_before_progress(artisan_id)) with ordinality as x(entry,ordinal)),'[]'::jsonb);
end $$;

create function public.claim_artisan_work_progress_emails()
returns jsonb language plpgsql security definer set search_path=''
as $$
declare result jsonb;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Backend access required.'; end if;
  update public.artisan_work_progress_emails set attempts=8,token=null,
    last_error='Retry window expired. Check provider delivery before retrying.'
    where accepted_at is null and attempts<8 and first_attempt_at<now()-interval '23 hours';
  update public.artisan_work_progress_emails e set attempts=8,token=null,
    last_error='Reminder cancelled: work completed, link expired, or artisan approval/email changed.'
    from public.artisan_work_assignments a where a.id=e.assignment_id and e.kind='reminder'
      and e.accepted_at is null and e.attempts<8 and (a.completed_at is not null or e.link_expires_at<=now()
        or not exists(select 1 from public.artisan_applications app
          where app.id=a.application_id and app.status='Approved' and app.contact_email=a.recipient_email));
  with due as (
    select id from public.artisan_work_progress_emails where accepted_at is null and attempts<8 and next_attempt_at<=now()
      order by next_attempt_at for update skip locked limit 3
  ), claimed as (
    update public.artisan_work_progress_emails e set attempts=e.attempts+1,
      first_attempt_at=coalesce(e.first_attempt_at,now()),next_attempt_at=now()+interval '15 minutes'
      from due where e.id=due.id returning e.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'kind',c.kind,'token',c.token,'expiresAt',c.link_expires_at,
    'offer',a.offer,'recipientEmail',case when c.kind='reminder' then a.recipient_email else 'info@luviacreations.com' end,
    'progress',case when p.id is null then null else jsonb_build_object('id',p.id,'details',p.details,'createdAt',p.created_at) end)),'[]'::jsonb)
    into result from claimed c join public.artisan_work_assignments a on a.id=c.assignment_id
      left join public.artisan_work_progress p on p.id=c.progress_id;
  return result;
end $$;

revoke all on function public.artisan_work_reminder_due(timestamptz,date,date,date), public.queue_artisan_work_reminders(boolean),
  public.resolve_artisan_work_progress_link(text), public.read_artisan_work_progress(text),
  public.submit_artisan_work_progress(text,uuid,jsonb), public.list_artisan_work_assignments(uuid),
  public.claim_artisan_work_progress_emails() from public,anon,authenticated;
grant execute on function public.read_artisan_work_progress(text),public.submit_artisan_work_progress(text,uuid,jsonb) to anon,authenticated;
grant execute on function public.list_artisan_work_assignments(uuid) to authenticated;
grant execute on function public.queue_artisan_work_reminders(boolean),public.claim_artisan_work_progress_emails() to service_role;

create or replace function public.dispatch_artisan_application_emails()
returns void language plpgsql security definer set search_path=''
as $$
declare worker_secret text;
begin
  if not exists(select 1 from public.artisan_application_emails where accepted_at is null and next_attempt_at<=now() and attempts<8)
    and not exists(select 1 from public.product_pattern_emails where accepted_at is null and next_attempt_at<=now() and attempts<8)
    and not exists(select 1 from public.artisan_work_emails where accepted_at is null and next_attempt_at<=now() and attempts<8)
    and not exists(select 1 from public.artisan_work_progress_emails where accepted_at is null and next_attempt_at<=now() and attempts<8) then return; end if;
  select decrypted_secret into worker_secret from vault.decrypted_secrets where name='customer_welcome_worker_secret';
  if worker_secret is null then raise log 'Artisan email worker secret is missing; notifications remain queued.'; return; end if;
  perform net.http_post(
    url:='https://bblsjcjypdxntzlszliy.supabase.co/functions/v1/artisan-application-email-worker',
    headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||worker_secret),
    body:='{}'::jsonb,timeout_milliseconds:=1000);
end $$;

-- Enable only after the updated worker and main storefront have been deployed.
select cron.schedule('artisan-work-progress-reminders','30 3 * * *','select public.queue_artisan_work_reminders();');
select cron.alter_job(job_id:=jobid,active:=false) from cron.job where jobname='artisan-work-progress-reminders';
select cron.schedule('purge-artisan-work-progress-tokens','53 2 * * *',$job$
  update public.artisan_work_progress_emails set token=null where accepted_at is not null or attempts>=8;
  delete from public.artisan_work_progress_links where expires_at<=now();
$job$);
notify pgrst,'reload schema';
