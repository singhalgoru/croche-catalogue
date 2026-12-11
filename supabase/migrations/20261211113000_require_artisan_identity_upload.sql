create function public.require_new_artisan_identity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.identity_type is null then
    raise exception 'Upload one masked government ID photo to submit your application.';
  end if;
  return new;
end;
$$;

create trigger require_new_artisan_identity
before insert on public.artisan_applications
for each row execute function public.require_new_artisan_identity();
