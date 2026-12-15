import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { FREE_SHIPPING_THRESHOLD } from '../src/utils/cartMessage';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  escapeHtml,
  getProductMetaDescription as prerenderMetaDescription,
  attachProductApp,
  fetchBootstrapBestsellers,
  fetchProducts,
  getProductImageUrl as prerenderImageUrl,
  injectHomepageInstagramSnapshot,
  getHomepageSpotlightShareProduct,
  injectHomepageSpotlightShareImage,
  prioritizeAppStyles,
  updateShellCacheRevision,
  injectShell,
  injectCatalogueBootstrap,
  fetchBootstrapCategories,
  fetchSiteWhatsAppNumber,
  priceRange,
  renderProductPage,
  renderGoogleReviewLink,
  variantShareProduct,
  toVariantSlug,
  renderLlms,
  renderShell,
  renderSitemap,
  toProduct,
  toProductReference as prerenderReference,
  toProductSlug as prerenderSlug,
  truncate,
} from './prerender.mjs';
import { getProductImageUrl } from '../src/utils/productImageUrl';
import { toProductReference } from '../src/utils/productLink';
import { getProductMetaDescription } from '../src/utils/productMetaDescription';
import storeContent from '../src/content/storeContent.json';
import styleGuide from '../src/content/styleGuide.json';
import googleReviews from '../src/content/googleReviews.json';

const row = {
  id: 'AAAA1111-2222-3333-4444-555566667777',
  public_slug: 'ivory-rose-gajra',
  name: 'Ivory Rose Gajra',
  category: 'Hair Accessories',
  description: 'A row of hand-crocheted ivory roses that curves neatly around a bun.',
  price: 400,
  show_price: true,
  in_stock: true,
  image_url:
    'https://bblsjcjypdxntzlszliy.supabase.co/storage/v1/object/public/product-images/a/b.jpg',
  published_at: '2026-01-01T00:00:07+00:00',
  product_variants: [
    { id: 'v2', public_slug: 'blush', name: 'Blush', color: 'pink', price: 450, in_stock: true, available_quantity: 2, sort_order: 2 },
    { id: 'v1', public_slug: 'ivory', name: 'Ivory', color: 'white', price: null, in_stock: true, available_quantity: 1, sort_order: 1 },
  ],
};

const product = toProduct(row);

afterEach(() => vi.unstubAllGlobals());

describe('homepage spotlight share image', () => {
  const template = '<meta property="og:image" content="logo"><meta property="og:image:alt" content="logo"><meta name="twitter:image" content="logo">';
  it('uses the selected spotlight first available variant photo for both social previews', () => {
    const selected = { ...product, id: 'selected', name: 'Selected gift', cardName: 'Gift & bow',
      image: 'https://images.luviacreations.com/products/admin/main.webp',
      variants: [{ ...product.variants[0], inStock: false }, { ...product.variants[0],
        inStock: true, availableQuantity: 2, image: 'https://images.luviacreations.com/products/admin/variant.webp' }] };
    const newer = { ...product, id: 'newer', publishedAt: '2026-02-01' };
    const spotlight = getHomepageSpotlightShareProduct([selected, newer], { product_id: selected.id });
    expect(spotlight?.id).toBe(selected.id);
    expect(spotlight?.image).toBe(selected.variants[1].image);
    const jpeg = { url: 'https://luviacreations.com/og-test.jpg' };
    const doc = new DOMParser().parseFromString(injectHomepageSpotlightShareImage(template, spotlight, jpeg), 'text/html');
    expect(doc.querySelector('meta[property="og:image"]')?.getAttribute('content')).toBe(jpeg.url);
    expect(doc.querySelector('meta[name="twitter:image"]')?.getAttribute('content')).toBe(jpeg.url);
    expect(doc.querySelector('meta[property="og:image:alt"]')?.getAttribute('content')).toBe('Gift & bow');
    expect(injectHomepageSpotlightShareImage(template, spotlight, null)).toBe(template);
  });
  it('uses the automatic spotlight or keeps the logo when the selected spotlight is unavailable', () => {
    const latest = { ...product, id: 'latest', publishedAt: '2026-02-01' };
    expect(getHomepageSpotlightShareProduct([product, latest], { product_id: 'missing' })).toBeUndefined();
    expect(getHomepageSpotlightShareProduct([product, latest], null)?.id).toBe('latest');
    expect(injectHomepageSpotlightShareImage(template, getHomepageSpotlightShareProduct([], null), null)).toBe(template);
  });
});

it('includes the location in prerendered homepage and product footers', () => {
  for (const html of [renderShell([product]), renderProductPage(product)]) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.querySelector('footer')?.textContent).toContain('Sector 79, Gurugram, Haryana, India');
  }
});

describe('Google review link', () => {
  it('keeps the review link without displaying a store rating', () => {
    expect(renderGoogleReviewLink()).toContain('Review us on Google');
    expect(renderGoogleReviewLink()).toContain('https://g.page/r/CX1zdj6bLPIAEAE/review');
    expect(renderGoogleReviewLink()).toContain('/images/google-g-192.png');
    expect(renderShell([product])).not.toContain('Luvia store rating:');
    expect(renderProductPage(product)).not.toContain('Luvia store rating:');
  });
});

it('renders product questions using saved facts without inventing missing details', () => {
  const html = renderProductPage({ ...product, dimensions: '10 cm', careInstructions: 'Hand wash gently' });
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const questions = doc.querySelector('#product-questions-title')?.parentElement;
  expect(questions?.querySelectorAll('details')).toHaveLength(3);
  expect(questions?.textContent).toContain('10 cm');
  expect(questions?.textContent).toContain('Hand wash gently');
  expect(questions?.textContent).toContain('Ivory, Blush');
  const missing = renderProductPage({ ...product, dimensions: undefined, careInstructions: undefined });
  const missingDoc = new DOMParser().parseFromString(missing, 'text/html');
  expect(missingDoc.querySelector('#product-questions-title')?.parentElement?.querySelectorAll('details')).toHaveLength(1);
  const noFacts = renderProductPage({ ...product, dimensions: undefined, careInstructions: undefined, variants: [product.variants[0]] });
  expect(noFacts).not.toContain('id="product-questions-title"');
  expect(noFacts).not.toContain('Check the product page for the current option');
});

it('includes a category link and available curated pairing in static product pages', () => {
  const pin = { ...product, id: 'pin', publicSlug: 'red-rose-bun-pin', name: 'Rose Pin', inStock: true };
  const html = renderProductPage(product, undefined, null, false, true, [product, pin]);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  expect([...doc.querySelectorAll('a')].some(link => link.textContent === 'More from Hair Accessories'
    && link.getAttribute('href') === '/collections/hair-accessories/')).toBe(true);
  expect(doc.querySelector('a[href="/p/red-rose-bun-pin/"]')?.textContent).toBe('Rose Pin');
  expect(doc.body.textContent).toContain('Suggested items are sold separately.');
  expect(renderProductPage(product, undefined, null, false, false, [{ ...pin, inStock: false }]))
    .not.toContain('Pairs well with');
});

it('renders authored product questions and rich text safely on static pages', () => {
  const sample = toProduct({ ...row, description: '**Handmade _carefully_**\n\n- First <item>\n- Second',
    custom_faq: [{ question: 'What fits?', answer: 'A phone <easily>.' }] });
  const doc = new DOMParser().parseFromString(renderProductPage(sample), 'text/html');
  const questions = doc.querySelector('#product-questions-title')?.parentElement;
  expect(questions?.querySelectorAll('details')).toHaveLength(1);
  expect(questions?.textContent).toContain('What fits?');
  expect(questions?.textContent).toContain('A phone <easily>.');
  expect(doc.querySelector('main strong em')?.textContent).toBe('carefully');
  expect([...doc.querySelectorAll('main ul li')].some(item => item.textContent === 'First <item>')).toBe(true);
  expect(doc.querySelector('main item')).toBeNull();
  expect(doc.querySelector('main')?.textContent).not.toContain('What options are available');
});

