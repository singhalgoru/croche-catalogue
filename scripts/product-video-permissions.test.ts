// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
const migration = readFileSync(new URL('../supabase/migrations/20261018130000_product_making_videos.sql', import.meta.url), 'utf8');
const edge = readFileSync(new URL('../supabase/functions/product-videos/index.ts', import.meta.url), 'utf8');
const dispatch = readFileSync(new URL('../supabase/migrations/20261018142000_dispatch_product_video_processing.sql', import.meta.url), 'utf8');
const workflow = readFileSync(new URL('../.github/workflows/process-product-videos.yml', import.meta.url), 'utf8');
const music = readFileSync(new URL('../supabase/migrations/20261018160000_product_video_music.sql', import.meta.url), 'utf8');
const audioPolicy = readFileSync(new URL('../supabase/migrations/20261018190000_product_video_audio_policy.sql', import.meta.url), 'utf8');
const multipart = readFileSync(new URL('../supabase/migrations/20261018173000_product_video_multipart.sql', import.meta.url), 'utf8');
it('persists product-readable asset names and restricts verified replacement cleanup to retired jobs', () => {
  const cleanup = readFileSync(new URL('../supabase/migrations/20261023140000_product_video_asset_cleanup.sql', import.meta.url), 'utf8');
  expect(cleanup).toContain('public_asset_name=coalesce(j.public_asset_name');
  expect(cleanup).toContain('if not public.is_catalogue_admin()');
  expect(cleanup).toContain("j.status='replaced' and not j.writer_active");
  expect(cleanup).toContain('not exists(select 1 from product_making_videos v where v.job_id=j.id)');
  expect(cleanup).toContain('from public,anon,authenticated');
  expect(cleanup).toContain('grant execute on function public.finish_replaced_product_video_cleanup(uuid) to service_role');
  expect(workflow).toContain('and(status.eq.replaced,assets_deleted_at.is.null)');
});
it('bounds multipart originals to 500 MB, serializes writers and restricts transfer completion to the service role', () => {
  expect(multipart).toContain('source_bytes between 1 and 524288000');
  expect(multipart).toContain('if not public.is_catalogue_admin()');
  expect(multipart).toContain('where id=p_job_id for update');
  expect(multipart).toContain("j.status <> 'receiving' or j.writer_active");
  expect(multipart).toContain("interval '20 minutes'");
  expect(multipart).toContain('p_part <> jsonb_array_length(j.original_parts)+1');
  expect(multipart).toContain('j.music_bytes is not null and not j.music_uploaded');
  expect(multipart).toContain('lease=p_lease and writer_active for update');
  expect(multipart).toContain('from public,anon,authenticated');
  expect(multipart).toContain('grant execute on function public.finish_product_video_transfer(uuid,uuid,text,text,text,text) to service_role');
});
it('stores supplied music as replace-only and restricts brand music and draft reprocessing to admins', () => {
  expect(audioPolicy).toContain("music_mode='replace'");
  expect(audioPolicy).toContain("music_source in ('brand')");
  expect(audioPolicy).toContain("music_source='brand' and music_bytes is null and music_type is null and music_mode is null");
  for (const fn of ['reserve_product_video_with_brand_music(uuid,bigint)', 'reprocess_product_video(uuid,text)']) {
    expect(audioPolicy).toContain(`revoke all on function public.${fn} from public,anon`);
    expect(audioPolicy).toContain(`grant execute on function public.${fn} to authenticated`);
  }
  expect(audioPolicy.match(/if not public\.is_catalogue_admin\(\)/g)).toHaveLength(3);
  expect(audioPolicy).toContain("status='review' and not writer_active");
  expect(audioPolicy).toContain("p_music not in ('keep','brand','none')");
  expect(edge).toContain("=== 'install-brand-music') return await installBrandMusic(request)");
});

it('restricts music reservation to admins, requires acknowledged rights and constrains nullable metadata', () => {
  expect(music).toContain('if not public.is_catalogue_admin()');
  expect(music).toContain('p_music_rights is distinct from true');
  expect(music).toContain('p_music_bytes is null or p_music_type is null or p_music_mode is null');
  expect(music).toContain('music_bytes between 1 and 20971520');
  expect(music).toContain("music_mode in ('mix','replace')");
  expect(music).toContain('from public,anon');
  expect(music).toContain('to authenticated');
  expect(music).toContain('public.reserve_product_video(p_product_id,p_bytes)');
});
it('dispatches only actual user-created work with no recurring idle workflow budget', () => {
  expect(workflow).not.toContain('schedule:');
  expect(workflow).not.toContain('cron:');
  expect(workflow).toContain('timeout-minutes: 14');
  expect(workflow).toContain('has_work');
  expect(workflow).toContain('storage_check:');
  expect(workflow).toContain("R2_OBJECT_CHECK_ONLY: 'true'");
  expect(workflow).toContain('timeout-minutes: 5');
  expect(workflow).toContain('test -f public/images/luvia-logo-480.webp');
  expect(dispatch).toContain("name='github_deploy_token'");
  expect(dispatch).toContain("from public,anon,authenticated");
  expect(dispatch).toContain("new.status='queued'");
  expect(dispatch).toContain("new.status='discarding'");
});
it('protects direct metadata writes, private jobs and all worker-only RPCs', () => {
  expect(migration).toContain('revoke all on public.product_making_videos, public.product_video_jobs from anon,authenticated');
  expect(migration).toContain('alter table public.product_video_jobs enable row level security');
  expect(migration).toContain('alter table public.product_making_videos enable row level security');
  const workerPrivileges = migration.split('revoke all on function public.claim_product_video()')[1];
  expect(workerPrivileges).toContain('from public,anon,authenticated');
  expect(workerPrivileges).toContain('public.finish_product_video_publish');
  expect(workerPrivileges).toContain('public.finish_product_video_discard');
  const publicPolicy = migration.split('create policy "Published making videos"')[1].split(';')[0];
  expect(publicPolicy).toContain('p.published');
  expect(publicPolicy).not.toContain('is_catalogue_admin');
  for (const fn of ['reserve_product_video', 'begin_product_video_upload', 'remove_product_video', 'discard_product_video', 'begin_product_video_publish']) {
    expect(migration.split(`create function public.${fn}`)[1].split('end $$;')[0]).toContain('if not public.is_catalogue_admin()');
  }
});
it('stages processing privately and makes publication a separate, leased admin action', () => {
  const processing = migration.split('create function public.finish_product_video(')[1].split('end $$;')[0];
  expect(processing).toContain("status='review'");
  expect(processing).not.toContain('product_making_videos');
  const discard = migration.split('create function public.discard_product_video(')[1].split('end $$;')[0];
  expect(discard).toContain("status='discarding'");
  expect(discard).not.toContain('delete from product_making_videos');
  expect(migration).toContain('if j.writer_active then return false');
  expect(migration).toContain('lease=p_lease');
  expect(migration).toContain('for update skip locked limit 1');
});
it('authenticates binary uploads and private preview URLs, and never signs reusable upload URLs', () => {
  expect(edge).toContain('db.auth.getUser()');
  expect(edge).toContain("db.rpc('is_catalogue_admin')");
  expect(edge).toContain('bucket === publicBucket');
  expect(edge).toContain("url.searchParams.set('X-Amz-Expires', '300')");
  expect(edge).toContain("job.status !== 'review'");
  expect(edge).toContain("method: 'GET', aws: { signQuery: true }");
  expect(edge).not.toContain("method: 'PUT', aws: { signQuery: true }");
  expect(edge).toContain('p_filename: body.filename');
});
