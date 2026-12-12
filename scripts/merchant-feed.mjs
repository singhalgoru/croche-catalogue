import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AwsClient } from 'aws4fetch';
import sharp from 'sharp';
import { loadEnv } from 'vite';
import { escapeHtml, fetchBootstrapCategories, fetchProducts, fetchSiteWhatsAppNumber, renderProductPage, toProductReference, toProductSlug, toVariantSlug } from './prerender.mjs';
import { getCategoryHotspots } from '../src/utils/categoryImage.js';
import { googleProductCategory } from '../src/utils/googleProductCategory.js';
import { richTextToPlainText } from '../src/utils/richText.ts';
export { googleProductCategory };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = 'https://luviacreations.com';

// Reviewed catalogue photos contain added text, even in the pre-watermark backup.
const TEXT_OVERLAY_IMAGES = new Set([
  'static/whatsapp-image-2026-09-08-at-17-18-03/original.webp',
  'static/whatsapp-image-2026-09-15-at-16-33-02/original.webp',
  'static/whatsapp-image-2026-09-16-at-14-53-14/original.webp',
  'static/whatsapp-image-2026-09-01-at-12-10-10/original.webp',
  'static/collages-evil-eye-charm-collage/original.webp',
  'static/collages-pawprint-charm-collage/original.webp',
  '7e80016f-7623-4f3f-831d-23265eada79e/50ce6a4e-e32c-44d6-a783-d70bafcabcaf/original.webp',
  '7e80016f-7623-4f3f-831d-23265eada79e/fb95973d-c3fa-4451-89e1-5e15a337cb67/original.webp',
  '7e80016f-7623-4f3f-831d-23265eada79e/421817a3-1fce-43ef-9b07-271fee928926/original.webp',
]);

// Hold franchise-referenced products out of Pinterest until rights are reviewed.
const PINTEREST_RIGHTS_REVIEW = new Set([
  '72748f0b-c6ca-48e4-ba24-5b9a33181849',
  'c444fad2-985a-4bb9-aa5f-380fd209f130',
]);