it('uses the saved card name for product image descriptions without changing the product URL', () => {
  const sample = { ...product, name: 'Old name', cardName: 'Crochet Web Charm', variants: [
    { ...product.variants[0], name: 'Old variant', images: ['https://example.com/other.jpg'] },
  ] };
  const doc = new DOMParser().parseFromString(renderProductPage(sample), 'text/html');
  expect(doc.querySelector('img.hero')?.getAttribute('alt')).toBe('Crochet Web Charm');
  expect(doc.querySelector('meta[property="og:image:alt"]')?.getAttribute('content')).toBe('Crochet Web Charm');
  expect([...doc.querySelectorAll('.gallery img')].every(img => img.getAttribute('alt')?.startsWith('Crochet Web Charm'))).toBe(true);
  expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://luviacreations.com/p/ivory-rose-gajra/');
});

it('embeds only homepage Instagram posts safely in the homepage shell', () => {
  const snapshot = { username: 'luvia', posts: Array.from({ length: 8 }, (_, id) => ({ id, caption: '</script><img>' })) };
  const html = injectHomepageInstagramSnapshot('<html><head></head><body></body></html>', snapshot);
  expect(html).not.toContain('</script><img>');
  const document = new DOMParser().parseFromString(html, 'text/html');
  const embedded = JSON.parse(document.getElementById('instagram-snapshot')!.textContent!);
  expect(embedded.posts).toHaveLength(6);
  expect(embedded.posts[0].caption).toBe('</script><img>');
  expect(injectHomepageInstagramSnapshot('<head></head>', null)).toBe('<head></head>');
});

describe('fetchProducts', () => {
  it('renders a customisation draft and the latest available product in the shell', () => {
    const shell = renderShell([product], [], '+91 98765 43210');
    expect(shell).toContain('Make it your own');
    expect(shell).toContain('https://wa.me/919876543210?text=');
    expect(shell).toContain('Latest from Luvia<sup aria-hidden="true">™</sup>');
    expect(shell.indexOf('Latest from Luvia')).toBeLessThan(shell.indexOf('Make it your own'));
    expect(shell).toContain('/p/ivory-rose-gajra/');
    expect(renderShell([{ ...product, publishedAt: 'invalid' }])).not.toContain('Latest from Luvia');
  });
  it('renders the selected spotlight and safe custom text, or defaults when it becomes unavailable', () => {
    const newest = { ...product, id: 'newest', name: 'New flower', publishedAt: '2026-02-01' };
    const settings = { product_id: product.id, eyebrow: 'Seasonal pick', heading: 'Winter <favourite>',
      description: 'Warm & cosy', link_label: 'See the gift' };
    const shell = renderShell([product, newest], [], undefined, settings);
    expect(shell).toContain('Winter &lt;favourite&gt;');
    expect(shell).toContain('Warm &amp; cosy');
    expect(shell).toContain('See the gift');
    expect(shell).toContain('alt="Ivory Rose Gajra"');
    const fallback = renderShell([newest], [], undefined, settings);
    expect(fallback).toContain('Latest from Luvia');
    expect(fallback).not.toContain('Winter &lt;favourite&gt;');
  });
  it('links the founder teaser to About without a homepage LinkedIn link', () => {
    const shell = renderShell([product]);
    expect(shell).toContain('The driving force behind Luvia<sup aria-hidden="true">™</sup>');
    expect(shell).toContain('A growing community of artisans');
    expect(shell).toContain('href="#collaborate"');
    expect(shell).toContain('id="collaborate"');
    expect(shell).toContain('href="/about/"');
    expect(shell).not.toContain('linkedin.com/in/tanushreemithal');
  });
  it('preserves making-video metadata through static prerender mapping without creating eager video sources', () => {
    const video = { video_url: 'https://images.luviacreations.com/making-videos/id/video.mp4',
      poster_url: 'https://images.luviacreations.com/making-videos/id/poster.webp',
      duration_seconds: '20.5', width: 1280, height: 720 };
    const mapped = toProduct({ ...row, product_making_videos: video });
    expect(mapped.makingVideo).toEqual({ videoUrl: video.video_url, posterUrl: video.poster_url,
      durationSeconds: 20.5, width: 1280, height: 720 });
    expect(toProduct({ ...row, product_making_videos: [video] }).makingVideo).toEqual(mapped.makingVideo);
    expect(renderProductPage(mapped)).toContain('<video controls');
    expect(renderProductPage(mapped)).toContain('preload="none"');
    expect(renderProductPage(mapped)).toContain('"@type":"VideoObject"');
  });
  it('keeps offer prices and regular-price messaging in the initial page', () => {
    const discounted = toProduct({ ...row, price: 320, regular_price: 400, discount_percent: 20,
      product_variants: [{ ...row.product_variants[1], price: null }] });
    expect(discounted).toMatchObject({ price: 320, regularPrice: 400, discountPercent: 20 });
    expect(renderShell([discounted])).toContain('20% off');
    expect(renderShell([discounted])).toContain('<del>₹400</del>');
  });
  it('renders zero-quantity variants as out of stock even with an enabled stock flag', () => {
    const empty = toProduct({ ...row, product_variants: row.product_variants.map(variant => ({
      ...variant, available_quantity: 0,
    })) });
    expect(empty.inStock).toBe(false);
    expect(empty.variants.every(variant => !variant.inStock)).toBe(true);
    expect(renderShell([empty])).toContain('Out of stock.');
    expect(toProduct({ ...row, product_variants: [
      { ...row.product_variants[0], available_quantity: 0 }, row.product_variants[1],
    ] }).inStock).toBe(true);
  });

  it('fetches category priorities for immediate initial filters', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true, json: async () => [{ name: 'Toys', sort_order: 10 }],
    }));
    expect(await fetchBootstrapCategories('https://example.supabase.co', 'public-key'))
      .toEqual([{ name: 'Toys', priority: 10, isSeasonal: false, visible: true, productIds: [], overview: '', shortDescription: null, featuredTicker: false, coverImage: '', imageHotspots: [], subcollections: [] }]);
  });
  it('includes saved seasonal covers in the initial category snapshot', async () => {
    const coverImage = 'https://images.luviacreations.com/products/admin/season.webp';
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => [
      { name: 'Festive', sort_order: 1, is_seasonal: true, cover_image_url: coverImage, image_hotspots: [{ productId: 'p1', x: 25, y: 50 }] },
    ] });
    vi.stubGlobal('fetch', fetchMock);
    const categories = await fetchBootstrapCategories('https://example.supabase.co', 'public-key');
    expect(categories[0].coverImage).toBe(coverImage);
    expect(categories[0].imageHotspots).toEqual([{ productId: 'p1', x: 25, y: 50 }]);
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get('select')).toContain('cover_image_url');
  });

  it('fails a build if the category snapshot cannot be fetched', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503, statusText: 'Unavailable' }));
    await expect(fetchBootstrapCategories('https://example.supabase.co', 'public-key')).rejects.toThrow('503');
  });
  it('uses the saved WhatsApp number for generated pages and keeps the deployment default before the first save', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => [{ whatsapp_number: '919999888877' }] })
      .mockResolvedValueOnce({ ok: true, json: async () => [{ whatsapp_number: null }] });
    vi.stubGlobal('fetch', fetchMock);
    await expect(fetchSiteWhatsAppNumber('https://example.supabase.co', 'public-key'))
      .resolves.toBe('919999888877');
    await expect(fetchSiteWhatsAppNumber('https://example.supabase.co', 'public-key', '+91 98765 43210'))
      .resolves.toBe('919876543210');
    expect(new URL(fetchMock.mock.calls[0][0]).pathname).toBe('/rest/v1/site_integrations');
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get('select')).toBe('whatsapp_number');
  });
  it('fails the build rather than silently using an invalid saved WhatsApp number', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [{ whatsapp_number: 'not-a-number' }] }));
    await expect(fetchSiteWhatsAppNumber('https://example.supabase.co', 'public-key'))
      .rejects.toThrow('invalid site WhatsApp number');
  });
  it('snapshots up to six distinct bestseller ids from the public RPC', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () =>
      ['b', 'b', 'a', 'c', 'd', 'e', 'f', 'g'].map(product_id => ({ product_id })) });
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchBootstrapBestsellers('https://example.supabase.co', 'public-key')).toEqual(['b', 'a', 'c', 'd', 'e', 'f']);
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://example.supabase.co/rest/v1/rpc/get_catalogue_bestsellers');
    expect(fetchMock.mock.calls[0][1].method).toBe('POST');
  });
  it('builds without a bestseller snapshot when the RPC is unavailable', async () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503, statusText: 'Unavailable' }));
      expect(await fetchBootstrapBestsellers('https://example.supabase.co', 'public-key')).toEqual([]);
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [{ product_id: 1 }] }));
      expect(await fetchBootstrapBestsellers('https://example.supabase.co', 'public-key')).toEqual([]);
      expect(warning).toHaveBeenCalledTimes(2);
    } finally { warning.mockRestore(); }
  });
  it('fetches every published page, not just Supabase’s first 1,000 products', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => Array(1000).fill(row) })
      .mockResolvedValueOnce({ ok: true, json: async () => [{ ...row, id: 'new-product' }] });
    vi.stubGlobal('fetch', fetchMock);

    const products = await fetchProducts('https://example.supabase.co', 'public-key');

    expect(products).toHaveLength(1001);
    expect(products.at(-1)?.id).toBe('new-product');
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get('offset')).toBe('0');
    expect(new URL(fetchMock.mock.calls[1][0]).searchParams.get('offset')).toBe('1000');
    expect(new URL(fetchMock.mock.calls[1][0]).searchParams.get('published')).toBe('eq.true');
    const selected = new URL(fetchMock.mock.calls[0][0]).searchParams.get('select')?.split(',');
    expect(selected).toEqual(expect.arrayContaining(['public_slug', 'seo_description', 'materials', 'dimensions', 'included_items', 'care_instructions', 'updated_at']));
  });

  it('rejects a failed fetch rather than deploying a stale sitemap', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503, statusText: 'Unavailable' }));
    await expect(fetchProducts('https://example.supabase.co', 'public-key')).rejects.toThrow('503');
  });
});

