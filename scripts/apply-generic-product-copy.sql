begin;

do $$
declare
  updated_count integer;
begin
  update public.products
  set description = 'Discover this handmade crochet hanging charm, suspended from a web. This playful piece adds a touch of handmade detail to your car or study table.',
      dimensions = 'Hanging charm: 2.5–3 inches; web: 7–8 inches.',
      included_items = 'One hanging crochet charm'
  where id = '72748f0b-c6ca-48e4-ba24-5b9a33181849'
    and public_slug = 'hanging-spider-man'
    and description = 'Discover this charming handmade crochet hanging Spider-Man, suspended from a web. Crafted with care, this playful piece adds a fun touch to your car or study table.'
    and dimensions = '2.5-3 Inches spiderman hanging with 7-8 inches web'
    and included_items = 'One Hanging Spiderman';
  get diagnostics updated_count = row_count;
  if updated_count <> 1 then
    raise exception 'Hanging charm changed; review its current fields before applying generic copy';
  end if;

  update public.products
  set description = 'Accessorize your everyday keys with this miniature yellow and red crochet hat, attached to a metal split ring and chain.'
  where id = 'c444fad2-985a-4bb9-aa5f-380fd209f130'
    and public_slug = 'onepiece-straw-hat-keychain'
    and description = 'Accessorize your everyday keys with this delightful miniature yellow and red crochet hat inspired by the Onepiece comic series. It is attached securely to a sturdy metal split ring and chain for daily use.';
  get diagnostics updated_count = row_count;
  if updated_count <> 1 then
    raise exception 'Straw hat keychain changed; review its current description before applying generic copy';
  end if;
end $$;

commit;
