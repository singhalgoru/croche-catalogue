alter table public.categories add column short_description text;

alter table public.categories add constraint category_short_description_length check (
  short_description is null or (
    char_length(short_description) <= 500
    and (btrim(short_description) = '' or cardinality(regexp_split_to_array(btrim(short_description), '\s+')) <= 20)
  )
);

create function public.save_category_content_with_summary(
  category_name text, category_overview text, category_cover_image text, category_hotspots jsonb,
  selected_product_ids uuid[], show_category boolean, feature_in_ticker boolean, category_summary text
)
returns text language plpgsql security definer set search_path = '' as $$
declare previous_cover text;
begin
  if not public.is_catalogue_admin() then
    raise exception 'Catalogue administrator access is required.';
  end if;
  if category_summary is null or char_length(category_summary) > 500
    or (btrim(category_summary) <> '' and cardinality(regexp_split_to_array(btrim(category_summary), '\s+')) > 20) then
    raise exception 'The short description must contain at most 20 words and 500 characters.';
  end if;
  previous_cover := public.save_category_content(
    category_name, category_overview, category_cover_image, category_hotspots,
    selected_product_ids, show_category, feature_in_ticker
  );
  update public.categories c set short_description = btrim(category_summary) where c.name = category_name;
  return previous_cover;
end;
$$;
revoke all on function public.save_category_content_with_summary(text,text,text,jsonb,uuid[],boolean,boolean,text) from public, anon;
grant execute on function public.save_category_content_with_summary(text,text,text,jsonb,uuid[],boolean,boolean,text) to authenticated;