describe('parity with the app helpers', () => {
  it('renders variant-specific crawler metadata instead of the standard image and price', () => {
    const variant = { ...product.variants[1], image: 'https://images.luviacreations.com/pink.webp', price: 450 };
    const shared = variantShareProduct(product, variant);
    const url = `https://luviacreations.com/p/ivory-rose-gajra/variant/blush/`;
    expect(shared.url).toBe(url);
    expect(shared.image).toBe(variant.image);
    expect(shared.price).toBe(450);
    expect(shared.variants).toEqual([variant]);
    const html = renderProductPage(shared, '919205907350', { url: `${url}og.jpg`, width: 800, height: 600 }, false);
    expect(html).toContain(`<meta property="og:image" content="${url}og.jpg"`);
    expect(html).toContain(`<meta name="twitter:image" content="${url}og.jpg"`);
    expect(html).toContain(`<meta property="og:url" content="${url}"`);
    expect(html).toContain(`<link rel="canonical" href="${url}"`);
    expect(html).toContain('Ivory Rose Gajra — Blush');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const description = doc.querySelector('meta[name="description"]')?.getAttribute('content');
    expect(description).toBe('Ivory Rose Gajra — Blush. A row of hand-crocheted ivory roses that curves neatly around a bun.');
    expect(doc.querySelector('meta[property="og:description"]')?.getAttribute('content')).toBe(description);
    expect(doc.querySelector('meta[name="twitter:description"]')?.getAttribute('content')).toBe(description);
    expect(renderProductPage(product)).not.toContain('Ivory Rose Gajra — Blush.');
    expect(html).toContain('₹450');
    expect(variantShareProduct({ ...product, price: null }, variant).price).toBeNull();
    expect(toVariantSlug({ id: 'AA-BB-CC', name: '✨' })).toBe('variant-aabbcc');
  });

  it('embeds public snapshots safely and carries them to product pages for instant home navigation', () => {
    const homepage = { title: 'Catalogue', description: 'Summary.', canonical: 'https://luviacreations.com/' };
    const rows = [{ ...row, description: '</script><script>alert(1)</script>' }];
    const template = injectCatalogueBootstrap(
      '<html><head><meta http-equiv="Content-Security-Policy" content="default-src \'self\'" /><script type="module" src="/app.js"></script><link rel="stylesheet" href="/app.css"></head></html>',
      rows, [{ name: 'Toys', priority: 10 }], homepage, ['b', 'a'],
    );
    expect(template).not.toContain('</script><script>alert(1)');
    const json = template.match(/id="catalogue-bootstrap" type="application\/json">([\s\S]*?)<\/script>/)![1];
    expect(JSON.parse(json).products).toEqual(rows);
    expect(JSON.parse(json).homepage).toEqual(homepage);
    expect(JSON.parse(json).bestsellers).toEqual(['b', 'a']);
    const page = attachProductApp(renderProductPage(product), template);
    expect(page).toContain(`id="catalogue-bootstrap" type="application/json">${json}</script>`);
  });
  it('loads and uses the admin SEO description across static metadata', () => {
    const sample = toProduct({ ...row, seo_description: ' Handmade ivory crochet roses for a bun. ' });
    expect(sample.seoDescription).toBe('Handmade ivory crochet roses for a bun.');
    expect(prerenderMetaDescription(sample)).toBe(getProductMetaDescription(sample));
    const html = renderProductPage(sample);
    for (const attribute of ['name="description"', 'property="og:description"', 'name="twitter:description"']) {
      expect(html).toContain(`${attribute} content="${sample.seoDescription}"`);
    }
    const descriptions = sample.variants.map(variant =>
      new DOMParser().parseFromString(renderProductPage(variantShareProduct(sample, variant)), 'text/html')
        .querySelector('meta[name="description"]')?.getAttribute('content'));
    expect(descriptions).toEqual([
      'Ivory Rose Gajra — Ivory. Handmade ivory crochet roses for a bun.',
      'Ivory Rose Gajra — Blush. Handmade ivory crochet roses for a bun.',
    ]);
    expect(sample.description).toBe(row.description);
  });
  it('renders the saved heading and title while keeping the canonical slug', () => {
    const sample = toProduct({ ...row, card_name: 'Card name', seo_heading: 'Page heading',
      seo_title: 'Search title | Luvia' });
    expect(sample.cardName).toBe('Card name');
    const html = renderProductPage(sample);
    expect(html).toContain('<h1>Page heading</h1>');
    expect(html).toContain('<title>Search title | Luvia</title>');
    expect(html).toContain(`<link rel="canonical" href="https://luviacreations.com/p/${sample.publicSlug}/"`);
  });
  it('renders delivery and ordering disclosures as concise bullet lists', () => {
    const html = renderProductPage(product);
    expect(html).toContain('<ul class="disclosure-list">');
    expect(html).toContain('India orders dispatch within 5 days');
    expect(html).toContain('Never share your card PIN, OTP or passwords');
    expect(html).toContain('.disclosure-list{list-style:disc');
  });
  it('links static breadcrumbs and their schema to the crawlable collection', () => {
    const html = renderProductPage(product);
    const categoryUrl = '/collections/hair-accessories/';
    expect(html).toContain(`href="${categoryUrl}"`);
    expect(html).toContain('aria-label="Breadcrumb"');
    expect(html).toContain(`<span aria-current="page">${product.name}</span>`);
    const schema = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]);
    const breadcrumb = schema['@graph'].find((entry: { '@type': string }) => entry['@type'] === 'BreadcrumbList');
    expect(breadcrumb.itemListElement[1].item).toBe(`https://luviacreations.com${categoryUrl}`);
  });

  it('uses the same complete descriptions for search and social previews', () => {
    for (const description of ['', row.description, 'Incomplete text', `${'A long description '.repeat(20)}.`]) {
      const sample = { ...product, description };
      const summary = getProductMetaDescription(sample);
      expect(prerenderMetaDescription(sample)).toBe(summary);
      const html = renderProductPage(sample);
      for (const attribute of ['name="description"', 'property="og:description"', 'name="twitter:description"']) {
        expect(html).toContain(`${attribute} content="${escapeHtml(summary)}"`);
      }
    }
  });

  // The prerenderer runs in Node and cannot import the TypeScript utilities,
  // so these guard against the two copies drifting apart.
  it('builds the same product reference as the catalogue', () => {
    for (const name of ['Ivory Rose Gajra', 'Cute Bunny', 'Rakhi & Charms', '  ']) {
      const sample = { id: row.id, name };
      expect(prerenderReference(sample)).toBe(toProductReference(sample));
    }
  });

  it('builds the same transformed image URL as the catalogue', () => {
    expect(prerenderImageUrl(row.image_url, 960)).toBe(getProductImageUrl(row.image_url, 960));
  });

  it('builds the same R2 sized image URL as the catalogue', () => {
    for (const width of [96, 480, 960, 1600]) {
      for (const path of ['admin/abc.webp', 'flowers/roses/abc.webp']) {
        const r2Image = `https://images.luviacreations.com/products/${path}`;
        expect(prerenderImageUrl(r2Image, width)).toBe(getProductImageUrl(r2Image, width));
      }
    }
  });

  it('rewrites legacy GitHub Pages images to absolute site URLs', () => {
    expect(
      prerenderImageUrl('https://singhalgoru.github.io/croche-catalogue/images/a.jpeg', 960),
    ).toBe('https://luviacreations.com/images/a.jpeg');
  });
});

