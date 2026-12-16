// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fetchInstagramFeed: vi.fn(), loadMetaAccess: vi.fn(), readCache: vi.fn(), readProducts: vi.fn(), readOverrides: vi.fn(), saveCache: vi.fn(),
}));
vi.mock('./meta.ts', async original => ({
  ...await original<typeof import('./meta')>(),
  fetchInstagramFeed: mocks.fetchInstagramFeed,
}));
vi.mock('../_shared/loadMetaAccess.ts', () => ({ loadMetaAccess: mocks.loadMetaAccess }));
vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({
  createClient: () => ({
    from: (table: string) => table === 'instagram_feed_cache'
      ? {
        select: () => ({ eq: () => ({ maybeSingle: mocks.readCache }) }),
        upsert: mocks.saveCache,
      }
      : table === 'instagram_product_overrides' ? { select: mocks.readOverrides }
        : { select: () => ({ eq: mocks.readProducts }) },
  }),
}));

const now = Date.now();
const env: Record<string, string> = {
  SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service-fixture', META_PAGE_ID: '456',
};
let handle: (request: Request) => Promise<Response>;
const request = () => new Request('https://example.test/instagram-feed', { method: 'POST' });
const post = {
  id: '789', permalink: 'https://www.instagram.com/p/abc/', previewUrl: 'https://scontent.cdninstagram.com/preview.jpg',
  caption: 'Made by hand', mediaType: 'IMAGE', timestamp: new Date(now - 1000).toISOString(), viewsChecked: true,
};
const processedPost = { ...post, productId: null, productMatchStatus: 'unmatched' };

beforeAll(async () => {
  vi.stubGlobal('Deno', {
    env: { get: (name: string) => env[name] },
    serve: (handler: typeof handle) => { handle = handler; },
  });
  await import('./index');
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  vi.resetAllMocks();
  mocks.readCache.mockResolvedValue({ data: null, error: null });
  mocks.readProducts.mockResolvedValue({ data: [], error: null });
  mocks.readOverrides.mockResolvedValue({ data: [], error: null });
  mocks.saveCache.mockResolvedValue({ error: null });
  mocks.loadMetaAccess.mockResolvedValue({ config: { accessToken: 'token-fixture', accountId: '123', graphApiVersion: 'v27.0' } });
  mocks.fetchInstagramFeed.mockResolvedValue({ username: 'luvia', followerCount: 12345, posts: [post] });
  env.META_PAGE_ID = '456';
});

it('refreshes Meta data when the cache is empty and stores only public feed data', async () => {
  const response = await handle(request());
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body).toMatchObject({ username: 'luvia', followerCount: 12345, posts: [processedPost], stale: false });
  expect(JSON.stringify(body)).not.toContain('token-fixture');
  expect(mocks.fetchInstagramFeed).toHaveBeenCalledOnce();
  expect(mocks.saveCache).toHaveBeenCalledWith(expect.objectContaining({
    id: true, username: 'luvia', follower_count: 12345, posts: [processedPost],
  }));
});

it('serves a fresh cache without contacting Meta', async () => {
  mocks.readCache.mockResolvedValue({
    data: { username: 'luvia', follower_count: 12345, posts: [processedPost], fetched_at: new Date(now - 10 * 60 * 1000).toISOString() }, error: null,
  });
  const response = await handle(request());
  expect(await response.json()).toMatchObject({ followerCount: 12345, posts: [processedPost] });
  expect(mocks.fetchInstagramFeed).not.toHaveBeenCalled();
});

it('applies manual choices to cached posts without altering automatic matches', async () => {
  mocks.readCache.mockResolvedValue({
    data: { username: 'luvia', posts: [processedPost], fetched_at: new Date(now - 1000).toISOString() }, error: null,
  });
  mocks.readOverrides.mockResolvedValue({ data: [{ media_id: post.id, product_id: 'chosen' }], error: null });
  const response = await handle(request());
  expect((await response.json()).posts).toEqual([{ ...post, productId: 'chosen', productMatchStatus: 'matched', productMatchSource: 'manual' }]);
  expect(mocks.saveCache).not.toHaveBeenCalled();
  mocks.readOverrides.mockResolvedValue({ data: [], error: null });
  expect((await (await handle(request())).json()).posts).toEqual([processedPost]);
});