export const cleanImageKey = (source) => {
  const url = new URL(source);
  const legacy = /^\/products\/([a-zA-Z0-9-]+)\/([a-zA-Z0-9-]+)\.webp$/.exec(url.pathname);
  const library = /^\/products\/(?:[a-z0-9][a-z0-9_-]{0,59}\/)+([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.webp$/i.exec(url.pathname);
  if (url.origin !== 'https://images.luviacreations.com' || (!legacy && !library)) {
    throw new Error(`Unsupported Merchant image URL: ${source}`);
  }
  const match = library ?? legacy;
  return `${match[1]}/${match[2].replace(/-wm\d*$/, '')}/original.webp`;
};

export const merchantItems = (products, categories = []) => {
  const lifestyleKeys = new Map();
  for (const category of categories.filter(settings => settings.visible !== false)) {
    const members = products.filter(product => category.isSeasonal
      ? category.productIds?.includes(product.id) : product.category === category.name);
    for (const spot of getCategoryHotspots(members, category)) {
      const target = spot.variant ? `${spot.productId}:${spot.variant.id}` : spot.variantId ? null : spot.productId;
      if (!target) continue;
      const keys = lifestyleKeys.get(target) ?? [];
      const key = cleanImageKey(category.coverImage);
      if (!TEXT_OVERLAY_IMAGES.has(key) && !keys.includes(key)) keys.push(key);
      lifestyleKeys.set(target, keys);
    }
  }
  const items = [];
  for (const product of products) {
    if (product.price === null) {
      console.warn(`[merchant] Excluding price-on-request product: ${product.name}`);
      continue;
    }
    const googleCategory = googleProductCategory(product);
    if (!googleCategory) {
      console.warn(`[merchant] No Google product category mapping for ${product.name} (${product.category}).`);
    }
    const variants = product.variants.length ? product.variants : [null];
    for (const variant of variants) {
      const price = variant?.price ?? product.price;
      if (!Number.isFinite(price) || price <= 0) throw new Error(`Invalid Merchant price: ${product.name}`);
      if (!product.description.trim()) throw new Error(`Missing Merchant description: ${product.name}`);
      const id = variant?.id ?? product.id;
      if (!id || (variant && !variant.name.trim())) throw new Error(`Missing Merchant variant identity: ${product.name}`);
      const candidates = [variant?.image || product.image, ...(variant?.images ?? [])];
      const cleanKeys = [...new Set(candidates.map(cleanImageKey))]
        .filter((key) => !TEXT_OVERLAY_IMAGES.has(key));
      const image = candidates.find((source) => cleanImageKey(source) === cleanKeys[0]);
      if (!image) {
        console.warn(`[merchant] Excluding ${product.name}: its available photos contain added text; upload a plain product photo.`);
        continue;
      }
      items.push({
        ...product,
        googleProductCategory: googleCategory,
        merchantId: id,
        groupId: product.variants.length > 1 ? product.id : null,
        variantName: product.variants.length > 1 ? variant.name : null,
        name: product.variants.length > 1 ? `${product.name.trim()} - ${variant.name}` : product.name.trim(),
        catalogueReference: toProductSlug(product),
        price,
        regularPrice: variant?.price !== null && variant?.price !== undefined
          ? variant.regularPrice : product.regularPrice,
        inStock: variant?.inStock ?? product.inStock,
        image,
        cleanKey: cleanImageKey(image),
        additionalCleanKeys: cleanKeys.slice(1, 11),
        lifestyleCleanKeys: [...new Set([
          ...(variant ? lifestyleKeys.get(`${product.id}:${variant.id}`) ?? [] : []),
          ...(!variant?.image || cleanImageKey(variant.image) === cleanImageKey(product.image)
            ? lifestyleKeys.get(product.id) ?? [] : []),
        ])].slice(0, 5),
        variants: [],
        url: `${ORIGIN}/shopping/${toProductSlug(product)}/${toVariantSlug(variant)}/`,
        legacyUrl: `${ORIGIN}/shopping/${toProductReference(product)}/${id}/`,
      });
    }
  }
  return items;
};

export const renderMerchantFeed = (items) => {
  const field = (name, value) => `<g:${name}>${escapeHtml(value)}</g:${name}>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel>
<title>Luvia Creations</title><link>${ORIGIN}/</link><description>Handmade crochet products, priced in INR.</description>
${items.map((item) => `<item>${[
    field('id', item.merchantId),
    field('title', item.name.slice(0, 150)),
    field('description', richTextToPlainText(item.description).slice(0, 5000)),
    field('link', item.url),
    field('image_link', item.image),
    ...(item.additionalImages ?? []).map((image) => field('additional_image_link', image)),
    ...(item.lifestyleImages ?? []).map((image) => field('lifestyle_image_link', image)),
    field('availability', item.inStock ? 'in_stock' : 'out_of_stock'),
    field('price', `${(item.regularPrice > item.price ? item.regularPrice : item.price).toFixed(2)} INR`),
    ...(item.regularPrice > item.price ? [field('sale_price', `${item.price.toFixed(2)} INR`)] : []),
    field('condition', 'new'),
    field('brand', 'Luvia Creations'),
    field('identifier_exists', 'no'),
    field('product_type', item.category),
    ...(item.googleProductCategory ? [field('google_product_category', item.googleProductCategory)] : []),
    ...(item.groupId ? [field('item_group_id', item.groupId), field('color', item.variantName)] : []),
  ].join('')}</item>`).join('\n')}
</channel></rss>
`;
};

export const renderMetaCatalogFeed = (items) => {
  const field = (name, value) => `<g:${name}>${escapeHtml(value)}</g:${name}>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel>
<title>Luvia Creations Meta Product Catalog</title><link>${ORIGIN}/</link><description>Published Luvia Creations products, priced in INR.</description>
${items.map((item) => `<item>${[
    field('id', item.merchantId),
    field('title', item.name.slice(0, 150)),
    field('description', richTextToPlainText(item.description).slice(0, 5000)),
    field('availability', item.inStock ? 'in_stock' : 'out_of_stock'),
    field('condition', 'new'),
    field('price', `${(item.regularPrice > item.price ? item.regularPrice : item.price).toFixed(2)} INR`),
    ...(item.regularPrice > item.price ? [field('sale_price', `${item.price.toFixed(2)} INR`)] : []),
    field('link', item.url),
    field('image_link', item.metaImage),
    field('brand', 'Luvia Creations'),
    field('identifier_exists', 'no'),
    field('product_type', item.category),
    ...(item.groupId ? [field('item_group_id', item.groupId)] : []),
  ].join('')}</item>`).join('\n')}
</channel></rss>
`;
};

export const renderChatGPTProductFeed = (items) => {
  if (!items.length) throw new Error('Refusing to publish an empty ChatGPT product feed');
  const ids = new Set();
  const groups = new Map();
  const rows = items.map((item) => {
    if (typeof item.merchantId !== 'string' || !item.merchantId.trim() || ids.has(item.merchantId)) {
      throw new Error('Invalid or duplicate ChatGPT product ID');
    }
    ids.add(item.merchantId);
    if (typeof item.name !== 'string' || !item.name.trim()
      || typeof item.description !== 'string' || !item.description.trim()
      || !Number.isFinite(item.price) || item.price <= 0
      || typeof item.inStock !== 'boolean') {
      throw new Error(`Invalid ChatGPT product data: ${item.merchantId}`);
    }
    const additionalImages = [...new Set(item.additionalImages ?? [])]
      .filter(image => image !== item.image && image !== item.metaImage);
    for (const value of [item.url, item.metaImage, ...additionalImages]) {
      if (typeof value !== 'string' || new URL(value).protocol !== 'https:') {
        throw new Error(`Invalid ChatGPT product URL: ${item.merchantId}`);
      }
    }
    let variant = {};
    if (item.groupId) {
      if (typeof item.groupId !== 'string' || item.groupId === item.merchantId
        || typeof item.variantName !== 'string' || !item.variantName.trim()) {
        throw new Error(`Invalid ChatGPT variant: ${item.merchantId}`);
      }
      const options = groups.get(item.groupId) ?? new Set();
      const option = item.variantName.trim();
      if (options.has(option)) throw new Error(`Duplicate ChatGPT variant option: ${item.groupId}`);
      options.add(option);
      groups.set(item.groupId, options);
      variant = { group_id: item.groupId, listing_has_variations: true, variant_dict: { Option: option } };
    }
    const regularPrice = item.regularPrice > item.price ? item.regularPrice : item.price;
    if (!Number.isFinite(regularPrice) || [item.price, regularPrice].some(price =>
      Math.abs(price * 100 - Math.round(price * 100)) > 1e-7 || price < 0.01)) {
      throw new Error(`Invalid ChatGPT price precision: ${item.merchantId}`);
    }
    return {
      item_id: item.merchantId,
      ...variant,
      title: item.name.trim().slice(0, 150),
      description: richTextToPlainText(item.description).slice(0, 5000),
      url: item.url,
      brand: 'Luvia Creations',
      seller_name: 'Luvia Creations',
      seller_url: `${ORIGIN}/`,
      return_policy: `${ORIGIN}/return-policy/`,
      ...(item.category?.trim() ? { product_category: item.category.trim() } : {}),
      ...(item.materials?.trim() ? { material: item.materials.trim() } : {}),
      image_url: item.metaImage,
      ...(additionalImages.length ? { additional_image_urls: additionalImages } : {}),
      availability: item.inStock ? 'in_stock' : 'out_of_stock',
      price: `${regularPrice.toFixed(2)} INR`,
      ...(regularPrice > item.price ? { sale_price: `${item.price.toFixed(2)} INR` } : {}),
      target_countries: ['IN'],
      store_country: 'IN',
    };
  });
  return `${rows.map(row => JSON.stringify(row)).join('\n')}\n`;
};

export const renderPinterestCatalogFeed = (items) => {
  const field = (name, value) => `<g:${name}>${escapeHtml(value)}</g:${name}>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel>
<title>Luvia Creations Pinterest Catalog</title><link>${ORIGIN}/</link><description>Published Luvia Creations products, priced in INR.</description>
${items.map((item) => `<item>${[
    field('id', item.merchantId),
    field('title', item.name.slice(0, 150)),
    field('description', richTextToPlainText(item.description).slice(0, 5000)),
    field('availability', item.inStock ? 'in stock' : 'out of stock'),
    field('condition', 'new'),
    field('price', `${(item.regularPrice > item.price ? item.regularPrice : item.price).toFixed(2)} INR`),
    ...(item.regularPrice > item.price ? [field('sale_price', `${item.price.toFixed(2)} INR`)] : []),
    field('link', item.url),
    field('image_link', item.pinterestImage),
    field('brand', 'Luvia Creations'),
    field('product_type', item.category),
    ...(item.googleProductCategory ? [field('google_product_category', item.googleProductCategory)] : []),
    ...(item.groupId ? [field('item_group_id', item.groupId)] : []),
  ].join('')}</item>`).join('\n')}
</channel></rss>
`;
};

export const renderPinterestPinFeed = (items) => `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel>
<title>Luvia Creations</title><link>${ORIGIN}/</link><description>Handmade crochet creations from Luvia Creations.</description>
${items.map((item) => `<item>
<guid isPermaLink="false">${escapeHtml(`luvia-${item.merchantId}`)}</guid>
<title>${escapeHtml(item.name.slice(0, 150))}</title>
<description>${escapeHtml(richTextToPlainText(item.description).slice(0, 5000))}</description>
<link>${escapeHtml(item.url)}</link>
<media:content url="${escapeHtml(item.pinterestImage)}" type="image/jpeg" medium="image" />
</item>`).join('\n')}
</channel></rss>
`;

export const writeMerchantCatalogue = async (items, dist, getImage, whatsappNumber) => {
  const images = new Map();
  const metaImages = new Map();
  const pinterestImages = new Map();
  const sourceImages = new Map();
  await mkdir(path.join(dist, 'merchant-images'), { recursive: true });
  await mkdir(path.join(dist, 'meta-catalog-images'), { recursive: true });
  await mkdir(path.join(dist, 'pinterest-catalog-images'), { recursive: true });
  const published = [];
  const getSourceImage = async (key) => {
    if (!sourceImages.has(key)) sourceImages.set(key, await getImage(key));
    return sourceImages.get(key);
  };
  const publishImage = async (key, name) => {
    let image = images.get(key);
    if (!image) {
      const input = await getSourceImage(key);
      const metadata = await sharp(input).metadata();
      if (metadata.format !== 'webp') throw new Error(`Merchant original is not processed WebP: ${key}`);
      if (Math.min(metadata.width, metadata.height) < 500) throw new Error(`Merchant image must be at least 500x500 pixels: ${name} (${key})`);
      const data = await sharp(input).rotate()
        .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
        .keepXmp().webp({ quality: 82 }).toBuffer();
      if (data.length > 16 * 1024 * 1024) throw new Error(`Merchant image exceeds 16 MB: ${name}`);
      const filename = `${createHash('sha256').update(data).digest('hex')}.webp`;
      await writeFile(path.join(dist, 'merchant-images', filename), data);
      image = `${ORIGIN}/merchant-images/${filename}`;
      images.set(key, image);
    }
    return image;
  };
  const publishMetaImage = async (key, name) => {
    let image = metaImages.get(key);
    if (!image) {
      const input = await getSourceImage(key);
      const metadata = await sharp(input).metadata();
      if (metadata.format !== 'webp') throw new Error(`Meta catalog original is not processed WebP: ${key}`);
      if (Math.min(metadata.width, metadata.height) < 500) throw new Error(`Meta catalog image must be at least 500x500 pixels: ${name} (${key})`);
      const data = await sharp(input).rotate()
        .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 85 })
        .toBuffer();
      if (data.length > 16 * 1024 * 1024) throw new Error(`Meta catalog image exceeds 16 MB: ${name}`);
      const filename = `${createHash('sha256').update(data).digest('hex')}.jpg`;
      await writeFile(path.join(dist, 'meta-catalog-images', filename), data);
      image = `${ORIGIN}/meta-catalog-images/${filename}`;
      metaImages.set(key, image);
    }
    return image;
  };
  const publishPinterestImage = async (key, dedicated) => {
    let image = pinterestImages.get(key);
    if (!image) {
      const input = await getSourceImage(key);
      if (dedicated) {
        const { width, height, autoOrient } = await sharp(input).metadata();
        const size = autoOrient ?? { width, height };
        if (size.width < 1000 || size.height < 1500 || Math.abs(size.width / size.height - 2 / 3) > 0.01) {
          throw new Error(`Pinterest portrait must be at least 1000x1500 and 2:3: ${key}`);
        }
      }
      const photo = await sharp(input).rotate()
        .resize(1000, 1500, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' })
        .jpeg({ quality: 90 }).toBuffer();
      const data = await sharp({ create: { width: 1000, height: 1500, channels: 3, background: '#ffffff' } })
        .composite([{ input: photo, gravity: 'centre' }]).jpeg({ quality: 90 }).toBuffer();
      const filename = `${createHash('sha256').update(data).digest('hex')}.jpg`;
      await writeFile(path.join(dist, 'pinterest-catalog-images', filename), data);
      image = `${ORIGIN}/pinterest-catalog-images/${filename}`;
      pinterestImages.set(key, image);
    }
    return image;
  };
  for (const item of items) {
    const image = await publishImage(item.cleanKey, item.name);
    const metaImage = await publishMetaImage(item.cleanKey, item.name);
    const pinterestImage = PINTEREST_RIGHTS_REVIEW.has(item.id) ? null
      : await publishPinterestImage(item.pinterestCleanKey ?? item.cleanKey, Boolean(item.pinterestCleanKey));
    sourceImages.delete(item.cleanKey);
    if (item.pinterestCleanKey) sourceImages.delete(item.pinterestCleanKey);
    const additionalImages = [];
    for (const key of item.additionalCleanKeys ?? []) {
      const additionalImage = await publishImage(key, item.name);
      if (additionalImage !== image && !additionalImages.includes(additionalImage)) {
        additionalImages.push(additionalImage);
      }
    }
    const lifestyleImages = [];
    for (const key of item.lifestyleCleanKeys ?? []) {
      const lifestyleImage = await publishImage(key, item.name);
      if (lifestyleImage !== image && !lifestyleImages.includes(lifestyleImage)) lifestyleImages.push(lifestyleImage);
    }
    const publishedItem = { ...item, image, metaImage, pinterestImage, additionalImages, lifestyleImages };
    const dir = path.join(dist, ...new URL(item.url).pathname.split('/').filter(Boolean));
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'index.html'), renderProductPage(publishedItem, whatsappNumber, null, false));
    if (item.legacyUrl !== item.url) {
      const legacyDir = path.join(dist, ...new URL(item.legacyUrl).pathname.split('/').filter(Boolean));
      await mkdir(legacyDir, { recursive: true });
      await writeFile(path.join(legacyDir, 'index.html'), renderProductPage(publishedItem, whatsappNumber, null, false));
    }
    published.push(publishedItem);
  }
  await writeFile(path.join(dist, 'merchant-feed.xml'), renderMerchantFeed(published));
  await writeFile(path.join(dist, 'meta-catalog-feed.xml'), renderMetaCatalogFeed(published));
  await writeFile(path.join(dist, 'chatgpt-products.jsonl.gz'), gzipSync(renderChatGPTProductFeed(published)));
  await writeFile(path.join(dist, 'pinterest-catalog-feed.xml'), renderPinterestCatalogFeed(
    published.filter(item => item.pinterestImage),
  ));
  await writeFile(path.join(dist, 'pinterest-pins-feed.xml'), renderPinterestPinFeed(
    published.filter(item => item.pinterestImage && item.inStock),
  ));
  console.log(`[merchant] Published ${published.length} items and ${images.size} clean images.`);
};

