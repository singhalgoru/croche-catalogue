alter table public.products
  add column card_name text,
  add column seo_heading text,
  add column seo_title text;

alter table public.products
  add constraint products_card_name_length
    check (card_name is null or char_length(card_name) <= 160),
  add constraint products_seo_heading_length
    check (seo_heading is null or char_length(seo_heading) <= 160),
  add constraint products_seo_title_length
    check (seo_title is null or char_length(seo_title) <= 60);
