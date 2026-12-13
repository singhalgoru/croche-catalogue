#!/usr/bin/env bash
set -euo pipefail

: "${RESTORED_DB:?Run only against the throwaway restored database}"
tmp="$(mktemp -d)"
owner="$(psql "$RESTORED_DB" -Atq -v ON_ERROR_STOP=1 -c 'select user_id from public.catalogue_admins order by user_id limit 1')"
id="$(psql "$RESTORED_DB" -Atq -v ON_ERROR_STOP=1 -c 'select gen_random_uuid()')"
test -n "$owner"
psql "$RESTORED_DB" -Atq -v ON_ERROR_STOP=1 -c "select pg_get_functiondef('public.is_catalogue_admin()'::regprocedure)" > "$tmp/admin.sql"
cleanup() {
  psql "$RESTORED_DB" -q -v ON_ERROR_STOP=1 -c "delete from public.product_drafts where payload->>'image' = '$id'; delete from public.admin_image_assets where id = '$id';" || true
  psql "$RESTORED_DB" -q -v ON_ERROR_STOP=1 -f "$tmp/admin.sql" || true
  rm -f "$tmp/admin.sql" "$tmp/writer.log" "$tmp/delete.log" "$tmp/error.log"
  rmdir "$tmp"
}
trap cleanup EXIT

psql "$RESTORED_DB" -q -v ON_ERROR_STOP=1 <<SQL
create or replace function public.is_catalogue_admin() returns boolean language sql stable security definer set search_path = '' as \$\$ select true \$\$;
insert into public.admin_image_assets(id, folder, filename, image_path, image_url, uploaded_by)
values ('$id','image-race-test','fixture.webp','r2:products/image-race-test/$owner/$id',
  'https://images.luviacreations.com/products/image-race-test/$owner/$id.webp','$owner');
SQL

wait_for_sleep() {
  for _ in $(seq 1 50); do
    if [ "$(psql "$RESTORED_DB" -Atq -c "select count(*) from pg_stat_activity where application_name = '$1' and wait_event = 'PgSleep'")" = 1 ]; then return; fi
    sleep 0.1
  done
  echo "Timed out waiting for $1" >&2
  exit 1
}

psql "$RESTORED_DB" -q -v ON_ERROR_STOP=1 > "$tmp/writer.log" 2>&1 <<SQL &
set application_name = 'image_race_writer';
begin;
insert into public.product_drafts(payload) values (jsonb_build_object('image', '$id'));
select pg_sleep(8);
commit;
SQL
writer=$!
wait_for_sleep image_race_writer
if psql "$RESTORED_DB" -q -v ON_ERROR_STOP=1 -c "select public.begin_admin_image_delete('$id')" > "$tmp/error.log" 2>&1; then
  echo 'Deletion succeeded while a concurrent reference committed.' >&2; exit 1
fi
grep -q 'This image is still in use' "$tmp/error.log"
wait "$writer"
psql "$RESTORED_DB" -q -v ON_ERROR_STOP=1 -c "delete from public.product_drafts where payload->>'image' = '$id'"

psql "$RESTORED_DB" -q -v ON_ERROR_STOP=1 > "$tmp/delete.log" 2>&1 <<SQL &
set application_name = 'image_race_delete';
begin;
select public.begin_admin_image_delete('$id');
select pg_sleep(8);
commit;
SQL
deleting=$!
wait_for_sleep image_race_delete
if psql "$RESTORED_DB" -q -v ON_ERROR_STOP=1 -c "insert into public.product_drafts(payload) values (jsonb_build_object('image', '$id'))" > "$tmp/error.log" 2>&1; then
  echo 'A concurrent reference was created while deletion committed.' >&2; exit 1
fi
grep -q 'referenced library image is being deleted' "$tmp/error.log"
wait "$deleting"
echo 'Image deletion concurrency checks passed.'
