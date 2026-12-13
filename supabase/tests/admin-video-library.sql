begin;

alter table public.product_video_jobs disable trigger user;
create or replace function public.is_catalogue_admin()
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce(auth.jwt()->>'test_admin' = 'true', false) $$;

create temporary table video_library_fixture as
select a.user_id, p.id as product_id
from public.catalogue_admins a cross join public.products p
where not exists(select 1 from public.product_video_jobs j where j.product_id=p.id
  and j.status in ('uploading','receiving','queued','processing','review','publishing','discarding'))
order by a.user_id, p.id limit 1;
select set_config('request.jwt.claims', jsonb_build_object('test_admin',true,'sub',user_id)::text, true)
  from video_library_fixture;

do $$
declare source_id uuid; product_id uuid; copied public.product_video_jobs; lease_id uuid;
begin
  select f.product_id into product_id from video_library_fixture f;
  if product_id is null then raise exception 'An admin and product without an active video draft are required.'; end if;
  if has_function_privilege('anon','public.reserve_library_video(text,text,bigint,text,bigint,text,boolean)','execute')
    or has_function_privilege('authenticated','public.finish_library_video_attachment(uuid,uuid,text)','execute') then
    raise exception 'Video library RPC privileges are too broad.';
  end if;
  perform set_config('request.jwt.claims', '{"test_admin":"false"}', true);
  begin
    perform public.reserve_library_video('tests','video.mp4',1000,null,null,null,false);
    raise exception 'Non-admin reserved a library video.';
  exception when raise_exception then
    if sqlerrm <> 'Admin access required' then raise; end if;
  end;
  perform set_config('request.jwt.claims', jsonb_build_object('test_admin',true,
    'sub',(select user_id from video_library_fixture))::text, true);
  source_id := public.reserve_library_video('tests/roses','video.mp4',1000,null,null,null,false);
  update public.product_video_jobs set status='queued',created_at='-infinity' where id=source_id;
  select j.lease into lease_id from public.claim_product_video() j where j.id=source_id;
  if lease_id is null then raise exception 'Standalone library job was not claimed.'; end if;
  if not public.finish_product_video(source_id,lease_id,1000,10,720,480,null) then
    raise exception 'Standalone library job did not reach review.';
  end if;
  select * into copied from public.begin_library_video_attachment(source_id,product_id);
  if copied.library_source_job_id is distinct from source_id or not copied.writer_active then
    raise exception 'Attachment is not fenced against library deletion.';
  end if;
  if copied.original_deleted_at is not null then
    raise exception 'Attachment would skip published private asset cleanup.';
  end if;
  begin
    perform public.discard_library_video_draft(source_id);
    raise exception 'An in-progress product attachment did not block deletion.';
  exception when raise_exception then
    if sqlerrm <> 'This video is used by a product or an attachment is in progress.' then raise; end if;
  end;
  if not public.finish_library_video_attachment(copied.id,copied.lease,null) then
    raise exception 'Library attachment did not reach review.';
  end if;
  begin
    perform public.reprocess_product_video(copied.id);
    raise exception 'A library copy without an original could be reprocessed.';
  exception when raise_exception then
    if sqlerrm <> 'Only a private draft awaiting review can be reprocessed.' then raise; end if;
  end;
  begin
    perform public.discard_library_video_draft(source_id);
    raise exception 'A product draft did not block library deletion.';
  exception when raise_exception then
    if sqlerrm <> 'This video is used by a product or an attachment is in progress.' then raise; end if;
  end;
  update public.product_video_jobs set status='cancelled' where id=copied.id;
  perform public.discard_library_video_draft(source_id);
  begin
    perform public.begin_library_video_attachment(source_id,product_id);
    raise exception 'A deleting library video could be attached.';
  exception when raise_exception then
    if sqlerrm <> 'Library video is not ready for selection.' then raise; end if;
  end;
end $$;

rollback;
