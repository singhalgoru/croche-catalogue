import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const verifyChatGPTFeed = async (origin, expectedSha256, fetchImpl = fetch) => {
  const request = async (value, method = 'GET') => {
    const url = new URL(value);
    if (expectedSha256) url.searchParams.set('deploy-check', expectedSha256);
    for (let attempt = 0; ; attempt += 1) {
      const response = await fetchImpl(url.href, { method, signal: AbortSignal.timeout(30000) });
      if (response.ok) return response;
      if (![502, 503, 504].includes(response.status) || attempt === 2) {
        throw new Error(`ChatGPT verification HTTP ${response.status}: ${value}`);
      }
      console.warn(`ChatGPT verification HTTP ${response.status}; retrying: ${value}`);
      await response.body?.cancel();
      await delay(1000 * (attempt + 1));
    }
  };
  const response = await request(new URL('/chatgpt-products.jsonl.gz', origin));
  const bytes = Buffer.from(await response.arrayBuffer());
  const data = bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes;
  const sha256 = createHash('sha256').update(data).digest('hex');
  if (expectedSha256 && sha256 !== expectedSha256) {
    throw new Error('Live ChatGPT feed does not match the deployed build');
  }
  const text = data.toString('utf8').trim();
  if (!text) throw new Error('ChatGPT feed is empty');
  const rows = text.split('\n').map(line => JSON.parse(line));
  const ids = new Set();
  const groups = new Map();
  const https = value => typeof value === 'string' && new URL(value).protocol === 'https:';
  const money = value => typeof value === 'string' && /^\d+\.\d{2} INR$/.test(value) && Number.parseFloat(value) > 0;
  for (const row of rows) {
    for (const field of ['item_id', 'title', 'description', 'url', 'brand', 'seller_name', 'image_url']) {
      if (typeof row[field] !== 'string' || !row[field].trim()) throw new Error(`Missing ${field}`);
    }
    if (ids.has(row.item_id)) throw new Error(`Duplicate item_id: ${row.item_id}`);
    ids.add(row.item_id);
    if (!https(row.url) || !https(row.image_url)) throw new Error(`Invalid URL: ${row.item_id}`);
    if (!['in_stock', 'out_of_stock'].includes(row.availability) || !money(row.price)
      || (row.sale_price !== undefined && (!money(row.sale_price)
        || Number.parseFloat(row.sale_price) >= Number.parseFloat(row.price)))) {
      throw new Error(`Invalid offer: ${row.item_id}`);
    }
    if (row.store_country !== 'IN' || JSON.stringify(row.target_countries) !== '["IN"]') {
      throw new Error(`Invalid market: ${row.item_id}`);
    }
    if (row.group_id) {
      const option = row.variant_dict?.Option;
      if (typeof row.group_id !== 'string' || row.group_id === row.item_id
        || row.listing_has_variations !== true || typeof option !== 'string' || !option.trim()) {
        throw new Error(`Invalid variant: ${row.item_id}`);
      }
      const options = groups.get(row.group_id) ?? new Set();
      if (options.has(option)) throw new Error(`Duplicate variant option: ${row.group_id}`);
      options.add(option);
      groups.set(row.group_id, options);
    }
    if (row.additional_image_urls !== undefined && (!Array.isArray(row.additional_image_urls)
      || !row.additional_image_urls.every(https))) {
      throw new Error(`Invalid additional images: ${row.item_id}`);
    }
  }

  const images = new Map();
  const checkImage = url => {
    if (!images.has(url)) {
      images.set(url, request(url, 'HEAD').then(result => {
        if (!/^image\/(?:jpeg|png|webp)(?:;|$)/i.test(result.headers.get('content-type') ?? '')) {
          throw new Error(`Invalid product image content type: ${url}`);
        }
      }));
    }
    return images.get(url);
  };
  const checkRow = async row => {
    const page = await request(row.url);
    if (!/^text\/html(?:;|$)/i.test(page.headers.get('content-type') ?? '')) {
      throw new Error(`Invalid product page content type: ${row.url}`);
    }
    const html = await page.text();
    const graphs = [...html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)]
      .map(match => JSON.parse(match[1]));
    const products = graphs.flatMap(graph => graph['@graph'] ?? [graph]);
    const product = products.find(item => item['@type'] === 'Product' && item.url === row.url);
    const offer = product?.offers;
    const expectedAvailability = row.availability === 'in_stock' ? 'InStock' : 'OutOfStock';
    if (!product || product.name.trim().slice(0, 150) !== row.title
      || (row.product_category !== undefined && product.category?.trim() !== row.product_category)
      || (row.material !== undefined && product.material?.trim() !== row.material)
      || offer?.['@type'] !== 'Offer' || offer.url !== row.url || offer.priceCurrency !== 'INR'
      || !Number.isFinite(Number(offer.price))
      || Number(offer.price) !== Number.parseFloat(row.sale_price ?? row.price)
      || offer.availability !== `https://schema.org/${expectedAvailability}`) {
      throw new Error(`ChatGPT product page offer mismatch: ${row.item_id} (${row.url})`);
    }
    await Promise.all([row.image_url, ...(row.additional_image_urls ?? [])].map(checkImage));
  };
  for (let offset = 0; offset < rows.length; offset += 4) {
    await Promise.all(rows.slice(offset, offset + 4).map(checkRow));
  }
  return { records: rows.length, images: images.size, sha256 };
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  verifyChatGPTFeed(process.argv[2] ?? 'https://luviacreations.com', process.argv[3])
    .then(result => console.log(`ChatGPT verification passed: ${result.records} offers, ${result.images} images, SHA-256 ${result.sha256}`))
    .catch(error => { console.error(`[chatgpt] ${error.message}`); process.exitCode = 1; });
}
