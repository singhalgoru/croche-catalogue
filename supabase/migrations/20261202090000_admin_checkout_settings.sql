create function public.update_live_checkout_enabled(p_enabled boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not coalesce(public.is_catalogue_admin(), false) then
    raise exception 'Verified catalogue admin access is required.' using errcode = '42501';
  end if;
  if p_enabled is null then
    raise exception 'A payment availability setting is required.' using errcode = '22023';
  end if;
  update public.checkout_settings set live_enabled = p_enabled where id;
  if not found then raise exception 'Checkout settings are not initialized.'; end if;
  return true;
end;
$$;

revoke all on function public.update_live_checkout_enabled(boolean) from public, anon;
grant execute on function public.update_live_checkout_enabled(boolean) to authenticated;

create trigger audit_checkout_settings_changes
after update on public.checkout_settings
for each row execute function public.audit_catalogue_change();