export const fetchPinterestImages = async (supabaseUrl, anonKey) => {
  const endpoint = new URL('/rest/v1/pinterest_variant_images', supabaseUrl);
  endpoint.searchParams.set('select', 'variant_id,image_url');
  endpoint.searchParams.set('order', 'variant_id.asc');
  const images = new Map();
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    endpoint.searchParams.set('limit', String(pageSize));
    endpoint.searchParams.set('offset', String(offset));
    const response = await fetch(endpoint, { headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` } });
    if (!response.ok) throw new Error(`Pinterest image lookup failed: HTTP ${response.status}`);
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error('Invalid Pinterest image lookup response');
    for (const row of rows) {
      if (typeof row.variant_id !== 'string' || typeof row.image_url !== 'string' || images.has(row.variant_id)) {
        throw new Error('Invalid Pinterest image record');
      }
      images.set(row.variant_id, cleanImageKey(row.image_url));
    }
    if (rows.length < pageSize) return images;
  }
};

const main = async () => {
  const env = { ...loadEnv('production', ROOT, 'VITE_'), ...process.env };
  const required = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'R2_ACCOUNT_ID',
    'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_ORIGINALS_BUCKET'];
  const missing = required.filter((name) => !env[name]);
  if (missing.length) throw new Error(`Missing Merchant configuration: ${missing.join(', ')}`);
  const [products, categories, whatsappNumber, pinterestImages] = await Promise.all([
    fetchProducts(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY),
    fetchBootstrapCategories(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY),
    fetchSiteWhatsAppNumber(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY,
      env.VITE_WHATSAPP_NUMBER?.trim() || '919205907350'),
    fetchPinterestImages(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY),
  ]);
  const items = merchantItems(products, categories).map(item => ({
    ...item, pinterestCleanKey: pinterestImages.get(item.merchantId),
  }));
  if (!items.length) throw new Error('Refusing to publish an empty Merchant feed');
  const r2 = new AwsClient({ accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY, service: 's3', region: 'auto' });
  await writeMerchantCatalogue(items, path.join(ROOT, 'dist'), async (key) => {
    const response = await r2.fetch(`https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${env.R2_ORIGINALS_BUCKET}/${key}`);
    if (!response.ok) throw new Error(`Clean Merchant image download failed (${response.status}): ${key}`);
    return Buffer.from(await response.arrayBuffer());
  }, whatsappNumber);
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(`[merchant] Failed: ${error.message}`); process.exitCode = 1; });
}
