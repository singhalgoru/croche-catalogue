import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { merchantItems, renderChatGPTProductFeed } from './merchant-feed.mjs';
import { renderProductPage, toProduct } from './prerender.mjs';
import { verifyChatGPTFeed } from './verify-chatgpt-feed.mjs';

const origin = 'https://luviacreations.com';
const fixture = () => {
  const product = toProduct({
    id: 'rose', public_slug: 'rose-coaster', name: 'Rose coaster', category: 'Decor',
    description: 'Crochet rose coaster.', materials: 'Cotton yarn', price: 450,
    image_url: 'https://images.luviacreations.com/products/admin/rose.webp',
    product_variants: [
      { id: 'red', public_slug: 'red', name: 'Red', price: 360, regular_price: 450, in_stock: true, available_quantity: 1 },
      { id: 'blue', public_slug: 'blue', name: 'Blue', price: 500, in_stock: false, available_quantity: 0 },
    ],
  });
  const items = merchantItems([product]).map(item => ({
    ...item, image: `${origin}/merchant-images/main.webp`, metaImage: `${origin}/meta-catalog-images/main.jpg`,
    additionalImages: [`${origin}/merchant-images/side.webp`],
  }));
  const text = renderChatGPTProductFeed(items);
  const routes = new Map<string, () => Response>();
  const feedResponse = (value: string) => new Response(new Uint8Array(gzipSync(value)));
  routes.set(`${origin}/chatgpt-products.jsonl.gz`, () => feedResponse(text));
  for (const item of items) {
    routes.set(item.url, () => new Response(renderProductPage(item, '911234567890', null, false),
      { headers: { 'content-type': 'text/html; charset=utf-8' } }));
  }
  for (const image of [items[0].metaImage, ...items[0].additionalImages]) {
    routes.set(image, () => new Response(null, { headers: { 'content-type': 'image/webp' } }));
  }
  const fetcher = vi.fn<typeof fetch>(async input => {
    const url = new URL(String(input));
    const route = routes.get(`${url.origin}${url.pathname}`);
    if (!route) throw new Error(`Unexpected request: ${url}`);
    return route();
  });
  return { items, text, routes, fetcher, feedResponse,
    sha256: createHash('sha256').update(text).digest('hex') };
};

describe('ChatGPT live feed verification', () => {
  it('checks the exact build, sale and out-of-stock offers, attributes and all distinct images', async () => {
    const { fetcher, sha256 } = fixture();
    expect(await verifyChatGPTFeed(origin, sha256, fetcher)).toEqual({ records: 2, images: 2, sha256 });
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === 'HEAD')).toHaveLength(2);
    expect(fetcher.mock.calls.every(([url]) => new URL(String(url)).searchParams.get('deploy-check') === sha256))
      .toBe(true);
  });

  it('rejects a stale feed before checking pages', async () => {
    const { fetcher } = fixture();
    await expect(verifyChatGPTFeed(origin, '0'.repeat(64), fetcher)).rejects.toThrow('deployed build');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('retries a transient image error and verifies the recovered image', async () => {
    const { routes, items, fetcher, sha256 } = fixture();
    const url = items[0].additionalImages[0];
    let attempts = 0;
    routes.set(url, () => {
      attempts += 1;
      return attempts === 1
        ? new Response(null, { status: 503 })
        : new Response(null, { headers: { 'content-type': 'image/webp' } });
    });
    expect(await verifyChatGPTFeed(origin, sha256, fetcher)).toEqual({ records: 2, images: 2, sha256 });
    expect(attempts).toBe(2);
  });

  it.each([
    ['price', '"price":"360"', '"price":"361"'],
    ['stock', 'https://schema.org/InStock', 'https://schema.org/OutOfStock'],
    ['variant', '"name":"Rose coaster - Red"', '"name":"Rose coaster - Blue"'],
    ['category', '"category":"Decor"', '"category":"Toys"'],
    ['material', '"material":"Cotton yarn"', '"material":"Wool"'],
    ['missing structured data', 'application/ld+json', 'text/plain'],
  ])('rejects %s mismatches on a product page', async (_label, before, after) => {
    const { routes, items, fetcher, sha256 } = fixture();
    const html = renderProductPage(items[0], '911234567890', null, false);
    expect(html).toContain(before);
    routes.set(items[0].url, () => new Response(html.replace(before, after),
      { headers: { 'content-type': 'text/html' } }));
    await expect(verifyChatGPTFeed(origin, sha256, fetcher)).rejects.toThrow('offer mismatch');
  });

  it.each([
    ['page', 503, 'text/html', 'HTTP 503'],
    ['additional image', 404, 'image/webp', 'HTTP 404'],
    ['additional image', 200, 'text/html', 'image content type'],
  ])('rejects a broken %s (%s, %s)', async (resource, status, contentType, error) => {
    const { routes, items, fetcher, sha256 } = fixture();
    const url = resource === 'page' ? items[0].url : items[0].additionalImages[0];
    routes.set(url, () => new Response(null, { status, headers: { 'content-type': contentType } }));
    await expect(verifyChatGPTFeed(origin, sha256, fetcher)).rejects.toThrow(error);
    const attempts = fetcher.mock.calls.filter(([input]) => new URL(String(input)).pathname === new URL(url).pathname);
    expect(attempts).toHaveLength(status === 503 ? 3 : 1);
  });

  it.each([
    ['duplicate IDs', 'Duplicate item_id'],
    ['duplicate options', 'Duplicate variant option'],
    ['invalid sale', 'Invalid offer'],
    ['invalid market', 'Invalid market'],
  ])('preserves feed validation for %s', async (failure, message) => {
    const { routes, text, fetcher, feedResponse } = fixture();
    const rows = text.trim().split('\n').map(line => JSON.parse(line));
    if (failure === 'duplicate IDs') rows[1].item_id = rows[0].item_id;
    if (failure === 'duplicate options') rows[1].variant_dict = rows[0].variant_dict;
    if (failure === 'invalid sale') rows[0].sale_price = rows[0].price;
    if (failure === 'invalid market') rows[0].store_country = 'US';
    routes.set(`${origin}/chatgpt-products.jsonl.gz`, () => feedResponse(rows.map(row => JSON.stringify(row)).join('\n')));
    await expect(verifyChatGPTFeed(origin, undefined, fetcher)).rejects.toThrow(message);
  });
});
