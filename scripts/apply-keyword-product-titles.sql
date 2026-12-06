begin;

do $$
declare
  updated_count integer;
begin
  update public.products p
  set seo_heading = proposed.new_heading, seo_title = proposed.new_title
  from (values
    ('lilac-ruffle-scrunchie', 'Crochet Lilac Ruffle Scrunchie – Handmade Hair Tie', 'Crochet Lilac Ruffle Scrunchie – Handmade | Luvia', 'Crochet Scrunchie – Lilac Ruffle Hair Tie', 'Crochet Scrunchie – Lilac Ruffle | Luvia'),
    ('mustard-pink-ruffle-scrunchie', 'Crochet Ruffle Scrunchie – Mustard Yellow with Pink Frills', 'Crochet Ruffle Scrunchie – Mustard & Pink | Luvia', 'Crochet Scrunchie – Mustard Yellow with Pink Frills', 'Crochet Scrunchie – Mustard & Pink | Luvia'),
    ('tricolour-ruffle-scrunchie', 'Crochet Tricolour Ruffle Scrunchie – Handmade Hair Tie', 'Crochet Tricolour Scrunchie – Handmade Hair Tie | Luvia', 'Crochet Scrunchie – Tricolour Ruffle Hair Tie', 'Crochet Scrunchie – Tricolour | Luvia'),
    ('mini-bow-hair-clips', 'Crochet Mini Bow Hair Clips – Pastel Set', 'Crochet Mini Bow Hair Clips – Pastel Set | Luvia', 'Crochet Hair Clips – Mini Bow Pastel Set', 'Crochet Hair Clips – Mini Bow Pastel Set | Luvia'),
    ('rose-tassel-hair-clip', 'Crochet Rose Tassel Hair Clip – Maroon Rose with Ivory Tassels', 'Crochet Rose Tassel Hair Clip – Maroon & Ivory | Luvia', 'Crochet Hair Clip – Maroon Rose with Ivory Tassels', 'Crochet Hair Clip – Rose & Tassels | Luvia')
  ) as proposed(slug, old_heading, old_title, new_heading, new_title)
  where p.public_slug = proposed.slug
    and p.seo_heading = proposed.old_heading
    and p.seo_title = proposed.old_title;
  get diagnostics updated_count = row_count;
  if updated_count <> 5 then
    raise exception 'Product titles changed; review all five current titles before applying keyword updates';
  end if;
end $$;

commit;