describe('toProduct', () => {
  it('maps nullable optional details without changing old products', () => {
    expect(toProduct(row)).toMatchObject({
      materials: undefined, dimensions: undefined, includedItems: undefined, careInstructions: undefined,
    });
    expect(toProduct({
      ...row, materials: ' Cotton ', dimensions: null, included_items: '  ',
      care_instructions: ' Spot clean ',
    })).toMatchObject({
      materials: 'Cotton', dimensions: undefined, includedItems: undefined, careInstructions: 'Spot clean',
    });
  });
  it('sorts variants and respects a hidden price', () => {
    expect(product.variants.map((variant) => variant.name)).toEqual(['Ivory', 'Blush']);
    expect(toProduct({ ...row, show_price: false }).price).toBeNull();
  });

  it('derives product stock from its variants, like the app', () => {
    expect(toProduct({ ...row, in_stock: false }).inStock).toBe(true);
    expect(toProduct({
      ...row,
      product_variants: row.product_variants.map((variant) => ({ ...variant, in_stock: false })),
    }).inStock).toBe(false);
    expect(toProduct({ ...row, in_stock: false, product_variants: [] }).inStock).toBe(false);
  });

  it('trims product names before generating catalogue output', () => {
    expect(toProduct({ ...row, name: '  Ivory Rose Gajra  ' }).name).toBe('Ivory Rose Gajra');
  });
});

describe('priceRange', () => {
  it('spans variant overrides and falls back to the product price', () => {
    expect(priceRange(product)).toEqual({ low: 400, high: 450 });
    expect(priceRange({ ...product, variants: [] })).toEqual({ low: 400, high: 400 });
    expect(priceRange({ ...product, price: null })).toBeNull();
  });
});

