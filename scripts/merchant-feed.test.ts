import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import sharp from 'sharp';
import { JSDOM } from 'jsdom';
import { describe, expect, it, vi } from 'vitest';
import { toProduct } from './prerender.mjs';
import { cleanImageKey, fetchPinterestImages, googleProductCategory, merchantItems, renderChatGPTProductFeed, renderMerchantFeed, renderMetaCatalogFeed, renderPinterestCatalogFeed, writeMerchantCatalogue } from './merchant-feed.mjs';

const product = toProduct({
  id: 'p1', public_slug: 'rose-coaster', name: 'Rose & Coaster', category: 'Decor', description: 'Handmade <rose> & leaves.',
  price: 450, image_url: 'https://images.luviacreations.com/products/admin/photo-wm3.webp',
  product_variants: [
    { id: 'v1', public_slug: 'red', name: 'Red', price: 450, in_stock: true, available_quantity: 1 },
    { id: 'v2', public_slug: 'blue', name: 'Blue', price: 500, in_stock: false, available_quantity: 0, image_url: 'https://images.luviacreations.com/products/admin/blue.webp' },
  ],
});

describe('Merchant Center feed', () => {
  it('creates ChatGPT discovery records with accurate variants, prices and India availability', () => {
    const items = merchantItems([{ ...product, variants: product.variants.map((variant, index) => ({
      ...variant, ...(index === 0 ? { price: 360, regularPrice: 450 } : {}),
    })) }]).map(item => ({ ...item, metaImage: 'https://luviacreations.com/meta-catalog-images/clean.jpg' }));
    const rows = renderChatGPTProductFeed(items).trimEnd().split('\n').map(line => JSON.parse(line));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      item_id: 'v1', group_id: 'p1', listing_has_variations: true, variant_dict: { Option: 'Red' },
      title: 'Rose & Coaster - Red', description: 'Handmade <rose> & leaves.',
      url: 'https://luviacreations.com/shopping/rose-coaster/red/', brand: 'Luvia Creations',
      seller_name: 'Luvia Creations', image_url: 'https://luviacreations.com/meta-catalog-images/clean.jpg',
      price: '450.00 INR', sale_price: '360.00 INR', availability: 'in_stock',
      target_countries: ['IN'], store_country: 'IN',
    });
    expect(rows[1]).toMatchObject({ item_id: 'v2', variant_dict: { Option: 'Blue' },
      price: '500.00 INR', availability: 'out_of_stock' });
    expect(rows[1]).not.toHaveProperty('sale_price');
    expect(rows[0]).not.toHaveProperty('star_rating');
    expect(rows[0]).not.toHaveProperty('is_eligible_checkout');
  });

  it('rejects invalid IDs, duplicate options and prices that cannot be represented accurately', () => {
    const items = merchantItems([product]).map(item => ({ ...item, metaImage: 'https://example.test/clean.jpg' }));
    expect(() => renderChatGPTProductFeed([])).toThrow('empty');
    expect(() => renderChatGPTProductFeed([items[0], items[0]])).toThrow('duplicate');
    expect(() => renderChatGPTProductFeed([items[0], { ...items[1], variantName: 'Red' }])).toThrow('variant option');
    expect(() => renderChatGPTProductFeed([{ ...items[0], price: 1.001 }])).toThrow('precision');
    expect(() => renderChatGPTProductFeed([{ ...items[0], metaImage: 'http://example.test/image.jpg' }])).toThrow('URL');
  });

  it('enriches ChatGPT rows with recorded attributes and only distinct product gallery images', () => {
    const items = merchantItems([{ ...product, materials: ' Cotton yarn ', category: ' Decor ' }])
      .map(item => ({ ...item, metaImage: 'https://example.test/main.jpg',
        additionalImages: [item.image, 'https://example.test/main.jpg', 'https://example.test/side.webp',
          'https://example.test/side.webp'],
        lifestyleImages: ['https://example.test/scene.webp'] }));
    const row = JSON.parse(renderChatGPTProductFeed(items).split('\n')[0]);
    expect(row).toMatchObject({
      product_category: 'Decor', material: 'Cotton yarn',
      seller_url: 'https://luviacreations.com/', return_policy: 'https://luviacreations.com/return-policy/',
      additional_image_urls: ['https://example.test/side.webp'],
    });
    expect(row).not.toHaveProperty('accepts_returns');
    expect(row).not.toHaveProperty('shipping_price');
    expect(() => renderChatGPTProductFeed([{ ...items[0], additionalImages: ['http://example.test/side.webp'] }]))
      .toThrow('URL');
    const minimal = JSON.parse(renderChatGPTProductFeed([{ ...items[0], category: '', materials: '',
      additionalImages: [] }]).split('\n')[0]);
    for (const key of ['product_category', 'material', 'additional_image_urls']) {
      expect(minimal).not.toHaveProperty(key);
    }
  });

  it.each([
    ['Wearables', 'Woollen Headband', '', '1662'],
    ['Hair Accessories', 'Scalloped Headband', '', '1662'],
    ['Hair Accessories', 'Ruffle Scrunchie', '', '1483'],
    ['Hair Accessories', 'Mini Bow Hair Clips', '', '502988'],
    ['Hair Accessories', 'Boho braids', '', '171'],
    ['Bags', 'Chunky Dumpling Clutch Bag', '', '3032'],
    ['Charms & Keychains', 'Watermelon Slice Keychain', '', '175'],
    ['Charms & Keychains', 'Panda Charm', 'A charm for bags and keys.', '6552'],
    ['Charms & Keychains', 'Hanging ornament', 'A decoration for a car or study table.', '2495'],
    ['Toys', 'Bunny Toy', '', '1253'],
    ['Anklets', 'Bell Anklet', '', '189'],
    ['Brooches', 'Sunflower Brooch', '', '197'],
    ['Decor', 'Rose Mat/Coaster', '', '2363'],
    ['Decor', 'Red Rose Curtain Tieback', '', '6255'],
    ['Decor', 'Heart Trinket Dish', '', '6457'],
    ['Decor', 'Lotus Flower Decor', '', '6265'],
    ['Decor', 'Crochet Flower Decor', 'A tray for trinkets.', '6456'],
    ['Decor', 'New home decoration', '', '536'],
    ['New category', 'Unclassified item', '', null],
    ['Charms & Keychains', 'Car mirror charm', 'A decoration for a car.', null],
    ['Bags', 'Unknown bag', '', null],
  ])('maps %s / %s to a suitable Google category', (category, name, description, expected) => {
    expect(googleProductCategory({ category, name, description })).toBe(expected);
  });

  it('exports Google taxonomy IDs in Google and Pinterest feeds without changing Meta', () => {
    const items = merchantItems([product]).map(item => ({ ...item, pinterestImage: item.image, metaImage: item.image }));
    const field = (xml: string) => {
      const doc = new JSDOM(xml, { contentType: 'text/xml' }).window.document;
      return [...doc.getElementsByTagNameNS('http://base.google.com/ns/1.0', 'google_product_category')]
        .map(node => node.textContent);
    };
    expect(field(renderMerchantFeed(items))).toEqual(['2363', '2363']);
    expect(field(renderPinterestCatalogFeed(items))).toEqual(['2363', '2363']);
    expect(field(renderMetaCatalogFeed(items))).toEqual([]);
  });

  it('warns and omits the taxonomy field instead of assigning unknown categories incorrectly', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const items = merchantItems([{ ...product, category: 'Unknown', variants: [] }])
        .map(item => ({ ...item, pinterestImage: item.image }));
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('No Google product category mapping'));
      expect(renderMerchantFeed(items)).not.toContain('google_product_category');
      expect(renderPinterestCatalogFeed(items)).not.toContain('google_product_category');
    } finally { warn.mockRestore(); }
  });
  it('uses the reviewed category for every variant instead of the automatic rule', () => {
    const items = merchantItems([{ ...product, googleProductCategory: '1259' }]);
    expect(items.map(item => item.googleProductCategory)).toEqual(['1259', '1259']);
    expect(renderMerchantFeed(items)).toContain('<g:google_product_category>1259</g:google_product_category>');
    expect(() => merchantItems([{ ...product, googleProductCategory: 'not-an-id' }])).toThrow('Invalid Google product category');
  });
  it('loads a saved category from the catalogue row before generating the feed', () => {
    const item = toProduct({ id: 'toy', name: 'Bunny Toy', category: 'Toys', description: 'Crochet toy.',
      price: 500, image_url: 'https://images.luviacreations.com/products/admin/photo.webp',
      google_product_category: '1259' });
    expect(merchantItems([item])[0].googleProductCategory).toBe('1259');
  });

  it('loads Pinterest image mappings and fails explicitly when the database lookup fails', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify([{ variant_id: 'v1', image_url: 'https://images.luviacreations.com/products/admin/portrait.webp' }])))
      .mockResolvedValueOnce(new Response('unavailable', { status: 503 })));
    try {
      expect((await fetchPinterestImages('https://example.test', 'anon')).get('v1')).toBe('admin/portrait/original.webp');
      await expect(fetchPinterestImages('https://example.test', 'anon')).rejects.toThrow('HTTP 503');
    } finally { vi.unstubAllGlobals(); }
  });
  it('includes category scenes only for tagged members and matching primary-image variants', () => {
    const category = { name: 'Decor', coverImage: 'https://images.luviacreations.com/products/admin/scene.webp',
      imageHotspots: [{ productId: product.id, x: 25, y: 50 }] };
    const items = merchantItems([product], [category, category]);
    expect(items[0].lifestyleCleanKeys).toEqual(['admin/scene/original.webp']);
    expect(items[1].lifestyleCleanKeys).toEqual([]);
    expect(items[0].cleanKey).toBe('admin/photo/original.webp');
    expect(merchantItems([product], [{ ...category, imageHotspots: [] }])[0].lifestyleCleanKeys).toEqual([]);
    expect(merchantItems([product], [{ ...category, visible: false }])[0].lifestyleCleanKeys).toEqual([]);
    expect(merchantItems([product], [{ ...category, name: 'Other' }])[0].lifestyleCleanKeys).toEqual([]);
    expect(merchantItems([product], [{ ...category, isSeasonal: true, productIds: [product.id] }])[0].lifestyleCleanKeys).toHaveLength(1);
    expect(merchantItems([product], [{ ...category, isSeasonal: true, productIds: [] }])[0].lifestyleCleanKeys).toEqual([]);
    const many = Array.from({ length: 7 }, (_, index) => ({ ...category,
      coverImage: `https://images.luviacreations.com/products/admin/scene-${index}.webp` }));
    expect(merchantItems([product], many)[0].lifestyleCleanKeys).toHaveLength(5);
  });

  it('associates a variant-specific scene only with that variant', () => {
    const category = { name: 'Decor', coverImage: 'https://images.luviacreations.com/products/admin/scene.webp',
      imageHotspots: [{ productId: product.id, variantId: 'v2', x: 25, y: 50 }] };
    const items = merchantItems([product], [category]);
    expect(items[0].lifestyleCleanKeys).toEqual([]);
    expect(items[1].lifestyleCleanKeys).toEqual(['admin/scene/original.webp']);
    expect(merchantItems([product], [{ ...category, imageHotspots: [{ ...category.imageHotspots[0], variantId: 'deleted' }] }])
      .every(item => item.lifestyleCleanKeys.length === 0)).toBe(true);
  });

  it('publishes clean scene originals as lifestyle images, not main or additional product photos', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'luvia-merchant-scenes-'));
    try {
      const main = await sharp({ create: { width: 600, height: 600, channels: 3, background: '#ffffff' } }).webp().toBuffer();
      const scene = await sharp({ create: { width: 600, height: 600, channels: 3, background: '#224455' } }).webp().toBuffer();
      const items = merchantItems([{ ...product, variants: [] }], [{
        name: 'Decor', coverImage: 'https://images.luviacreations.com/products/admin/scene.webp',
        imageHotspots: [{ productId: product.id, x: 25, y: 50 }],
      }]);
      const getImage = vi.fn(async (key: string) => key.includes('scene') ? scene : main);
      await writeMerchantCatalogue(items, dir, getImage, '911234567890');
      expect(getImage).toHaveBeenCalledWith('admin/scene/original.webp');
      const xml = await readFile(path.join(dir, 'merchant-feed.xml'), 'utf8');
      const doc = new JSDOM(xml, { contentType: 'text/xml' }).window.document;
      const field = (name: string) => doc.getElementsByTagNameNS('http://base.google.com/ns/1.0', name);
      expect(field('lifestyle_image_link')).toHaveLength(1);
      expect(field('lifestyle_image_link')[0].textContent).toContain('/merchant-images/');
      expect(field('lifestyle_image_link')[0].textContent).not.toBe(field('image_link')[0].textContent);
      expect(field('additional_image_link')).toHaveLength(0);
      expect(xml).not.toContain('/products/admin/scene');
    } finally { await rm(dir, { recursive: true, force: true }); }
  });

  it('exports regular and sale prices matching the current variant offer', () => {
    const items = merchantItems([{ ...product, discountPercent: 20,
      variants: [{ ...product.variants[0], price: 360, regularPrice: 450 }] }]);
    const feed = renderMerchantFeed(items);
    expect(feed).toContain('<g:price>450.00 INR</g:price>');
    expect(feed).toContain('<g:sale_price>360.00 INR</g:sale_price>');
    expect(items[0].regularPrice).toBe(450);
    expect(items[0].price).toBe(360);
  });
  it('maps migrated, static and new photos only to private clean WebP keys', () => {
    expect(cleanImageKey(product.image)).toBe('admin/photo/original.webp');
    expect(cleanImageKey('https://images.luviacreations.com/products/static/rose-wm3.webp')).toBe('static/rose/original.webp');
    expect(cleanImageKey('https://images.luviacreations.com/products/admin/new.webp')).toBe('admin/new/original.webp');
    const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    for (const folder of ['flowers', 'flowers/roses']) {
      expect(cleanImageKey(`https://images.luviacreations.com/products/${folder}/${owner}/${id}.webp`))
        .toBe(`${owner}/${id}/original.webp`);
    }
    expect(() => cleanImageKey('https://example.com/products/admin/new.webp')).toThrow('Unsupported');
    expect(() => cleanImageKey('https://images.luviacreations.com/products/admin/a/b.webp')).toThrow('Unsupported');
  });

  it('keeps variant price, availability, image and identity independent', () => {
    const items = merchantItems([product]);
    expect(items.map((item) => [item.merchantId, item.price, item.inStock])).toEqual([
      ['v1', 450, true], ['v2', 500, false],
    ]);
    expect(items[1].cleanKey).toBe('admin/blue/original.webp');
    expect(items[0].url).not.toBe(items[1].url);
    expect(items[0].variants).toEqual([]);
    expect(items[0].groupId).toBe('p1');
    expect(items[0].catalogueReference).toBe('rose-coaster');
    expect(items.map(item => item.url)).toEqual([
      'https://luviacreations.com/shopping/rose-coaster/red/',
      'https://luviacreations.com/shopping/rose-coaster/blue/',
    ]);
    expect(items.map(item => item.merchantId)).toEqual(['v1', 'v2']);
  });

  it('omits hidden prices explicitly and rejects invalid required data', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(merchantItems([{ ...product, price: null }])).toEqual([]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
    for (const price of [0, -1, NaN, Infinity]) {
      expect(() => merchantItems([{ ...product, price, variants: [] }])).toThrow('Invalid Merchant price');
    }
    expect(() => merchantItems([{ ...product, description: ' ' }])).toThrow('Missing Merchant description');
  });

  it('uses only the matching variant gallery, excludes duplicates and overlays, and caps additional images at ten', () => {
    const angles = Array.from({ length: 12 }, (_, index) => `https://images.luviacreations.com/products/admin/angle-${index}.webp`);
    const overlay = 'https://images.luviacreations.com/products/static/collages-evil-eye-charm-collage-wm3.webp';
    const items = merchantItems([{ ...product, variants: [
      { ...product.variants[0], image: product.image, images: [
        product.image, product.image.replace('-wm3', ''), overlay, ...angles, angles[0],
      ] },
      { ...product.variants[1], images: [angles[11]] },
    ] }]);
    expect(items[0].additionalCleanKeys).toEqual(angles.slice(0, 10).map(cleanImageKey));
    expect(items[1].additionalCleanKeys).toEqual([cleanImageKey(angles[11])]);
    expect(merchantItems([{ ...product, variants: [] }])[0].additionalCleanKeys).toEqual([]);
  });

  it('does not label a single Standard variant as a colour or duplicate the title', () => {
    const items = merchantItems([{ ...product, variants: [{ ...product.variants[0], name: 'Standard' }] }]);
    expect(items[0].name).toBe(product.name);
    expect(renderMerchantFeed(items)).not.toContain('g:color');
    expect(renderMerchantFeed(items)).not.toContain('g:item_group_id');
  });

  it('uses an alternate gallery photo instead of a known text-overlay image', () => {
    const image = 'https://images.luviacreations.com/products/static/collages-evil-eye-charm-collage-wm3.webp';
    const variant = { ...product.variants[0], image, images: [product.image] };
    const items = merchantItems([{ ...product, variants: [variant] }]);
    expect(items[0].cleanKey).toBe('admin/photo/original.webp');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(merchantItems([{ ...product, variants: [{ ...variant, images: [] }] }])).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('added text'));
    warn.mockRestore();
  });

  it('writes valid escaped Google RSS with exact prices and no invented GTIN', () => {
    const items = merchantItems([product]).map((item) => ({
      ...item, image: 'https://luviacreations.com/merchant-images/clean.webp',
    }));
    const xml = renderMerchantFeed(items);
    const doc = new JSDOM(xml, { contentType: 'text/xml' }).window.document;
    expect(doc.querySelectorAll('item')).toHaveLength(2);
    const field = (name: string) => doc.getElementsByTagNameNS('http://base.google.com/ns/1.0', name);
    expect(field('description')[0].textContent).toBe(product.description);
    expect(field('price')[1].textContent).toBe('500.00 INR');
    expect(field('availability')[1].textContent).toBe('out_of_stock');
    expect(field('identifier_exists')[0].textContent).toBe('no');
    expect(field('gtin')).toHaveLength(0);
    expect(field('image_link')[0].textContent).not.toContain('wm3');
    expect(field('id')[1].textContent).toBe('v2');
    expect(field('link')[1].textContent).toBe('https://luviacreations.com/shopping/rose-coaster/blue/');
    expect(xml).not.toContain('rose-coaster--p1');
  });

  it('writes a Meta catalog feed with public JPEGs, product variants, exact prices and availability', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'luvia-meta-catalog-test-'));
    try {
      const input = await sharp({ create: { width: 640, height: 600, channels: 3, background: '#ffffff' } }).webp().toBuffer();
      const items = merchantItems([{
        ...product, discountPercent: 20,
        variants: product.variants.map((variant, index) => ({
          ...variant, image: product.image, ...(index === 0 ? { price: 360, regularPrice: 450 } : {}),
        })),
      }]);
      const xmlOnlyItems = items.map((item) => ({
        ...item, metaImage: 'https://luviacreations.com/meta-catalog-images/clean.jpg',
      }));
      const xml = renderMetaCatalogFeed(xmlOnlyItems);
      const doc = new JSDOM(xml, { contentType: 'text/xml' }).window.document;
      const field = (name: string) => doc.getElementsByTagNameNS('http://base.google.com/ns/1.0', name);
      expect(doc.querySelectorAll('item')).toHaveLength(2);
      expect(Array.from(field('id'), item => item.textContent)).toEqual(['v1', 'v2']);
      expect(Array.from(field('availability'), item => item.textContent)).toEqual(['in_stock', 'out_of_stock']);
      expect(Array.from(field('price'), item => item.textContent)).toEqual(['450.00 INR', '500.00 INR']);
      expect(field('sale_price')[0].textContent).toBe('360.00 INR');
      expect(field('image_link')[0].textContent).toContain('/meta-catalog-images/clean.jpg');
      expect(Array.from(field('item_group_id'), item => item.textContent)).toEqual(['p1', 'p1']);
      expect(field('title')[0].textContent).toBe('Rose & Coaster - Red');
      expect(field('brand')[0].textContent).toBe('Luvia Creations');

      const getImage = vi.fn().mockResolvedValue(input);
      await writeMerchantCatalogue(items, dir, getImage, '911234567890');
      expect(getImage).toHaveBeenCalledTimes(1);
      const feed = await readFile(path.join(dir, 'meta-catalog-feed.xml'), 'utf8');
      const chatgpt = gunzipSync(await readFile(path.join(dir, 'chatgpt-products.jsonl.gz'))).toString('utf8')
        .trimEnd().split('\n').map(line => JSON.parse(line));
      expect(chatgpt).toHaveLength(2);
      expect(chatgpt[0].image_url).toMatch(/^https:\/\/luviacreations\.com\/meta-catalog-images\/[a-f0-9]{64}\.jpg$/);
      const feedDoc = new JSDOM(feed, { contentType: 'text/xml' }).window.document;
      const imageUrl = feedDoc.getElementsByTagNameNS('http://base.google.com/ns/1.0', 'image_link')[0].textContent!;
      expect(imageUrl).toMatch(/^https:\/\/luviacreations\.com\/meta-catalog-images\/[a-f0-9]{64}\.jpg$/);
      const image = await readFile(path.join(dir, 'meta-catalog-images', path.basename(imageUrl)));
      expect(await sharp(image).metadata()).toMatchObject({ format: 'jpeg', width: 640, height: 600 });
    } finally { await rm(dir, { recursive: true, force: true }); }
  });

  it('creates a separate Pinterest feed with portrait images, documented availability and rights holds', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'luvia-pinterest-catalog-test-'));
    try {
      const input = await sharp({ create: { width: 640, height: 600, channels: 3, background: '#778899' } }).webp().toBuffer();
      const held = ['72748f0b-c6ca-48e4-ba24-5b9a33181849', 'c444fad2-985a-4bb9-aa5f-380fd209f130']
        .map((id, index) => ({ ...product, id, variants: [], publicSlug: `held-${index}` }));
      const items = merchantItems([product, ...held]);
      await writeMerchantCatalogue(items, dir, vi.fn().mockResolvedValue(input), '911234567890');
      const xml = await readFile(path.join(dir, 'pinterest-catalog-feed.xml'), 'utf8');
      const doc = new JSDOM(xml, { contentType: 'text/xml' }).window.document;
      const field = (name: string) => doc.getElementsByTagNameNS('http://base.google.com/ns/1.0', name);
      expect(doc.querySelectorAll('item')).toHaveLength(2);
      expect(Array.from(field('availability'), item => item.textContent)).toEqual(['in stock', 'out of stock']);
      expect(Array.from(field('id'), item => item.textContent)).toEqual(['v1', 'v2']);
      const imageUrl = field('image_link')[0].textContent!;
      expect(imageUrl).toMatch(/^https:\/\/luviacreations\.com\/pinterest-catalog-images\/[a-f0-9]{64}\.jpg$/);
      const image = await readFile(path.join(dir, 'pinterest-catalog-images', path.basename(imageUrl)));
      expect(await sharp(image).metadata()).toMatchObject({ format: 'jpeg', width: 1000, height: 1500 });
      const { data, info } = await sharp(image).raw().toBuffer({ resolveWithObject: true });
      const pixel = (x: number, y: number) => Array.from(data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3));
      expect(pixel(100, 750).every(value => value > 245)).toBe(true);
      expect(pixel(500, 750)[0]).toBeLessThan(150);
      const pinsXml = await readFile(path.join(dir, 'pinterest-pins-feed.xml'), 'utf8');
      const pins = new JSDOM(pinsXml, { contentType: 'text/xml' }).window.document;
      const pin = pins.querySelector('channel > item')!;
      expect(pins.querySelectorAll('item')).toHaveLength(1);
      expect(pin.querySelector('guid')?.textContent).toBe('luvia-v1');
      expect(pin.querySelector('guid')?.getAttribute('isPermaLink')).toBe('false');
      expect(pin.querySelector('title')?.textContent).toBe('Rose & Coaster - Red');
      expect(pin.querySelector('description')?.textContent).toBe(product.description);
      expect(pin.querySelector('link')?.textContent).toBe(items[0].url);
      expect(pin.getElementsByTagNameNS('http://search.yahoo.com/mrss/', 'content')[0].getAttribute('url')).toBe(imageUrl);
      expect(pin.getElementsByTagNameNS('http://search.yahoo.com/mrss/', 'content')[0].getAttribute('type')).toBe('image/jpeg');
      held.forEach(item => expect(pinsXml).not.toContain(item.id));
      for (const feed of ['meta-catalog-feed.xml', 'merchant-feed.xml']) {
        const content = await readFile(path.join(dir, feed), 'utf8');
        held.forEach(item => expect(content).toContain(item.id));
      }
    } finally { await rm(dir, { recursive: true, force: true }); }
  });

  it('uses the saved portrait for both Pinterest feeds without changing the website or Meta image', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'luvia-pinterest-portrait-'));
    try {
      const square = await sharp({ create: { width: 600, height: 600, channels: 3, background: '#224466' } }).webp().toBuffer();
      const portrait = await sharp({ create: { width: 1000, height: 1500, channels: 3, background: '#aa3355' } }).webp().toBuffer();
      const items = merchantItems([{ ...product, variants: [product.variants[0]] }]);
      items[0].pinterestCleanKey = 'admin/portrait/original.webp';
      const getImage = vi.fn(async (key: string) => key === items[0].pinterestCleanKey ? portrait : square);
      await writeMerchantCatalogue(items, dir, getImage, '911234567890');
      const catalog = new JSDOM(await readFile(path.join(dir, 'pinterest-catalog-feed.xml'), 'utf8'), { contentType: 'text/xml' }).window.document;
      const pin = new JSDOM(await readFile(path.join(dir, 'pinterest-pins-feed.xml'), 'utf8'), { contentType: 'text/xml' }).window.document;
      const imageUrl = catalog.getElementsByTagNameNS('http://base.google.com/ns/1.0', 'image_link')[0].textContent!;
      expect(pin.getElementsByTagNameNS('http://search.yahoo.com/mrss/', 'content')[0].getAttribute('url')).toBe(imageUrl);
      const image = await readFile(path.join(dir, 'pinterest-catalog-images', path.basename(imageUrl)));
      const { data } = await sharp(image).raw().toBuffer({ resolveWithObject: true });
      expect(data[0]).toBeGreaterThan(150);
      expect(data[1]).toBeLessThan(80);
      expect(await readFile(path.join(dir, 'meta-catalog-feed.xml'), 'utf8')).not.toContain(imageUrl);
      expect(await readFile(path.join(dir, 'merchant-feed.xml'), 'utf8')).not.toContain(imageUrl);
      await expect(writeMerchantCatalogue([{ ...items[0], pinterestCleanKey: 'admin/bad/original.webp' }], dir,
        async () => square, '911234567890')).rejects.toThrow('Pinterest portrait must be at least');
    } finally { await rm(dir, { recursive: true, force: true }); }
  });

  it('publishes clean images once and matching static landing pages without redirects', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'luvia-merchant-test-'));
    try {
      const input = await sharp({ create: { width: 600, height: 500, channels: 3, background: '#ffffff' } }).webp().toBuffer();
      const seoDescription = 'Handmade crochet rose coaster with decorative leaves.';
      const items = merchantItems([{ ...product, seoDescription, variants: product.variants.map((variant) => ({ ...variant, image: product.image })) }]);
      const getImage = vi.fn().mockResolvedValue(input);
      await writeMerchantCatalogue(items, dir, getImage, '911234567890');
      expect(getImage).toHaveBeenCalledTimes(1);
      expect(await readdir(path.join(dir, 'merchant-images'))).toHaveLength(1);
      expect(await readdir(path.join(dir, 'meta-catalog-images'))).toHaveLength(1);
      expect(await readFile(path.join(dir, 'meta-catalog-feed.xml'), 'utf8')).toContain('<g:brand>Luvia Creations</g:brand>');
      const page = await readFile(path.join(dir, 'shopping', 'rose-coaster', 'blue', 'index.html'), 'utf8');
      const doc = new JSDOM(page).window.document;
      for (const selector of ['meta[name="description"]', 'meta[property="og:description"]', 'meta[name="twitter:description"]']) {
        expect(doc.querySelector(selector)?.getAttribute('content')).toBe(seoDescription);
      }
      expect(renderMerchantFeed(items)).toContain('Handmade &lt;rose&gt; &amp; leaves.');
      expect(page).not.toContain('location.replace');
      expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(items[1].url);
      const graph = JSON.parse(doc.querySelector('script[type="application/ld+json"]')!.textContent!)['@graph'][0];
      expect(graph.offers.price).toBe('500');
      expect(graph.offers.availability).toContain('OutOfStock');
      expect(graph.image).toContain('/merchant-images/');
      expect(doc.querySelector('.hero')?.getAttribute('src')).toBe(graph.image);
      expect(doc.querySelector('.cta')?.getAttribute('href')).toBe('/#product=rose-coaster');
      const oldPage = await readFile(path.join(dir, 'shopping', 'rose-coaster--p1', 'v2', 'index.html'), 'utf8');
      expect(new JSDOM(oldPage).window.document.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(seoDescription);
      expect(new JSDOM(oldPage).window.document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(items[1].url);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('fails when clean originals are unavailable instead of using the watermarked photo', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'luvia-merchant-test-'));
    try {
      await expect(writeMerchantCatalogue(merchantItems([product]), dir,
        async () => { throw new Error('404 clean original'); }, '911234567890')).rejects.toThrow('404 clean original');
      await expect(readFile(path.join(dir, 'merchant-feed.xml'))).rejects.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('publishes clean gallery photos in repeated XML fields and reuses originals across items', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'luvia-merchant-gallery-test-'));
    try {
      const main = await sharp({ create: { width: 600, height: 500, channels: 3, background: '#ffffff' } }).webp().toBuffer();
      const angle = await sharp({ create: { width: 600, height: 500, channels: 3, background: '#ff0000' } }).webp().toBuffer();
      const secondAngle = 'https://images.luviacreations.com/products/admin/angle.webp';
      const items = merchantItems([{ ...product, variants: [
        { ...product.variants[0], image: product.image, images: [secondAngle] },
        { ...product.variants[1], image: product.image, images: [secondAngle] },
      ] }]);
      const getImage = vi.fn(async (key: string) => key === cleanImageKey(product.image) ? main : angle);
      await writeMerchantCatalogue(items, dir, getImage, '911234567890');
      expect(getImage).toHaveBeenCalledTimes(2);
      expect(await readdir(path.join(dir, 'merchant-images'))).toHaveLength(2);
      const xml = await readFile(path.join(dir, 'merchant-feed.xml'), 'utf8');
      const doc = new JSDOM(xml, { contentType: 'text/xml' }).window.document;
      const entries = [...doc.querySelectorAll('item')];
      for (const entry of entries) {
        const extra = entry.getElementsByTagNameNS('http://base.google.com/ns/1.0', 'additional_image_link');
        expect(extra).toHaveLength(1);
        expect(extra[0].textContent).toMatch(/^https:\/\/luviacreations.com\/merchant-images\/[a-f0-9]{64}\.webp$/);
        expect(extra[0].textContent).not.toBe(entry.getElementsByTagNameNS('http://base.google.com/ns/1.0', 'image_link')[0].textContent);
      }
      expect(xml).not.toContain('wm3');
      const additionalUrl = entries[0].getElementsByTagNameNS('http://base.google.com/ns/1.0', 'additional_image_link')[0].textContent!;
      const chatgpt = gunzipSync(await readFile(path.join(dir, 'chatgpt-products.jsonl.gz'))).toString('utf8')
        .trimEnd().split('\n').map(line => JSON.parse(line));
      expect(chatgpt.map(row => row.additional_image_urls)).toEqual([[additionalUrl], [additionalUrl]]);
      const published = await readFile(path.join(dir, 'merchant-images', path.basename(additionalUrl)));
      expect((await sharp(published).metadata()).format).toBe('webp');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('does not repeat identical image content under different original keys', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'luvia-merchant-gallery-test-'));
    try {
      const input = await sharp({ create: { width: 600, height: 500, channels: 3, background: '#ffffff' } }).webp().toBuffer();
      const items = merchantItems([{ ...product, variants: [{ ...product.variants[0], images: [
        'https://images.luviacreations.com/products/admin/duplicate.webp',
      ] }] }]);
      await writeMerchantCatalogue(items, dir, async () => input, '911234567890');
      const xml = await readFile(path.join(dir, 'merchant-feed.xml'), 'utf8');
      expect(xml).not.toContain('additional_image_link');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('fails for missing or undersized gallery originals instead of publishing a partial feed', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'luvia-merchant-gallery-test-'));
    try {
      const input = await sharp({ create: { width: 600, height: 500, channels: 3, background: '#ffffff' } }).webp().toBuffer();
      const small = await sharp({ create: { width: 400, height: 400, channels: 3, background: '#ffffff' } }).webp().toBuffer();
      const items = merchantItems([{ ...product, variants: [{ ...product.variants[0], images: [
        'https://images.luviacreations.com/products/admin/angle.webp',
      ] }] }]);
      await expect(writeMerchantCatalogue(items, dir, async (key: string) => {
        if (key === cleanImageKey(product.image)) return input;
        throw new Error('Missing clean gallery original.');
      }, '911234567890')).rejects.toThrow('Missing clean gallery original');
      await expect(writeMerchantCatalogue(items, dir, async (key: string) =>
        key === cleanImageKey(product.image) ? input : small, '911234567890')).rejects.toThrow('at least 500x500');
      await expect(readFile(path.join(dir, 'merchant-feed.xml'))).rejects.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('rejects undersized or unprocessed photos rather than upscaling or publishing them', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'luvia-merchant-test-'));
    try {
      const small = await sharp({ create: { width: 500, height: 499, channels: 3, background: '#ffffff' } }).webp().toBuffer();
      const png = await sharp({ create: { width: 600, height: 600, channels: 3, background: '#ffffff' } }).png().toBuffer();
      await expect(writeMerchantCatalogue(merchantItems([product]), dir,
        async () => small, '911234567890')).rejects.toThrow('500x500');
      await expect(writeMerchantCatalogue(merchantItems([product]), dir,
        async () => png, '911234567890')).rejects.toThrow('not processed WebP');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