it('surfaces override read errors rather than serving incorrect product links', async () => {
  mocks.readOverrides.mockResolvedValue({ data: null, error: { message: 'Unavailable' } });
  const response = await handle(request());
  expect(response.status).toBe(503);
});

it.each([true, false])('applies a collection override without changing cached matches (visible: %s)', async visible => {
  mocks.readCache.mockResolvedValue({
    data: { username: 'luvia', posts: [{ ...post, productId: 'auto', productMatchStatus: 'matched' }],
      fetched_at: new Date(now - 1000).toISOString() }, error: null,
  });
  mocks.readOverrides.mockResolvedValue({ data: [{
    media_id: post.id, product_id: null, category_name: 'Toys', categories: { visible },
  }], error: null });
  const response = await handle(request());
  expect(response.status).toBe(200);
  expect((await response.json()).posts).toEqual([{ ...post, productId: null, productMatchStatus: 'unmatched', collectionName: visible ? 'Toys' : null }]);
  expect(mocks.saveCache).not.toHaveBeenCalled();
});

it('returns explicitly stale cached posts if Meta refresh fails', async () => {
  mocks.readCache.mockResolvedValue({
    data: { username: 'luvia', posts: [processedPost], fetched_at: new Date(now - 2 * 60 * 60 * 1000).toISOString() }, error: null,
  });
  mocks.fetchInstagramFeed.mockRejectedValue(new Error('Meta permission expired.'));
  const response = await handle(request());
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ stale: true, posts: [processedPost] });
});

it('retains a still-available product match when the hourly feed is refreshed', async () => {
  const previous = { ...post, productId: 'product-1', productMatchStatus: 'matched' };
  mocks.readCache.mockResolvedValue({
    data: { username: 'luvia', posts: [previous], fetched_at: new Date(now - 2 * 60 * 60 * 1000).toISOString() }, error: null,
  });
  mocks.readProducts.mockResolvedValue({ data: [{
    id: 'product-1', name: 'Scarf', published: true,
    product_variants: [{ name: 'Default', color: 'red', image_url: '', in_stock: true, available_quantity: 1, sort_order: 0 }],
  }], error: null });
  const response = await handle(request());
  expect((await response.json()).posts).toEqual([previous]);
  expect(mocks.fetchInstagramFeed).toHaveBeenCalledOnce();
  expect(mocks.saveCache).toHaveBeenCalledWith(expect.objectContaining({ posts: [previous] }));
});

it('refreshes legacy cache entries that have no engagement or match status', async () => {
  const legacyPost = {
    id: '789', permalink: 'https://www.instagram.com/p/abc/', previewUrl: 'https://scontent.cdninstagram.com/preview.jpg',
    caption: 'Made by hand', mediaType: 'IMAGE', timestamp: new Date(now - 1000).toISOString(),
  };
  mocks.readCache.mockResolvedValue({
    data: { username: 'luvia', posts: [legacyPost], fetched_at: new Date(now - 10 * 60 * 1000).toISOString() }, error: null,
  });
  const response = await handle(request());
  expect(response.status).toBe(200);
  expect(mocks.fetchInstagramFeed).toHaveBeenCalledOnce();
});

it('returns an unavailable error when there is no cache and Meta fails', async () => {
  mocks.fetchInstagramFeed.mockRejectedValue(new Error('Meta permission expired.'));
  const response = await handle(request());
  expect(response.status).toBe(502);
  expect(await response.json()).toEqual({ error: expect.stringContaining('temporarily unavailable') });
});
