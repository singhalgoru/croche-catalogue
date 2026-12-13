create table public.admin_video_assets (
  job_id uuid primary key references public.product_video_jobs(id) on delete restrict,
  folder text not null check (char_length(folder) <= 240
    and folder ~ '^[a-z0-9][a-z0-9_-]{0,59}(/[a-z0-9][a-z0-9_-]{0,59})*$'),
  filename text not null check (char_length(filename) between 1 and 255),
  uploaded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index admin_video_assets_folder_idx on public.admin_video_assets(folder, created_at desc);
alter table public.admin_video_assets enable row level security;
revoke all on public.admin_video_assets from anon, authenticated;
grant select on public.admin_video_assets to authenticated;
grant all on public.admin_video_assets to service_role;
create policy "Admins can inspect video assets" on public.admin_video_assets
  for select to authenticated using (public.is_catalogue_admin());

alter table public.product_video_jobs add column library_source_job_id uuid
  references public.admin_video_assets(job_id) on delete restrict;
create index product_video_library_source_idx on public.product_video_jobs(library_source_job_id)
  where library_source_job_id is not null;

create or replace function public.reserve_product_video(p_product_id uuid,p_bytes bigint)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_id uuid;
begin
  if not public.is_catalogue_admin() then raise exception 'Admin access required'; end if;
  perform pg_advisory_xact_lock(18130000);
  if not exists(select 1 from products where id=p_product_id) then raise exception 'Product not found'; end if;
  if (select count(*) from product_video_jobs j where j.status in
    ('uploading','receiving','queued','processing','review','publishing','discarding')
    and not (j.status='review' and exists(select 1 from admin_video_assets a where a.job_id=j.id))) >= 20 then
    raise exception 'Video queue is full. Publish or discard existing drafts first.';
  end if;
  insert into product_video_jobs(product_id,source_bytes) values(p_product_id,p_bytes) returning id into v_id;
  return v_id;
exception when unique_violation then raise exception 'This product already has a video draft. Publish or discard it first.';
end $$;

create function public.reserve_library_video(
  p_folder text, p_filename text, p_bytes bigint, p_music_source text default null,
  p_music_bytes bigint default null, p_music_type text default null, p_music_rights boolean default false
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_catalogue_admin() then raise exception 'Admin access required'; end if;
  if p_folder is null or char_length(p_folder) > 240
    or p_folder !~ '^[a-z0-9][a-z0-9_-]{0,59}(/[a-z0-9][a-z0-9_-]{0,59})*$'
    or p_filename is null or char_length(trim(p_filename)) not between 1 and 255
    or p_bytes is null or p_bytes not between 1 and 524288000 then
    raise exception 'Invalid library video details.';
  end if;
  if p_music_source is not null and p_music_source <> 'brand' then raise exception 'Invalid music option.'; end if;
  if p_music_source is not null and (p_music_bytes is not null or p_music_type is not null)
    or (p_music_bytes is null) <> (p_music_type is null)
    or p_music_bytes is not null and (p_music_bytes not between 1 and 20971520
      or p_music_type not in ('audio/mpeg','audio/mp4','audio/wav','audio/x-wav')
      or p_music_rights is distinct from true) then
    raise exception 'Invalid music details.';
  end if;
  perform pg_advisory_xact_lock(18130000);
  if (select count(*) from product_video_jobs j where j.status in
    ('uploading','receiving','queued','processing','review','publishing','discarding')
    and not (j.status='review' and exists(select 1 from admin_video_assets a where a.job_id=j.id))) >= 20 then
    raise exception 'Video queue is full. Publish or discard existing drafts first.';
  end if;
  insert into product_video_jobs(source_bytes,music_source,music_bytes,music_type,music_mode)
    values(p_bytes,p_music_source,p_music_bytes,p_music_type,
      case when p_music_bytes is not null then 'replace' end) returning id into v_id;
  insert into admin_video_assets(job_id,folder,filename,uploaded_by)
    values(v_id,p_folder,trim(p_filename),auth.uid());
  return v_id;
end $$;
revoke all on function public.reserve_library_video(text,text,bigint,text,bigint,text,boolean) from public,anon;
grant execute on function public.reserve_library_video(text,text,bigint,text,bigint,text,boolean) to authenticated;

create or replace function public.claim_product_video()
returns setof public.product_video_jobs language plpgsql security definer set search_path=public as $$
declare v_id uuid;
begin
  update product_video_jobs set writer_active=false
    where status='discarding' and writer_active and updated_at<now()-interval '15 minutes';
  update product_video_jobs set status='review',writer_active=false,
    error='Publication was interrupted. Preview and publish again.',updated_at=now()
    where status='publishing' and updated_at<now()-interval '15 minutes';
  update product_video_jobs set status='failed',writer_active=false,
    error='Upload expired. Discard the draft and upload again.',updated_at=now()
    where status in ('uploading','receiving') and updated_at<now()-interval '20 minutes';
  update product_video_jobs set status='failed',writer_active=false,
    error='Processing timed out. Discard the draft and upload again.',updated_at=now()
    where status='processing' and updated_at<now()-interval '15 minutes' and attempts>=3;
  update product_video_jobs j set status='failed',error='Product was deleted. Files are retained.',updated_at=now()
    where j.product_id is null and not j.writer_active
      and j.status in ('uploading','queued','processing','review','publishing')
      and not exists(select 1 from admin_video_assets a where a.job_id=j.id);
  select j.id into v_id from product_video_jobs j where
    (j.product_id is not null or exists(select 1 from admin_video_assets a where a.job_id=j.id)) and
    (j.status='queued' or (j.status='processing' and j.updated_at<now()-interval '15 minutes' and j.attempts<3))
    order by j.created_at for update skip locked limit 1;
  return query update product_video_jobs set status='processing',lease=gen_random_uuid(),
    writer_active=true,attempts=attempts+1,updated_at=now() where id=v_id returning *;
end $$;

create or replace function public.finish_product_video(
  p_job_id uuid,p_lease uuid,p_video_bytes bigint,p_duration numeric,p_width integer,p_height integer,p_error text default null
) returns boolean language plpgsql security definer set search_path=public as $$
declare j public.product_video_jobs;
begin
  select * into j from product_video_jobs where id=p_job_id and lease=p_lease for update;
  if j.id is null then return false; end if;
  update product_video_jobs set writer_active=false where id=j.id;
  if j.status <> 'processing' then return false; end if;
  if j.product_id is null and not exists(select 1 from admin_video_assets where job_id=j.id) then
    update product_video_jobs set status='failed',error='Product was deleted. Files are retained.',updated_at=now() where id=j.id;
    return false;
  end if;
  if p_error is not null then
    update product_video_jobs set status='failed',error=left(p_error,500),updated_at=now() where id=j.id;
    return false;
  end if;
  if p_video_bytes is null or p_duration is null or p_width is null or p_height is null then
    raise exception 'Processed video metadata is incomplete.';
  end if;
  update product_video_jobs set status='review',error=null,updated_at=now(),video_bytes=p_video_bytes,
    duration_seconds=p_duration,width=p_width,height=p_height where id=j.id;
  return true;
end $$;

create function public.begin_library_video_attachment(p_job_id uuid,p_product_id uuid)
returns setof public.product_video_jobs language plpgsql security definer set search_path=public as $$
declare source public.product_video_jobs; v_id uuid;
begin
  if not public.is_catalogue_admin() then raise exception 'Admin access required'; end if;
  perform pg_advisory_xact_lock(18130000);
  select j.* into source from product_video_jobs j join admin_video_assets a on a.job_id=j.id
    where j.id=p_job_id and j.status='review' and not j.writer_active for update of j;
  if source.id is null then raise exception 'Library video is not ready for selection.'; end if;
  if not exists(select 1 from products where id=p_product_id) then raise exception 'Product not found.'; end if;
  if (select count(*) from product_video_jobs j where j.status in
    ('uploading','receiving','queued','processing','review','publishing','discarding')
    and not (j.status='review' and exists(select 1 from admin_video_assets a where a.job_id=j.id))) >= 20 then
    raise exception 'Video queue is full. Publish or discard existing drafts first.';
  end if;
  insert into product_video_jobs(product_id,status,source_bytes,writer_active,lease,library_source_job_id,
    video_bytes,duration_seconds,width,height)
    values(p_product_id,'receiving',source.source_bytes,true,gen_random_uuid(),source.id,
      source.video_bytes,source.duration_seconds,source.width,source.height) returning id into v_id;
  return query select * from product_video_jobs where id=v_id;
exception when unique_violation then raise exception 'This product already has a video draft. Publish or discard it first.';
end $$;
revoke all on function public.begin_library_video_attachment(uuid,uuid) from public,anon;
grant execute on function public.begin_library_video_attachment(uuid,uuid) to authenticated;

create or replace function public.reprocess_product_video(p_job_id uuid,p_music text default 'keep')
returns boolean language plpgsql security definer set search_path=public as $$
begin
  if not public.is_catalogue_admin() then raise exception 'Admin access required'; end if;
  if p_music is null or p_music not in ('keep','brand','none') then raise exception 'Invalid music option.'; end if;
  perform pg_advisory_xact_lock(18130000);
  update product_video_jobs set status='queued',error=null,attempts=0,lease=gen_random_uuid(),
    video_bytes=null,duration_seconds=null,width=null,height=null,updated_at=now(),
    music_source=case p_music when 'keep' then music_source when 'brand' then 'brand' else null end,
    music_bytes=case when p_music='keep' then music_bytes end,
    music_type=case when p_music='keep' then music_type end,
    music_mode=case when p_music='keep' then music_mode end
    where id=p_job_id and product_id is not null and status='review' and not writer_active
      and original_deleted_at is null and library_source_job_id is null;
  if not found then raise exception 'Only a private draft awaiting review can be reprocessed.'; end if;
  return true;
end $$;

create function public.finish_library_video_attachment(p_job_id uuid,p_lease uuid,p_error text default null)
returns boolean language plpgsql security definer set search_path=public as $$
declare j public.product_video_jobs;
begin
  select * into j from product_video_jobs where id=p_job_id and lease=p_lease and writer_active for update;
  if j.id is null then return false; end if;
  update product_video_jobs set writer_active=false,updated_at=now() where id=j.id;
  if j.status <> 'receiving' then return false; end if;
  if j.product_id is null or p_error is not null then
    update product_video_jobs set status='failed',error=left(coalesce(p_error,'Product was deleted. Files are retained.'),500)
      where id=j.id;
    return false;
  end if;
  update product_video_jobs set status='review',error=null where id=j.id;
  return true;
end $$;
revoke all on function public.finish_library_video_attachment(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.finish_library_video_attachment(uuid,uuid,text) to service_role;

create function public.discard_library_video_draft(p_job_id uuid)
returns setof public.product_video_jobs language plpgsql security definer set search_path=public as $$
begin
  if not public.is_catalogue_admin() then raise exception 'Admin access required'; end if;
  perform pg_advisory_xact_lock(18130000);
  perform 1 from product_video_jobs j join admin_video_assets a on a.job_id=j.id
    where j.id=p_job_id and j.product_id is null for update of j;
  if not found then raise exception 'Library video not found.'; end if;
  if exists(select 1 from product_video_jobs j where j.library_source_job_id=p_job_id
    and (j.writer_active or (j.product_id is not null and j.status not in ('cancelled','replaced')))) then
    raise exception 'This video is used by a product or an attachment is in progress.';
  end if;
  return query update product_video_jobs j set status='discarding',error=null,
    updated_at=case when j.status='discarding' then j.updated_at else now() end
    where j.id=p_job_id and j.product_id is null
      and j.status in ('uploading','receiving','queued','processing','review','failed','discarding')
      and exists(select 1 from admin_video_assets a where a.job_id=j.id)
    returning j.*;
  if not found then raise exception 'The library video cannot be deleted in its current state.'; end if;
end $$;
revoke all on function public.discard_library_video_draft(uuid) from public,anon;
grant execute on function public.discard_library_video_draft(uuid) to authenticated;