describe('escapeHtml and truncate', () => {
  it('escapes markup', () => {
    expect(escapeHtml('<a href="x">&\'')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#39;');
  });

  it('keeps short text and trims long text on a word boundary', () => {
    expect(truncate('short text', 40)).toBe('short text');
    expect(truncate('the quick brown fox jumps over', 12)).toBe('the quick…');
  });
});

describe('renderShell', () => {
  const shell = renderShell([product]);

  it('preserves the full homepage introduction for crawlers', () => {
    expect(shell).toContain('<p>Discover thoughtfully crafted crochet accessories, gifts, toys and decor by Luvia<sup>™</sup>. Handmade in India and shipped nationwide and internationally.</p>');
    expect(shell).toContain('class="shell-logo-mark" aria-hidden="true">™');
  });

  it('includes ordering and delivery guidance after the products for non-JavaScript visitors', () => {
    expect(shell).toContain('How ordering and delivery work');
    expect(shell).toContain('Adding items to your cart or sending a message does not confirm an order.');
    expect(shell).toContain('pay securely online.');
    expect(shell).not.toContain('Razorpay');
    expect(shell).toContain('Your online order is confirmed after payment verification.');
    expect(shell).toContain('For orders delivered within India, dispatch is within 5 days');
    expect(shell).toContain('International orders are considered individually.');
    expect(shell).toContain('Indian checkout shipping offers do not apply');
    expect(shell).toContain('Delivery time after dispatch depends on the destination');
    expect(shell).toContain('href="mailto:orders@luviacreations.com"');
    expect(shell).toContain('href="/return-policy/"');
    expect(shell.match(/href="\/return-policy\/"/g)).toHaveLength(1);
    expect(shell).toMatch(/<footer>[\s\S]*?<a href="\/return-policy\/">/);
    expect(shell.indexOf('ordering-guide-title')).toBeGreaterThan(shell.indexOf('Ivory Rose Gajra'));
  });

  it('puts the product name, price and description in the markup', () => {
    expect(shell).toContain('Ivory Rose Gajra');
    expect(shell).toContain('₹400');
    expect(shell).toContain('hand-crocheted ivory roses');
  });

  it('renders campaign links without duplicate bulk gifting blocks', () => {
    const html = renderShell([product]);
    const page = new DOMParser().parseFromString(html, 'text/html');
    const section = page.querySelector('[aria-label="Explore gifting and customisation"]')!;
    expect(section.querySelectorAll('a')).toHaveLength(3);
    expect(section.querySelector('#bulk-orders')?.getAttribute('href')).toBe('/bulk-orders/');
    expect(section.querySelector('a[href="/crochet-gift-guide/"]')).toBeTruthy();
    expect(section.querySelector('a[href^="https://wa.me/"]')).toBeTruthy();
    expect(page.querySelectorAll('#bulk-orders')).toHaveLength(1);
    expect(page.querySelector('footer a[href="/bulk-orders/"]')).toBeTruthy();
  });
  it('includes the shopping and gifting introduction without JavaScript', () => {
    const page = new DOMParser().parseFromString(shell, 'text/html');
    expect(page.querySelector('h1')?.textContent).toBe('Premium Handmade Crochet Gifts, Accessories & Cute Creations');
    expect(shell).toContain('Discover thoughtfully crafted crochet accessories, gifts, toys and decor by Luvia<sup>™</sup>.');
    expect(page.querySelector('nav[aria-label="Shop and gift ideas"] a[href="/#products"]')?.textContent).toBe('Shop Handmade Collection');
    expect(page.querySelector('nav[aria-label="Shop and gift ideas"] a[href="/collections/"]')?.textContent).toBe('Browse collections');
    expect(page.querySelector('nav[aria-label="Shop and gift ideas"] a[href="/crochet-gift-guide/"]')?.textContent).toBe('Explore Gift Ideas');
    expect(page.querySelector('#products')).not.toBeNull();
  });

  it('links to the static product page', () => {
    expect(shell).toContain(`href="/p/${prerenderSlug(product)}/"`);
  });

  it('defers the first catalogue product image in the initial HTML', () => {
    const escapedImage = prerenderImageUrl(product.image, 480).replace(/&/g, '&amp;');
    expect(shell).toContain(`<img src="${escapedImage}" width="480" height="480" loading="lazy"`);
    expect(shell).not.toContain('fetchpriority="high"');
  });

  it('renders the initially featured product first, matching the hydrated catalogue', () => {
    const second = { ...product, id: 'featured', name: 'Featured item', featured: true };
    const html = renderShell([product, second]);
    const catalogue = html.slice(html.indexOf('<h3>Handmade Crochet Hair Accessories</h3>'));
    expect(catalogue.indexOf('Featured item')).toBeLessThan(catalogue.indexOf('Ivory Rose Gajra'));
    expect(html).toContain(`alt="Featured item"`);
  });

  it('places all guide links after shopping and before the founder story', () => {
    const page = new DOMParser().parseFromString(renderShell([{ ...product, publicSlug: 'og-mogra-gajra' }]), 'text/html');
    const collectionSection = page.querySelector('nav[aria-label="Explore collections"]')!.closest('section')!;
    const productSection = page.querySelector('h3')!.closest('section')!;
    const guideSection = page.getElementById('homepage-style-guide-title')!.closest('section')!;
    const founderSection = page.querySelector('[aria-labelledby="brand-story-teaser-title"]')!;
    expect([...guideSection.querySelectorAll('.homepage-style-guide-list li a')].map(link => link.getAttribute('href')))
      .toEqual(styleGuide.tiles.map(tile => tile.path));
    expect(guideSection.querySelector('.homepage-style-guide-list img')?.getAttribute('alt')).toBe('Crochet Mogra Gajra');
    expect(guideSection.querySelectorAll('.homepage-style-guide-list img')).toHaveLength(1);
    expect(guideSection.querySelectorAll('.homepage-style-guide-list img[src="undefined"]')).toHaveLength(0);
    expect(founderSection.compareDocumentPosition(collectionSection) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(productSection.compareDocumentPosition(guideSection) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(founderSection.compareDocumentPosition(guideSection) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(guideSection.querySelector('a[href="/style-guide/"]')?.textContent).toContain('See all guides');
  });

  it('groups products under a category heading', () => {
    expect(shell).toContain('<h3>Handmade Crochet Hair Accessories</h3>');
  });

  it('does not add image requests for every catalogue item', () => {
    expect(shell.match(/<img\b/g)).toHaveLength(5);
    expect(shell).toContain('src="/images/luvia-logo-320.webp"');
    expect(shell).toContain('src="/tanushree-mithal-small.webp"');
    expect(shell).toContain('/tanushree-mithal.webp 450w');
  });

  it('updates every homepage guide photo from its referenced product', () => {
    const tiles = styleGuide.tiles;
    for (const version of ['first', 'second']) {
      const catalogue = tiles.map(tile => ({
        ...product, publicSlug: tile.imageSlug,
        image: `https://images.luviacreations.com/products/admin/${tile.imageSlug}-${version}.webp`,
      }));
      const page = new DOMParser().parseFromString(renderShell(catalogue), 'text/html');
      const guides = page.querySelector('.homepage-style-guide-list')!;
      for (const tile of tiles) {
        expect(guides.querySelector(`a[href="${tile.path}"] img`)?.getAttribute('src'))
          .toBe(`https://images.luviacreations.com/products/admin/${tile.imageSlug}-${version}-w480.webp`);
      }
    }
  });
});

describe('injectShell', () => {
  const html = '<html><head></head><body><div id="root"><!--shell-->old<!--/shell--></div></body></html>';

  it('injects visible non-empty regular and seasonal collection links and store navigation without JavaScript', async () => {
    const { JSDOM } = await import('jsdom');
    const result = injectShell(html, [product], undefined, [
      { name: 'Hair Accessories', priority: 1 },
      { name: 'Festive & Gifts', priority: 99, isSeasonal: true, productIds: [product.id] },
      { name: 'Hidden', priority: 2, isSeasonal: true, visible: false, productIds: [product.id] },
      { name: 'Empty', priority: 3, isSeasonal: true, productIds: ['unpublished'] },
      { name: 'Toys', priority: 4 },
    ]);
    const doc = new JSDOM(result).window.document;
    const links = [...doc.querySelectorAll('nav[aria-label="Explore collections"] a')];
    expect(links.map(link => link.textContent)).toEqual(['Festive & Gifts', 'Hair Accessories']);
    expect(links.map(link => link.getAttribute('href'))).toEqual([
      '/collections/festive-gifts/', '/collections/hair-accessories/',
    ]);
    for (const selector of ['nav[aria-label="Main navigation"]', 'footer']) {
      for (const path of ['/collections/', '/about/', '/faq/']) {
        expect(doc.querySelector(`${selector} a[href="${path}"]`)).not.toBeNull();
      }
    }
    expect(renderShell([product])).toContain('href="/collections/hair-accessories/"');
    expect(renderShell([product], [{ name: 'Hair Accessories', priority: 1, visible: false }]))
      .not.toContain('href="/collections/hair-accessories/"');
  });

  describe('service worker shell revision', () => {
    it('uses the final prerendered homepage content so existing visitors get updates', () => {
      const worker = 'precacheAndRoute([{url:"index.html",revision:"original"},{url:"other.html",revision:"other"}])';
      const html = '<html>updated catalogue</html>';
      const expected = createHash('sha256').update(html).digest('hex');
      expect(updateShellCacheRevision(worker, html)).toContain(`url:"index.html",revision:"${expected}"`);
      expect(updateShellCacheRevision(worker, html)).toContain('url:"other.html",revision:"other"');
      expect(updateShellCacheRevision(worker, `${html}!`)).not.toContain(`url:"index.html",revision:"${expected}"`);
      expect(() => updateShellCacheRevision('no precache entry', html)).toThrow('expected one precached index.html entry');
    });
  });

  it('replaces the placeholder and adds the catalogue schema', () => {
    const result = injectShell(html, [product]);
    expect(result).not.toContain('>old<');
    expect(result).toContain('Ivory Rose Gajra');
    expect(result).toContain('"@type":"ItemList"');
    expect(result).toContain('"numberOfItems":1');
  });

  it('fails loudly when the markers are missing', () => {
    expect(() => injectShell('<html></html>', [product])).toThrow(/shell/);
  });

  it('uses one complete homepage description across search, social and schema', () => {
    const source = readFileSync(path.resolve('index.html'), 'utf8');
    const result = injectShell(source, [product, { ...product, category: 'Brooches' }]);
    for (const key of ['name="description"', 'property="og:description"', 'name="twitter:description"']) {
      const description = result.match(new RegExp(`${key}\\s+content="([^"]+)"`))?.[1];
      expect(description).toContain('Shop premium handmade crochet gifts and accessories in India.');
      expect(description).toContain('Customisation by enquiry.');
      expect(description!.length).toBeLessThanOrEqual(160);
      expect(description).not.toContain('…');
    }
    const scripts = [...result.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    const store = JSON.parse(scripts[0][1])['@graph'][0];
    expect(store.description).toContain('Shop premium handmade crochet gifts and accessories in India.');
  });

  it('advertises machine-readable discovery files from the homepage head', () => {
    const result = injectShell(readFileSync(path.resolve('index.html'), 'utf8'), [product]);
    const head = result.slice(0, result.indexOf('</head>'));
    expect(head).toContain('<link rel="sitemap" type="application/xml" title="Sitemap" href="/sitemap.xml" />');
    expect(head).toContain('<link rel="alternate" type="text/plain" title="Site summary for AI agents" href="/llms.txt" />');
    expect(head).toContain('<link rel="alternate" type="application/rss+xml" title="Product feed" href="/merchant-feed.xml" />');
  });

  it('publishes the known location and customer contact points in homepage schema', () => {
    const result = injectShell(readFileSync(path.resolve('index.html'), 'utf8'), [product], '911234567890');
    const schema = JSON.parse(result.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]);
    const store = schema['@graph'].find((item: { '@type': string }) => item['@type'] === 'OnlineStore');
    expect(store.address).toMatchObject({ addressLocality: 'Gurugram', addressRegion: 'Haryana', addressCountry: 'IN' });
    expect(store.contactPoint).toEqual(expect.arrayContaining([
      expect.objectContaining({ email: 'hello@luviacreations.com', telephone: '+91 12345 67890' }),
      expect.objectContaining({ email: 'orders@luviacreations.com' }),
    ]));
    expect(store.hasMerchantReturnPolicy).toMatchObject({
      '@type': 'MerchantReturnPolicy', '@id': 'https://luviacreations.com/#return-policy',
      applicableCountry: 'IN',
      merchantReturnLink: 'https://luviacreations.com/return-policy/',
    });
    expect(store.hasShippingService).toMatchObject({
      '@id': 'https://luviacreations.com/#india-shipping',
      handlingTime: { duration: { minValue: 0, maxValue: 5, unitCode: 'DAY' } },
      shippingConditions: {
        shippingDestination: { addressCountry: 'IN' },
        orderValue: { minValue: FREE_SHIPPING_THRESHOLD, currency: 'INR' },
        shippingRate: { value: 0, currency: 'INR' },
      },
    });
  });

  it('bootstraps the premium homepage title for hydrated metadata', async () => {
    const source = readFileSync(path.resolve('index.html'), 'utf8');
    const result = injectCatalogueBootstrap(source, [], [], {
      title: 'Premium Handmade Crochet in India | Luvia Creations',
      description: 'Premium handmade crochet.',
      canonical: 'https://luviacreations.com/',
    });
    expect(result).toContain('"title":"Premium Handmade Crochet in India | Luvia Creations"');
  });
});

describe('renderLlms', () => {
  const template = readFileSync(path.resolve('public', 'llms.txt'), 'utf8');

  it('preserves the official Pinterest and Google review links in generated discovery text', () => {
    const text = renderLlms(template, [product]);
    expect(text).toContain('[Luvia on Pinterest](https://in.pinterest.com/luviacreations/)');
    expect(text).toContain(`[Review Luvia on Google](${googleReviews.writeReviewUrl})`);
  });

  it('uses the current India shipping and dispatch terms in both fallback and generated guidance', () => {
    expect(template).toContain(storeContent.shipping);
    expect(template).toContain(storeContent.dispatch);
    const outdated = template.replace(/<!--india-ordering-->[\s\S]*?<!--\/india-ordering-->/, '<!--india-ordering-->old terms<!--/india-ordering-->');
    const text = renderLlms(outdated, [product]);
    expect(text).toContain(storeContent.shipping);
    expect(text).toContain(storeContent.dispatch);
    expect(text).not.toContain('old terms');
    expect(text).toContain('https://luviacreations.com/faq/#product-imagery');
    expect(text).toContain('https://luviacreations.com/merchant-feed.xml');
    expect(() => renderLlms(template.replace(/<!--india-ordering-->[\s\S]*?<!--\/india-ordering-->/, ''), []))
      .toThrow('india-ordering');
  });

  it('updates making-video discovery as videos are published or removed', () => {
    const withVideo = { ...product, makingVideo: { title: 'Making this product' } };
    expect(renderLlms(template, [withVideo])).toContain(`https://luviacreations.com/watch/${prerenderSlug(product)}/`);
    expect(renderLlms(template, [product])).not.toContain('https://luviacreations.com/watch/');
    expect(() => renderLlms(template.replace(/<!--public-pages-->[\s\S]*?<!--\/public-pages-->/, ''), []))
      .toThrow('public-pages');
  });

  it('lists real product links under their categories with price ranges and stock', () => {
    const text = renderLlms(template, [product]);
    expect(text).toContain('## Hair Accessories');
    expect(text).toContain('Price range: ₹400 – ₹450. Prices and options may change.');
    expect(text).toContain('Q: When is shipping free in India?');
    expect(text).toContain('Q: What materials are used and how should products be cared for?');
    expect(text).toContain(`[Ivory Rose Gajra](https://luviacreations.com/p/${prerenderSlug(product)}/): ₹400 – ₹450. In stock.`);
    expect(text).toContain('[+91 92059 07350](https://wa.me/919205907350)');
    expect(text).toContain('WhatsApp enquiries via the catalogue');
    expect(text).not.toMatch(/\{\{WHATSAPP_|tel:/);
    expect(text).toContain('mailto:orders@luviacreations.com');
    expect(text).toContain('mailto:hello@luviacreations.com');
    expect(text).toContain('Collection: [Hair Accessories](https://luviacreations.com/collections/hair-accessories/)');
    expect(text).toContain('Collection image: https://');
    expect(text).toContain('[The Story Behind Luvia](https://luviacreations.com/about/)');
    expect(text).not.toMatch(/luviacreations\.com\/(?:products|contact)\b/);
    expect(text).not.toMatch(/made to order|<!--catalogue-->|AI image generation/i);
  });
  it('calculates public category ranges from variant prices without exposing hidden prices', () => {
    const hidden = { ...product, id: 'hidden', showPrice: false, price: 9999 };
    const text = renderLlms(template, [product, hidden]);
    expect(text).toContain('Price range: ₹400 – ₹450.');
    expect(text).not.toContain('₹9,999');
    const hiddenOnly = renderLlms(template, [hidden]);
    expect(hiddenOnly).not.toContain('Price range:');
  });

  it('lists visible seasonal collections first by membership without dropping regular categories', () => {
    const seasonal = { name: 'Diwali Specials', priority: 1, isSeasonal: true, visible: true, productIds: [product.id] };
    const text = renderLlms(template, [product], undefined, [seasonal]);
    expect(text.indexOf('## Diwali Specials')).toBeLessThan(text.indexOf('## Hair Accessories'));
    expect(text).toContain('Seasonal collection: [Diwali Specials](https://luviacreations.com/collections/diwali-specials/)');
    expect(text.match(/\[Ivory Rose Gajra\]/g)).toHaveLength(2);
    expect(renderLlms(template, [product], undefined, [{ ...seasonal, visible: false }])).not.toContain('Diwali Specials');
    expect(renderLlms(template, [product], undefined, [{ ...seasonal, productIds: [] }])).not.toContain('Diwali Specials');
  });
  it('keeps products discoverable without linking to a hidden regular collection', () => {
    const category = { name: product.category, priority: 1, visible: false };
    const text = renderLlms(template, [product], undefined, [category]);
    expect(text).toContain(`[Ivory Rose Gajra](https://luviacreations.com/p/${prerenderSlug(product)}/)`);
    expect(text).not.toContain('/collections/hair-accessories/');
    const page = renderProductPage(product, undefined, null, false, false);
    expect(page).not.toContain('/collections/hair-accessories/');
    expect(page).toContain('Ivory Rose Gajra');
  });

  it('uses the configured number in crawler contact details', () => {
    const text = renderLlms(template, [product], '+44 20 1234 5678');
    expect(text).toContain('[+442012345678](https://wa.me/442012345678)');
    const shell = injectShell(readFileSync(path.resolve('index.html'), 'utf8'), [product], '911234567890');
    expect(shell).toContain('"telephone": "+91 12345 67890"');
    expect(shell).not.toContain('{{WHATSAPP_PHONE}}');
  });

  it('uses saved regular and seasonal category covers and removes them when categories disappear', () => {
    const cover = 'https://images.luviacreations.com/products/admin/scene.webp';
    const categories = [
      { name: product.category, coverImage: cover },
      { name: 'Festive', priority: 1, isSeasonal: true, productIds: [product.id], coverImage: cover },
    ];
    const text = renderLlms(template, [product], undefined, categories);
    expect(text.match(/Collection image: .*scene/g)).toHaveLength(2);
    expect(text).toContain('Collection: [Festive](https://luviacreations.com/collections/festive/)');
    expect(renderLlms(template, [], undefined, categories)).not.toContain('scene');
    expect(renderLlms(template, [product], undefined, categories.map(category => ({ ...category, coverImage: '' }))))
      .not.toContain('scene');
  });

  it('does not expose hidden prices or retain removed products and categories', () => {
    const text = renderLlms(template, [{ ...product, price: null, inStock: false }]);
    expect(text).toContain('Price on request. Out of stock.');
    expect(text.split('\n').find(line => line.startsWith('- [Ivory Rose Gajra]'))).not.toContain('₹');
    expect(renderLlms(template, [])).not.toContain('Ivory Rose Gajra');
    expect(renderLlms(template, [])).not.toContain('## Hair Accessories');
  });

  it('escapes Markdown in names and rejects a template without catalogue markers', () => {
    expect(renderLlms(template, [{ ...product, name: 'Rose [Ivory]\nClip' }]))
      .toContain('Rose \\[Ivory\\] Clip');
    expect(() => renderLlms('missing markers', [])).toThrow(/markers/);
  });
});

describe('renderProductPage', () => {
  const page = renderProductPage(product, '910000000000');
  it('includes the packaging note and FAQ link in the product HTML', () => {
    expect(page).toContain('href="/faq/#packaging"');
    expect(page).toContain('Thoughtfully packaged');
    expect(page).toContain('Packaging varies by product.');
  });
  it('discloses order requests, tax, shipping and payment on crawler-facing product pages', () => {
    expect(page).toContain('does not take payment or confirm an order');
    expect(page).toContain('Prices are in Indian rupees');
    expect(page).not.toContain('include GST');
    expect(page).toContain('Shipping charges, if applicable, are shown before payment.');
    expect(page).toContain('href="/faq/#faq-delivery"');
    expect(page).toContain('href="/faq/#payment-options"');
    expect(page).toContain('href="/about/"');
  });

  it('points og:image at the JPEG share copy when one was written', () => {
    const withJpeg = renderProductPage(product, '91', {
      url: 'https://luviacreations.com/p/x/og.jpg',
      width: 800,
      height: 600,
    });

    expect(withJpeg).toContain('<meta property="og:image" content="https://luviacreations.com/p/x/og.jpg" />');
    expect(withJpeg).toContain('<meta property="og:image:type" content="image/jpeg" />');
    expect(withJpeg).toContain('<meta property="og:image:width" content="800" />');
    expect(withJpeg).toContain('<meta name="twitter:image" content="https://luviacreations.com/p/x/og.jpg" />');
    expect(page).not.toContain('og:image:type');
  });

  it('is a complete document with a self-referencing canonical', () => {
    expect(page).toContain('<!doctype html>');
    expect(page).toContain(
      `<link rel="canonical" href="https://luviacreations.com/p/${prerenderSlug(product)}/" />`,
    );
  });

  it('carries the visible product facts', () => {
    expect(page).toContain('<h1>Ivory Rose Gajra</h1>');
    expect(page).toContain('₹400 – ₹450');
    expect(page).toContain('In stock');
    expect(page).toContain('hand-crocheted ivory roses');
    expect(page).toContain('<li>Ivory</li>');
  });

  it('renders only supplied detail sections, with HTML escaping and unchanged routing', () => {
    const details = renderProductPage({
      ...product, materials: '<script>cotton</script>', dimensions: '10 cm & 4"',
      includedItems: '1 keychain', careInstructions: 'Spot clean\nDry flat',
    }, '91');
    expect(details).toContain('<h2>Materials</h2>');
    expect(details).toContain('&lt;script&gt;cotton&lt;/script&gt;');
    expect(details).toContain('10 cm &amp; 4&quot;');
    expect(details).toContain('<h2>What&#39;s included</h2>');
    expect(details).toContain('Spot clean\nDry flat');
    expect(details).toContain('white-space:pre-line');
    expect(details).not.toContain('<script>cotton');
    expect(details).toContain(`location.replace("/#product=${encodeURIComponent(prerenderSlug(product))}")`);
    expect(details).toContain(`<link rel="canonical" href="https://luviacreations.com/p/${prerenderSlug(product)}/"`);
  });

  it('omits all empty/missing detail headings for old or blank products', () => {
    for (const sample of [product, { ...product, materials: ' ', dimensions: '', includedItems: null, careInstructions: '\n' }]) {
      const html = renderProductPage(sample, '91');
      expect(html).not.toMatch(/<h2>(Materials|Dimensions|What&#39;s included|Care instructions)<\/h2>/);
    }
  });

  it('describes the product with schema.org data that matches', () => {
    expect(page).toContain('"@type":"Product"');
    expect(page).toContain('"@type":"AggregateOffer"');
    expect(page).toContain('"lowPrice":"400"');
    expect(page).toContain('"highPrice":"450"');
    expect(page).toContain('"priceCurrency":"INR"');
    expect(page).toContain('https://schema.org/InStock');
    expect(page).toContain('"@type":"BreadcrumbList"');
  });

  it('has parseable Product JSON-LD in the raw page source', () => {
    const source = page.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
    const data = JSON.parse(source!);
    const schema = data['@graph'].find((item: { '@type': string }) => item['@type'] === 'Product');
    expect(schema.name).toBe(product.name);
    expect(schema.url).toBe(`https://luviacreations.com/p/${prerenderSlug(product)}/`);
    expect(schema.offers.priceCurrency).toBe('INR');
    expect(schema.offers.lowPrice).toBe('400');
    expect(schema.offers.availability).toBe('https://schema.org/InStock');
  });

  it('renders the toy suitability notice and accurate handling-time and material data', () => {
    const toy = { ...product, category: 'Toys', materials: 'Cotton yarn and polyester filling' };
    const html = renderProductPage(toy, '91');
    const schema = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]);
    const productSchema = schema['@graph'].find((item: { '@type': string }) => item['@type'] === 'Product');
    expect(html).toContain('Toy suitability');
    expect(html).toContain('Do not assume a handmade crochet toy is suitable for babies or young children.');
    expect(productSchema.material).toBe(toy.materials);
    expect(productSchema.offers.hasMerchantReturnPolicy).toEqual({ '@id': 'https://luviacreations.com/#return-policy' });
    expect(productSchema.offers.shippingDetails.hasShippingService).toEqual({ '@id': 'https://luviacreations.com/#india-shipping' });
    expect(productSchema.offers.itemCondition).toBe('https://schema.org/NewCondition');
    const unspecifiedMaterials = renderProductPage({ ...product, materials: undefined }, '91');
    const unspecifiedSchema = JSON.parse(unspecifiedMaterials.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]);
    expect(unspecifiedSchema['@graph'].find((item: { '@type': string }) => item['@type'] === 'Product').material).toBeUndefined();
  });

  it('references the same store policies for single-price and range offers', () => {
    for (const candidate of [{ ...product, variants: [] }, product]) {
      const html = renderProductPage(candidate, '91');
      const data = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]);
      const offer = data['@graph'].find((item: { '@type': string }) => item['@type'] === 'Product').offers;
      const homepage = JSON.parse(readFileSync(path.resolve('index.html'), 'utf8').match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]);
      const store = homepage['@graph'].find((item: { '@type': string }) => item['@type'] === 'OnlineStore');
      expect(offer['@type']).toBe(candidate.variants.length ? 'AggregateOffer' : 'Offer');
      expect(offer.itemCondition).toBe('https://schema.org/NewCondition');
      expect(offer.hasMerchantReturnPolicy).toEqual({ '@id': 'https://luviacreations.com/#return-policy' });
      expect(offer.shippingDetails).toEqual({
        '@type': 'OfferShippingDetails',
        hasShippingService: { '@id': 'https://luviacreations.com/#india-shipping' },
      });
      expect(data['@graph'].find((item: { '@id': string }) => item['@id'] === offer.hasMerchantReturnPolicy['@id'])).toEqual(store.hasMerchantReturnPolicy);
      expect(data['@graph'].find((item: { '@id': string }) => item['@id'] === offer.shippingDetails.hasShippingService['@id'])).toEqual(store.hasShippingService);
    }
  });

  it('keeps sold-out wording consistent with structured availability', () => {
    const soldOut = renderProductPage({ ...product, inStock: false }, '91');
    expect(soldOut).toContain('Out of stock.');
    expect(soldOut).toContain('https://schema.org/OutOfStock');
    expect(soldOut).not.toMatch(/made to order|ready to ship/i);
    expect(renderShell([{ ...product, inStock: false }])).toContain('Out of stock.');
  });

  it('never lets JSON-LD break out of its script element', () => {
    const escaped = renderProductPage(
      { ...product, description: '</script><script>alert(1)</script>' },
      '910000000000',
    );
    const scripts = escaped.match(/<script/g) ?? [];
    // One JSON-LD block plus the app redirect.
    expect(scripts).toHaveLength(2);
    expect(escaped).toContain('\\u003c/script');
  });

  it('sends visitors to the app product view but leaves crawlers on the page', () => {
    const reference = encodeURIComponent(prerenderSlug(product));
    const source = page.match(/<script>([^<]*)<\/script>/)?.[1] ?? '';
    expect(source).toContain(`location.replace("/#product=${reference}")`);
    expect(source).toMatch(/bot\|crawl/);

    const hash = createHash('sha256').update(source).digest('base64');
    expect(page).toContain(`script-src 'sha256-${hash}'`);
  });

  it('offers a working order path and a route back to the app', () => {
    expect(page).toContain('https://wa.me/910000000000?text=');
    const orderHref = page.match(/href="(https:\/\/wa\.me\/910000000000\?text=[^"]+)"/)?.[1];
    expect(orderHref).toBeTruthy();
    expect(new URL(orderHref!.replace(/&#39;/g, "'").replace(/&amp;/g, '&')).searchParams.get('text')).toBe(
      `Hi Luvia, I'm interested in ${product.name}.\n\nhttps://luviacreations.com/p/${prerenderSlug(product)}/`,
    );
    expect(page).toContain(`href="/#product=${encodeURIComponent(prerenderSlug(product))}"`);
  });

  it('shows a single price when no variant overrides it', () => {
    expect(renderProductPage({ ...product, variants: [] }, '91')).toContain('₹400');
  });

  it('renders existing gallery photos, navigation and consistent purchase guidance without JavaScript', () => {
    const html = renderProductPage({ ...product, variants: [
      { ...product.variants[0], image: product.image, images: ['https://images.luviacreations.com/angle.webp', product.image] },
    ] }, '91', { url: 'https://luviacreations.com/p/ivory-rose-gajra/og.jpg', width: 800, height: 800 }, false);
    expect(html).toContain('href="#main">Skip to content');
    expect(html).toContain('aria-label="Main navigation"');
    expect(html).toContain('aria-label="Product photos"');
    expect(html.match(/src="https:\/\/images.luviacreations.com\/angle.webp"/g)).toHaveLength(1);
    expect(html).toContain('fetchpriority="high"');
    expect(html).toContain('loading="lazy"');
    expect(html).not.toContain('Available colours and variants');
    expect(html).toContain('Shopping without JavaScript?');
    expect(html).toContain('after coupon discounts');
    expect(html).not.toContain('when online checkout is available');
    expect(html).not.toContain('Admin Razorpay');
    expect(html).toContain(`<title>${product.name} | Handmade Crochet ${product.category} | Luvia</title>`);
    expect(html.indexOf('Choose options in the catalogue')).toBeLessThan(html.indexOf('Ask on WhatsApp'));
  });

  it('falls back gracefully when the price is hidden', () => {
    const hidden = renderProductPage({ ...product, price: null }, '91');
    expect(hidden).toContain('Price on request');
    expect(hidden).not.toContain('"offers"');
  });
});

describe('interactive product page generation', () => {
  const template = `<head><meta http-equiv="Content-Security-Policy" content="script-src 'self'; connect-src https://*.supabase.co" />
    <script type="module" crossorigin src="/assets/app.js"></script>
  <link rel="preload" href="/assets/quicksand.woff2" as="font" type="font/woff2" crossorigin>
    <link rel="stylesheet" crossorigin href="/assets/app.css">
    <link rel="manifest" href="/manifest.webmanifest"></head><body></body>`;

  it('boots the app on the product URL without redirecting humans or bots', () => {
    const page = attachProductApp(renderProductPage(product, '91', null, false), template);
    expect(page).toContain('<div id="root">');
    expect(page).toContain('src="/assets/app.js"');
    expect(page).toContain('href="/assets/quicksand.woff2" as="font"');
    expect(page).toContain('href="/assets/app.css"');
    expect(page).toContain('href="/manifest.webmanifest"');
    expect(page).toContain('connect-src https://*.supabase.co');
    expect(page).toContain('id="product-fallback-style"');
    expect(page).not.toContain('location.replace');
    expect(page).toContain('<h1>Ivory Rose Gajra</h1>');
    expect(page).toContain('href="/faq/#packaging"');
    expect(page).toContain('Thoughtfully packaged');
    expect(page).toContain('"@type":"Product"');
    expect(page).toContain(`rel="canonical" href="https://luviacreations.com/p/${prerenderSlug(product)}/"`);
  });

  it('fails explicitly if build assets are missing', () => {
    expect(() => attachProductApp('page', '<head></head>')).toThrow('missing the product app assets');
  });

  it('starts only the settings prefetch on generated interactive pages', () => {
    const withPrefetch = template.replace('</head>', '<script src="/catalogue-prefetch.js" async data-supabase-url="https://supabase.test"></script></head>');
    const page = attachProductApp(renderProductPage(product, '91', null, false), withPrefetch);
    expect(page).toContain('<script data-settings-only="true" src="/catalogue-prefetch.js" async data-supabase-url="https://supabase.test"></script>');
    expect(page.indexOf('catalogue-prefetch.js')).toBeLessThan(page.indexOf('/assets/app.js'));
  });

  it('keeps merchant landing pages static', () => {
    const page = renderProductPage(product, '91', null, false);
    expect(page).not.toContain('type="module"');
    expect(page).not.toContain('location.replace');
  });
});

describe('renderSitemap', () => {
  const xml = renderSitemap([product], '2026-09-30', ['/return-policy/']);

  it('lists the homepage, return policy and every product page', () => {
    expect(xml).toContain('<loc>https://luviacreations.com/</loc>');
    expect(xml).toContain(`<loc>https://luviacreations.com/p/${prerenderSlug(product)}/</loc>`);
    expect(xml).toContain('<loc>https://luviacreations.com/return-policy/</loc>');
    expect(xml.match(/<url>/g)).toHaveLength(3);
  });

  it('reflects newly published products on the next build', () => {
    const nextProduct = { ...product, id: 'new-product-id', name: 'Crochet Bunny' };
    const updated = renderSitemap([product, nextProduct], '2026-10-01', ['/return-policy/']);

    expect(updated.match(/<url>/g)).toHaveLength(4);
    expect(updated).toContain(`<loc>https://luviacreations.com/p/${prerenderSlug(nextProduct)}/</loc>`);
    expect(xml).not.toContain(prerenderReference(nextProduct));
  });

  it('removes unpublished products and retains permanent pages if the catalogue is empty', () => {
    const empty = renderSitemap([], '2026-10-01', ['/return-policy/']);
    expect(empty.match(/<url>/g)).toHaveLength(2);
    expect(empty).not.toContain('/p/');
  });

  it('dates product entries from their publish date', () => {
    expect(xml).toContain('<lastmod>2026-01-01</lastmod>');
  });

  it('uses the stored modification date and stays unchanged across rebuilds', () => {
    const edited = toProduct({ ...row, updated_at: '2026-10-03T12:00:00Z' });
    expect(edited.updatedAt).toBe('2026-10-03T12:00:00Z');
    for (const buildDate of ['2026-10-04', '2026-10-05']) {
      const sitemap = renderSitemap([edited], buildDate);
      const entry = sitemap.split('<url>')[2];
      expect(entry).toContain('<lastmod>2026-10-03</lastmod>');
      expect(entry).not.toContain(`<lastmod>${buildDate}</lastmod>`);
      expect(entry).not.toContain('<lastmod>2026-01-01</lastmod>');
    }
  });

  it('normalises timestamps to UTC and falls back to publication only if needed', () => {
    expect(renderSitemap([{ ...product, updatedAt: '2026-10-03T01:00:00+05:30' }], '2026-10-05'))
      .toContain('<lastmod>2026-10-02</lastmod>');
    expect(renderSitemap([{ ...product, updatedAt: 'invalid' }], '2026-10-05'))
      .toContain('<lastmod>2026-01-01</lastmod>');
  });

  it('omits unknown product dates with a warning instead of inventing a build-date modification', () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const sitemap = renderSitemap([{ ...product, updatedAt: null, publishedAt: null }], '2026-10-05');
      expect(sitemap.split('<url>')[2]).not.toContain('<lastmod>');
      expect(warning).toHaveBeenCalledWith(expect.stringContaining('no valid modification or publication date'));
    } finally {
      warning.mockRestore();
    }
  });

  it('does not claim the homepage changed on every build', () => {
    expect(renderSitemap([product], '2026-10-05').split('<url>')[1]).not.toContain('<lastmod>');
  });

  it('omits unused priority and changefreq fields', () => {
    expect(xml).not.toMatch(/priority|changefreq/);
  });

  it('lists each product photo once as a sized image-sitemap entry', () => {
    const photo = 'https://images.luviacreations.com/products/rose/main.webp';
    const angle = 'https://images.luviacreations.com/products/rose/angle.webp';
    const sitemap = renderSitemap([{ ...product, image: photo, variants: product.variants.map(variant =>
      ({ ...variant, image: photo, images: [angle, photo] })) }], '2026-10-05');
    expect(sitemap).toContain('xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"');
    const entry = sitemap.split('<url>')[2];
    expect(entry.match(/<image:loc>/g)).toHaveLength(2);
    expect(entry).toContain('<image:loc>https://images.luviacreations.com/products/rose/main-w960.webp</image:loc>');
    expect(entry).toContain('<image:loc>https://images.luviacreations.com/products/rose/angle-w960.webp</image:loc>');
    expect(sitemap.split('<url>')[1]).not.toContain('<image:image>');
  });
});

describe('legacy clean-link compatibility', () => {
  it('keeps old product and Merchant URLs routable outside the sitemap', () => {
    const notFound = readFileSync(path.resolve('public', '404.html'), 'utf8');
    expect(notFound).toContain('/^\\/p\\/([^/]+)\\/?$/');
    expect(notFound).toContain('/^\\/shopping\\/([^/]+)\\/([^/]+)\\/?$/');
    expect(notFound).toContain("params.set('variant', decode(merchant[2]))");
    expect(renderSitemap([product], '2026-10-01')).not.toContain(prerenderReference(product));
  });
});

describe('app asset prioritization', () => {
  it('preloads local fonts and moves the stylesheet before app scripts', () => {
    const html = '<head><meta http-equiv="Content-Security-Policy" content="default-src \'self\'" /><script type="module" src="/app.js"></script><link rel="stylesheet" href="/assets/app.css"></head>';
    const result = prioritizeAppStyles(html, [{
      href: '/assets/app.css',
      css: '@font-face{src:url(/assets/quicksand.woff2)}@font-face{src:url(/assets/baloo-2.woff2)}',
    }]);
    expect(result.indexOf('rel="stylesheet"')).toBeLessThan(result.indexOf('<script type="module"'));
    expect(result).toMatch(/rel="preload" href="\/assets\/quicksand\.woff2" as="font" type="font\/woff2" crossorigin/);
    expect(result).toMatch(/rel="preload" href="\/assets\/baloo-2\.woff2" as="font" type="font\/woff2" crossorigin/);
  });
});
