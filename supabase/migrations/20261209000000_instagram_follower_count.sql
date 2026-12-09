alter table public.instagram_feed_cache
  add column follower_count bigint check (follower_count >= 0 and follower_count <= 9007199254740991);
