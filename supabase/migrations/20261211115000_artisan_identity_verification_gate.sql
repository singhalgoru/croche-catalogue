alter table public.artisan_applications
  add column identity_verification_required boolean not null default false,
  add column identity_provider text,
  add column identity_provider_reference text,
  add column identity_verified_at timestamptz,
  add column identity_live_reviewed_at timestamptz,
  add column identity_live_reviewed_by uuid references auth.users(id) on delete set null,
  add constraint artisan_identity_provider_result check (
    (identity_provider is null and identity_provider_reference is null and identity_verified_at is null)
    or (length(btrim(identity_provider)) between 1 and 100
      and length(btrim(identity_provider_reference)) between 1 and 250
      and identity_verified_at is not null and identity_provider is not null and identity_provider_reference is not null)
  );
alter table public.artisan_applications alter column identity_verification_required set default true;

create function public.require_artisan_identity_verification()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.identity_verification_required and new.status in ('Trial','Approved')
    and (tg_op = 'INSERT' or new.status is distinct from old.status)
    and new.identity_live_reviewed_at is null then
    raise exception 'Complete the consented live video ID review before starting Trial or approving this artisan.';
  end if;
  return new;
end;
$$;
create trigger require_artisan_identity_verification
before insert or update of status on public.artisan_applications
for each row execute function public.require_artisan_identity_verification();

create function public.invalidate_replaced_artisan_identity()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.identity_expires_at is not null and new.identity_expires_at is distinct from old.identity_expires_at then
    new.identity_provider := null;
    new.identity_provider_reference := null;
    new.identity_verified_at := null;
    new.identity_live_reviewed_at := null;
    new.identity_live_reviewed_by := null;
  end if;
  return new;
end;
$$;
create trigger invalidate_replaced_artisan_identity
before update of identity_expires_at on public.artisan_applications
for each row execute function public.invalidate_replaced_artisan_identity();

create function public.confirm_artisan_live_identity_review(application_id uuid,expected_version integer,confirmed boolean)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare saved public.artisan_applications;
begin
  if not public.is_catalogue_admin() then raise exception 'Verified admin access required.'; end if;
  if confirmed is distinct from true then raise exception 'Confirm the consented live video ID review.'; end if;
  select * into saved from public.artisan_applications a where a.id=application_id for update;
  if not found or saved.version is distinct from expected_version then
    raise exception 'Application changed. Refresh before recording the live review.';
  end if;
  if saved.identity_live_reviewed_at is not null then raise exception 'A live identity review is already recorded.'; end if;
  if not exists(select 1 from public.artisan_identity_documents d
    where d.application_id=confirm_artisan_live_identity_review.application_id and d.expires_at>now()) then
    raise exception 'A current uploaded ID is required before recording the live video review.';
  end if;
  update public.artisan_applications a
  set identity_live_reviewed_at=now(),identity_live_reviewed_by=auth.uid(),version=version+1,updated_at=now()
  where a.id=application_id returning * into saved;
  insert into public.artisan_application_history(application_id,actor_id,action,old_status,new_status)
  values(application_id,auth.uid(),'Live video ID review completed with artisan consent',saved.status,saved.status);
  return to_jsonb(saved)-'user_id';
end;
$$;
revoke all on function public.confirm_artisan_live_identity_review(uuid,integer,boolean) from public,anon;
grant execute on function public.confirm_artisan_live_identity_review(uuid,integer,boolean) to authenticated;
