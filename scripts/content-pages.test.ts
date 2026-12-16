import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildContentPages, collectionPath, renderContentSitemap, renderMovedPageStub } from './content-pages.mjs';
import { getProductImageUrl, renderLlms, toProduct } from './prerender.mjs';
import { discoveryPageLinks } from './public-discovery.mjs';
import storeContent from '../src/content/storeContent.json';
import artisanOnboarding from '../src/content/artisanOnboarding.json';
import contentArticles from '../src/content/contentArticles.json';
import styleGuide from '../src/content/styleGuide.json';

const toy = toProduct({
  id: 'p1', public_slug: 'bunny', name: 'Bunny', category: 'Toys', description: 'Crochet bunny.',
  price: 500, image_url: 'https://images.luviacreations.com/products/admin/bunny.webp',
  published_at: '2026-10-01', product_variants: [],
});
const hair = toProduct({
  id: 'p2', public_slug: 'clip', name: 'Rose Clip', category: 'Hair Accessories', description: 'Crochet clip.',
  price: 100, show_price: false, product_variants: [],
});
const pages = buildContentPages([toy, hair], '919205907350');
const documentFor = (pathname: string) => new JSDOM(pages.get(pathname)).window.document;

describe('collection and information pages', () => {
  it('uses responsive foreground product images on static collection and budget cards', () => {
    const generated = buildContentPages([toy], '919205907350', [{ name: 'Toys', priority: 1 }]);
    const hub = new JSDOM(generated.get('/collections/')).window.document;
    const [backdrop, foreground] = hub.querySelectorAll('.collection-photo img');
    expect(backdrop.getAttribute('srcset')).toBeNull();
    expect(foreground.getAttribute('srcset')).toContain('bunny-w960.webp 960w');
    expect(foreground.getAttribute('sizes')).toContain('268px');
    const collection = new JSDOM(generated.get('/collections/toys/')).window.document;
    expect(collection.querySelector('.product-photo img:not(.photo-backdrop)')?.getAttribute('srcset')).toContain('bunny-w960.webp 960w');
    const budget = new JSDOM(generated.get('/handmade-gifts-by-budget/')).window.document;
    expect(budget.querySelector('.budget-card img')?.getAttribute('srcset')).toContain('bunny-w960.webp 960w');
    expect(budget.querySelector('.budget-card img')?.getAttribute('sizes')).toContain('360px');
  });

  it('uses the saved short card description, including an explicit blank', () => {
    const renderHub = (shortDescription: string) => new JSDOM(buildContentPages([toy], '919205907350', [{ name: 'Toys', priority: 1, shortDescription }]).get('/collections/')).window.document;
    expect(renderHub('A tiny handmade friend.').querySelector('nav[aria-label="Explore collections"]')?.textContent).toContain('A tiny handmade friend.');
    expect(renderHub('').querySelector('nav[aria-label="Explore collections"]')?.textContent).not.toContain('Handmade crochet characters');
  });
  it('retitles the keychains collection without changing its canonical URL', () => {
    const charm = { ...toy, category: 'Charms & Keychains' };
    const result = buildContentPages([charm], '919205907350', [{ name: 'Charms & Keychains', priority: 1 }]);
    const doc = new JSDOM(result.get('/collections/charms-keychains/')).window.document;
    expect(doc.querySelector('h1')?.textContent).toBe('Crochet Keychains & Bag Charms');
    expect(doc.title).toBe('Crochet Keychains & Bag Charms | Luvia Creations');
    expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://luviacreations.com/collections/charms-keychains/');
    const hub = new JSDOM(result.get('/collections/')).window.document;
    expect(hub.querySelector('a[href="/collections/charms-keychains/"]')?.getAttribute('aria-label')).toBe('Crochet Keychains & Bag Charms');
  });
  it('creates managed sub-collections, parent tiles, sitemap and llms links without exposing hidden or empty pages', () => {
    const gajra = { ...hair, id: 'g', publicSlug: 'ivory-rose-gajra', name: 'Rose Gajra', showPrice: true, image: toy.image };
    const scrunchie = { ...gajra, id: 's', publicSlug: 'lilac-ruffle-scrunchie', name: 'Scrunchie' };
    const keychain = { ...gajra, id: 'k', category: 'Charms & Keychains', publicSlug: 'star-keychain', name: 'Star Keychain' };
    const other = { ...gajra, id: 'b', category: 'Charms & Keychains', publicSlug: 'bow-bag-charm', name: 'Bag Charm' };
    const sub = (id: string, slug: string, title: string, productIds: string[], visible = true) => ({
      id, slug, title, description: 'Explore this collection.', visible, productIds, coverImage: '', metaTitle: slug === 'crochet-gajra' ? 'Crochet Gajra for Hair | Luvia' : '',
      questions: [['Question one?', 'Answer one.'], ['Question two?', 'Answer two.']],
    });
    const settings = [
      { name: 'Hair Accessories', priority: 1, subcollections: [sub('gajra', 'crochet-gajra', 'Crochet Gajra', ['g']), sub('scrunchie', 'crochet-scrunchies', 'Crochet Scrunchies', ['s']), sub('hidden', 'hidden', 'Hidden', ['g'], false), sub('empty', 'empty', 'Empty', [])] },
      { name: 'Charms & Keychains', priority: 2, subcollections: [sub('key', 'crochet-keychains', 'Crochet Keychains', ['k'])] },
    ];
    const items = [gajra, scrunchie, keychain, other];
    const result = buildContentPages(items, '919205907350', settings);
    const doc = new JSDOM(result.get('/collections/crochet-gajra/')).window.document;
    expect(doc.title).toBe('Crochet Gajra for Hair | Luvia');
    expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://luviacreations.com/collections/crochet-gajra/');
    expect(doc.querySelector('a[href="/p/ivory-rose-gajra/"]')).toBeTruthy();
    expect(doc.querySelector('a[href="/p/lilac-ruffle-scrunchie/"]')).toBeNull();
    expect(doc.querySelectorAll('details')).toHaveLength(2);
    expect(new JSDOM(result.get('/collections/crochet-keychains/')).window.document.querySelector('a[href="/p/bow-bag-charm/"]')).toBeNull();
    expect(new JSDOM(result.get('/collections/hair-accessories/')).window.document.querySelector('section[aria-label="Shop Hair Accessories by type"] a[href="/collections/crochet-gajra/"]')).toBeTruthy();
    expect(result.has('/collections/hidden/')).toBe(false);
    expect(result.has('/collections/empty/')).toBe(false);
    const sitemap = renderContentSitemap(items, '2026-12-06', result, settings);
    const llms = renderLlms(readFileSync(resolve('public', 'llms.txt'), 'utf8'), items, undefined, settings, discoveryPageLinks(result));
    for (const text of [sitemap, llms]) {
      expect(text).toContain('/collections/crochet-gajra/');
      expect(text).not.toContain('/collections/hidden/');
      expect(text).not.toContain('/collections/empty/');
    }
    expect(new JSDOM(result.get('/collections/hair-accessories/')).window.document.title)
      .toBe('Crochet Hair Accessories India – Gajra, Scrunchies, Clips | Luvia');
    expect(new JSDOM(result.get('/bestsellers/')).window.document.title).toBe('Bestselling Crochet Gifts & Accessories | Luvia');
    expect(buildContentPages([gajra], '919205907350', [{ ...settings[0], visible: false }]).has('/collections/crochet-gajra/')).toBe(false);
    expect(buildContentPages([], '919205907350', settings).has('/collections/crochet-gajra/')).toBe(false);
  });
  it('chooses different relevant social images for the hub and gift pages', () => {
    const named = (id: string, publicSlug: string) => ({ ...toy, id, publicSlug, image: `https://images.luviacreations.com/products/admin/${id}.webp` });
    const products = [named('clutch', 'chunky-crochet-dumpling-clutch-bag'), named('bunny', 'bunny-toy'), named('key', 'watermelon-slice-keychain')];
    const result = buildContentPages(products, '919205907350');
    const image = (path: string) => new JSDOM(result.get(path)).window.document.querySelector('meta[property="og:image"]')?.getAttribute('content');
    expect(image('/collections/')).toContain('clutch');
    expect(image('/crochet-gift-guide/')).toContain('bunny');
    expect(image('/handmade-gifts-by-budget/')).toContain('key');
    expect(new Set(['/collections/', '/crochet-gift-guide/', '/handmade-gifts-by-budget/'].map(image)).size).toBe(3);
  });
  it('renders crawlable Instagram posts with escaped captions and matching in-stock product links', () => {
    const snapshot = {
      username: 'luvia', fetchedAt: new Date().toISOString(), stale: false,
      posts: [{ id: '123', permalink: 'https://www.instagram.com/p/abc/', previewUrl: '/instagram-snapshot/123.webp',
        caption: 'Crochet <flower>', timestamp: new Date().toISOString(), mediaType: 'IMAGE', productId: toy.id }],
    };
    const generated = buildContentPages([toy], '919205907350', [], [], [], snapshot);
    const doc = new JSDOM(generated.get('/from-instagram/')).window.document;
    const image = doc.querySelector('main img[src="/instagram-snapshot/123.webp"]');
    expect(image?.getAttribute('alt')).toBe('Handmade crochet Bunny');
    expect(image?.getAttribute('width')).toBe('480');
    expect(image?.getAttribute('height')).toBe('600');
    expect(image?.getAttribute('loading')).toBe('eager');
    expect(image?.closest('a')?.getAttribute('href')).toBe(snapshot.posts[0].permalink);
    expect(image?.closest('a')?.getAttribute('target')).toBe('_blank');
    expect(doc.querySelector('main a[href="https://www.instagram.com/p/abc/"]')).toBeTruthy();
    expect(doc.querySelector('main')?.textContent).not.toContain('View on Instagram');
    expect(doc.querySelector('main a[href^="https://wa.me/"]')).toBeNull();
    expect(doc.querySelector('main time')?.getAttribute('datetime')).toBe(snapshot.posts[0].timestamp);
    expect(doc.querySelector('meta[property="og:image"]')?.getAttribute('content')).toBe('https://luviacreations.com/instagram-snapshot/123.jpg');
    const schema = JSON.parse(doc.querySelector('script[type="application/ld+json"]')!.textContent!);
    expect(schema.breadcrumb['@type']).toBe('BreadcrumbList');
    const shop = doc.querySelector('main a[href="/p/bunny/"]');
    expect(shop?.textContent).toBe('Shop this · ₹500 →');
    expect(shop?.getAttribute('aria-label')).toBe('Shop Bunny · ₹500');
    expect(doc.querySelector('main flower')).toBeNull();
    expect(JSON.parse(doc.getElementById('instagram-snapshot')!.textContent!).posts[0].caption).toBe('Crochet <flower>');
    const outOfStock = buildContentPages([{ ...toy, inStock: false }], '919205907350', [], [], [], snapshot);
    expect(new JSDOM(outOfStock.get('/from-instagram/')).window.document.querySelector('main a[href="/p/bunny/"]')).toBeNull();
    const hiddenPrice = buildContentPages([hair], '919205907350', [], [], [], {
      ...snapshot, posts: [{ ...snapshot.posts[0], productId: hair.id }],
    });
    expect(new JSDOM(hiddenPrice.get('/from-instagram/')).window.document.querySelector('main a[href="/p/clip/"]')?.textContent).toBe('Shop this →');
  });
  it('includes the full escaped caption in static HTML while keeping a short expandable preview', () => {
    const caption = `🧶 ${'Handmade crochet flowers for thoughtful gifts. '.repeat(3)}<special> #crochet`;
    const snapshot = { username: 'luvia', fetchedAt: new Date().toISOString(), stale: false,
      posts: [{ id: '123', permalink: 'https://www.instagram.com/p/abc/', previewUrl: '/instagram-snapshot/123.webp',
        caption, timestamp: new Date().toISOString(), mediaType: 'IMAGE' }] };
    const doc = new JSDOM(buildContentPages([], '919205907350', [], [], [], snapshot).get('/from-instagram/')).window.document;
    const details = doc.querySelector('main details');
    expect(details?.querySelector('summary')?.textContent).toContain('Read more');
    expect(details?.querySelector('.caption-preview')).toBeTruthy();
    expect(details?.querySelector('p')?.textContent).toBe(caption);
    expect(details?.querySelector('special')).toBeNull();
  });
  it('uses the curated muffler match in the static Instagram gallery', () => {
    const muffler = { ...toy, id: '1012411c-0ac7-434c-a020-095b79b93c11', publicSlug: 'muffler', name: 'Crochet Muffler' };
    const snapshot = { username: 'luvia', fetchedAt: new Date().toISOString(), stale: false,
      posts: [{ id: '18098446496682883', permalink: 'https://www.instagram.com/reel/Dgc2tdqSP-m/',
        previewUrl: '/instagram-snapshot/18098446496682883.webp', caption: 'A scarf',
        timestamp: new Date().toISOString(), mediaType: 'VIDEO', productId: null, productMatchStatus: 'unmatched' }] };
    const doc = new JSDOM(buildContentPages([muffler], '919205907350', [], [], [], snapshot).get('/from-instagram/')).window.document;
    expect(doc.querySelector('main a[href="/p/muffler/"]')?.textContent).toContain('Shop this');
    const outOfStock = buildContentPages([{ ...muffler, inStock: false }], '919205907350', [], [], [], snapshot);
    expect(new JSDOM(outOfStock.get('/from-instagram/')).window.document.querySelector('main a[href="/p/muffler/"]')).toBeNull();
  });
  it('renders collection fallbacks and overrides without replacing unavailable product links', () => {
    const snapshot = { username: 'luvia', fetchedAt: new Date().toISOString(), stale: false,
      posts: [
        { id: '123', permalink: 'https://www.instagram.com/p/abc/', previewUrl: '/instagram-snapshot/123.webp',
          caption: '', timestamp: new Date().toISOString(), mediaType: 'IMAGE' },
        { id: '18098446496682883', permalink: 'https://www.instagram.com/p/def/',
          previewUrl: '/instagram-snapshot/18098446496682883.webp', caption: '', timestamp: new Date().toISOString(),
          mediaType: 'IMAGE', productId: null, collectionName: 'Hair Accessories' },
        { id: '456', permalink: 'https://www.instagram.com/p/ghi/', previewUrl: '/instagram-snapshot/456.webp',
          caption: '', timestamp: new Date().toISOString(), mediaType: 'IMAGE', productId: 'unavailable' },
      ] };
    const doc = new JSDOM(buildContentPages([], '919205907350', [], [], [], snapshot).get('/from-instagram/')).window.document;
    expect([...doc.querySelectorAll('main .shop-button')].map(link => link.getAttribute('href')))
      .toEqual(['/collections/', '/collections/hair-accessories/']);
  });
  it('uses manual matches ahead of curated matches in the static gallery', () => {
    const muffler = { ...toy, id: '1012411c-0ac7-434c-a020-095b79b93c11', publicSlug: 'muffler' };
    const chosen = { ...toy, id: 'manual', publicSlug: 'manual-choice' };
    const snapshot = { username: 'luvia', fetchedAt: new Date().toISOString(), stale: false,
      posts: [{ id: '18098446496682883', permalink: 'https://www.instagram.com/reel/Dgc2tdqSP-m/',
        previewUrl: '/instagram-snapshot/18098446496682883.webp', caption: 'A scarf',
        timestamp: new Date().toISOString(), mediaType: 'VIDEO', productId: 'manual',
        productMatchStatus: 'matched', productMatchSource: 'manual' }] };
    const doc = new JSDOM(buildContentPages([muffler, chosen], '919205907350', [], [], [], snapshot).get('/from-instagram/')).window.document;
    expect(doc.querySelector('main a[href="/p/manual-choice/"]')).toBeTruthy();
    expect(doc.querySelector('main a[href="/p/muffler/"]')).toBeNull();
  });
  it('publishes the gift guide without catalogue data, with matching metadata, useful links and automatic discovery', () => {
    const guide = storeContent.giftGuide;
    const generated = buildContentPages([], '919205907350');
    const doc = new JSDOM(generated.get(guide.path)).window.document;
    expect(doc.querySelector('h1')?.textContent).toBe(guide.title);
    expect(doc.querySelector('article')?.textContent).toContain(guide.intro);
    for (const section of guide.sections) {
      expect([...doc.querySelectorAll('article h2')].map(heading => heading.textContent)).toContain(section.title);
      expect(doc.querySelector('article')?.textContent).toContain(section.text);
      expect(doc.querySelector(`article a[href="${section.link.href}"]`)).toBeTruthy();
      const destination = new URL(section.link.href, 'https://luviacreations.com');
      expect(generated.has(destination.pathname)).toBe(true);
      if (destination.hash) {
        expect(new JSDOM(generated.get(destination.pathname)).window.document.getElementById(destination.hash.slice(1))).not.toBeNull();
      }
    }
    expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`https://luviacreations.com${guide.path}`);
    for (const selector of ['meta[name="description"]', 'meta[property="og:description"]', 'meta[name="twitter:description"]']) {
      expect(doc.querySelector(selector)?.getAttribute('content')).toBe(guide.description);
    }
    const schema = JSON.parse(doc.querySelector('script[type="application/ld+json"]')!.textContent!);
    expect(schema['@type']).toBe('WebPage');
    expect(schema.url).toBe(`https://luviacreations.com${guide.path}`);
    expect(schema.breadcrumb.itemListElement.map((item: { name: string }) => item.name)).toEqual(['Home', guide.title]);
    expect(new JSDOM(generated.get('/collections/')).window.document.querySelector('header a[href="/style-guide/"]')).toBeTruthy();
    expect(doc.querySelector(`footer a[href="${guide.path}"]`)).toBeTruthy();
    expect(doc.querySelector('meta[name="robots"]')).toBeNull();
    expect(renderContentSitemap([], '2026-11-17', generated)).toContain(`<loc>https://luviacreations.com${guide.path}</loc>`);
    const template = readFileSync(resolve('public', 'llms.txt'), 'utf8');
    expect(renderLlms(template, [], undefined, [], discoveryPageLinks(generated))).toContain(`](${schema.url})`);
  });
  it('publishes the style hub with only finished guides and responsive catalogue photos', () => {
    const gajra = { ...hair, publicSlug: 'og-mogra-gajra', image: toy.image };
    const generated = buildContentPages([gajra, toy], '919205907350');
    const doc = new JSDOM(generated.get(styleGuide.path)).window.document;
    expect(doc.querySelector('h1')?.textContent).toBe(styleGuide.title);
    expect(doc.title).toBe(styleGuide.metaTitle);
    expect(doc.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(styleGuide.description);
    expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`https://luviacreations.com${styleGuide.path}`);
    const tiles = doc.querySelectorAll('nav[aria-label="Explore guides"] a');
    expect(tiles).toHaveLength(styleGuide.tiles.length);
    expect([...tiles].map(tile => tile.getAttribute('href'))).toEqual(styleGuide.tiles.map(tile => tile.path));
    expect([...tiles].every(tile => generated.has(tile.getAttribute('href')))).toBe(true);
    const img = tiles[0].querySelector('img')!;
    expect(img.getAttribute('alt')).toBe(styleGuide.tiles[0].imageAlt);
    expect(img.getAttribute('srcset')).toContain('bunny-w960.webp 960w');
    expect(tiles[1].querySelector('img')).toBeNull();
    expect(tiles[1].textContent).toContain('Product photo unavailable');
    const collectionCards = doc.querySelectorAll('nav[aria-label="Explore collections"] a');
    expect(collectionCards.length).toBeGreaterThan(0);
    expect(doc.querySelector('nav[aria-label="Shop style guide collections"]')).toBeNull();
    expect(doc.body.textContent).not.toContain('Shop by collection');
    expect(doc.querySelector('nav[aria-label="Explore collections"] a[href="/collections/hair-accessories/"]')
      ?.getAttribute('aria-description')).toBe('1 product');
    expect(doc.querySelectorAll('nav[aria-label="Explore by occasion"] a')).toHaveLength(4);
    expect(doc.body.textContent).toContain('Updated December 2026');
    const schema = JSON.parse(doc.querySelector('script[type="application/ld+json"]')!.textContent!);
    expect(schema['@type']).toBe('CollectionPage');
    expect(schema.breadcrumb['@type']).toBe('BreadcrumbList');
    expect(doc.querySelector('meta[property="og:image"]')?.getAttribute('content')).toBe(`https://luviacreations.com${styleGuide.preview.image}`);
    expect(doc.querySelector('aside a[href^="https://wa.me/"]')).toBeTruthy();
    const styleSitemap = renderContentSitemap([], '2026-12-08', generated);
    expect(styleSitemap).toContain(`<loc>https://luviacreations.com${styleGuide.path}</loc>\n    <lastmod>${styleGuide.lastmod}</lastmod>`);
    expect(discoveryPageLinks(generated).some(item => item.pathname === styleGuide.path)).toBe(true);
    expect(renderLlms(readFileSync(resolve('public', 'llms.txt'), 'utf8'), [], undefined, [], discoveryPageLinks(generated)))
      .toContain(`https://luviacreations.com${styleGuide.path}`);
    const noProducts = new JSDOM(buildContentPages([], '919205907350').get(styleGuide.path)).window.document;
    expect(noProducts.querySelectorAll('nav[aria-label="Explore guides"] a')).toHaveLength(styleGuide.tiles.length);
    expect(noProducts.querySelectorAll('nav[aria-label="Explore guides"] img')).toHaveLength(0);
    expect(noProducts.querySelector('nav[aria-label="Explore guides"]')?.textContent).toContain('Product photo unavailable');
    expect(noProducts.querySelector('section[aria-label="Gajra guide preview"] a')?.textContent)
      .toBe('Read the full crochet gajra styling guide');
  });
  it('adds live gajra and scrunchie sub-collections as counted style hub cards', () => {
    const gajra = { ...hair, publicSlug: 'ivory-rose-gajra' };
    const scrunchie = { ...hair, id: 'scrunchie', publicSlug: 'lilac-ruffle-scrunchie' };
    const subcollection = (id: string, slug: string, title: string, productId: string) => ({
      id, slug, title, description: '', visible: true, productIds: [productId],
      coverImage: '', metaTitle: '', questions: [],
    });
    const settings = [{ name: 'Hair Accessories', priority: 1, subcollections: [
      subcollection('g', 'crochet-gajra', 'Crochet Gajra', gajra.id),
      subcollection('s', 'crochet-scrunchies', 'Crochet Scrunchies', scrunchie.id),
    ] }];
    const doc = new JSDOM(buildContentPages([gajra, scrunchie], '919205907350', settings).get(styleGuide.path)).window.document;
    const collections = doc.querySelector('nav[aria-label="Explore collections"]');
    for (const collection of styleGuide.collections) {
      const link = collections?.querySelector(`a[href="${collection.path}"]`);
      expect(link?.textContent).toContain(collection.title);
      expect(link?.getAttribute('aria-description')).toBe('1 product');
    }
  });
  it('publishes both editorial articles with dynamic catalogue products and sitemap discovery', () => {
    const variedToy = { ...toy, variants: [{ price: 500 }, { price: 1200 }] };
    const generated = buildContentPages([variedToy, hair], '919205907350');
    const gajra = contentArticles.find(article => article.path === '/style-guide/how-to-style-crochet-gajra/')!;
    const gajraDoc = new JSDOM(generated.get(gajra.path)).window.document;
    expect(gajraDoc.querySelector('h1')?.textContent).toBe(gajra.title);
    expect(gajraDoc.body.textContent).toContain('Updated December 2026');
    expect(gajraDoc.title).toBe(gajra.metaTitle);
    expect(gajraDoc.querySelector('meta[property="og:title"]')?.getAttribute('content')).toBe(gajraDoc.title);
    expect(gajraDoc.body.textContent).toContain('A crochet gajra brings a handmade floral detail');
    expect(gajraDoc.body.textContent).toContain('wrap the green vine around it');
    expect(gajraDoc.querySelector('a[href="/p/og-mogra-gajra/"]')).toBeTruthy();
    const styled = new JSDOM(buildContentPages([{
      ...toy, publicSlug: 'ivory-rose-gajra', name: 'Rose Gajra',
    }], '919205907350').get(gajra.path)).window.document;
    expect(styled.querySelector('.styling-hero img')?.getAttribute('alt')).toBe(gajra.heroImage!.alt);
    expect(styled.querySelectorAll('.styling-step figure')).toHaveLength(3);
    const productCtas = [...styled.querySelectorAll('.styling-step .styling-image-column a.product-link')];
    expect(productCtas.map(link => link.getAttribute('href'))).toEqual(
      gajra.sections!.flatMap(section => section.links).filter(link => link.href.startsWith('/p/')).map(link => link.href),
    );
    expect(productCtas.every(link => link.classList.contains('product-link') && link.querySelector('.product-link-action')?.textContent?.includes('Shop'))).toBe(true);
    expect(styled.querySelectorAll('.product-link-grid.multiple .product-link')).toHaveLength(3);
    expect(styled.querySelector('.styling-step .styling-image-column a[href="/p/ivory-rose-gajra/"] > span:first-child')?.childNodes[0].textContent).toBe('View the Rose Gajra');
    expect(styled.querySelector('.styling-step .styling-image-column a[href="/p/og-mogra-gajra/"] > span:first-child')?.childNodes[0].textContent).toBe('View the Mogra Gajra');
    expect(styled.querySelector('.styling-step .collection-link-nav')?.parentElement?.classList.contains('styling-image-column')).toBe(true);
    expect(styled.querySelector('.style-faq')?.textContent).toContain('handwashing with mild shampoo');
    expect(styled.querySelectorAll('article ol li')).toHaveLength(6);
    expect(styled.querySelector('article .gift-picks')?.textContent).toContain('₹500');
    expect(styled.querySelector('article a[href="/style-guide/"]')).toBeTruthy();
    expect(styled.querySelector('meta[property="og:image"]')?.getAttribute('content')).toBe(gajra.heroImage!.src);
    expect(styled.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`https://luviacreations.com${gajra.path}`);
    expect(styled.querySelector('meta[property="og:url"]')?.getAttribute('content')).toBe(`https://luviacreations.com${gajra.path}`);
    const schema = JSON.parse(styled.querySelector('script[type="application/ld+json"]')!.textContent!);
    expect(schema['@type']).toBe('Article');
    expect(schema.breadcrumb['@type']).toBe('BreadcrumbList');
    expect(schema.breadcrumb.itemListElement.map((item: { name: string }) => item.name)).toEqual(['Home', 'Style Guide', gajra.title]);
    const sitemap = renderContentSitemap([variedToy, hair], '2026-12-08', generated);
    expect(sitemap).toContain(`https://luviacreations.com${gajra.path}`);
    expect(sitemap).toContain(`<loc>https://luviacreations.com${gajra.path}</loc>\n    <lastmod>2026-12-08</lastmod>`);
    expect(sitemap).not.toContain('https://luviacreations.com/how-to-style-crochet-gajra/');
    const llms = renderLlms(readFileSync(resolve('public', 'llms.txt'), 'utf8'), [variedToy, hair], undefined, [], discoveryPageLinks(generated));
    expect(llms).toContain(`https://luviacreations.com${gajra.path}`);
    expect(llms).not.toContain('https://luviacreations.com/how-to-style-crochet-gajra/');
    const stub = new JSDOM(renderMovedPageStub(gajra.path)).window.document;
    expect(stub.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`https://luviacreations.com${gajra.path}`);
    expect(stub.querySelector('meta[http-equiv="refresh"]')?.getAttribute('content')).toBe(`0; url=${gajra.path}`);
    expect(stub.querySelector('body a')?.getAttribute('href')).toBe(gajra.path);
    expect(generated.has('/how-to-style-crochet-gajra/')).toBe(false);
    expect(renderLlms(readFileSync(resolve('public', 'llms.txt'), 'utf8'), [], undefined, [], discoveryPageLinks(generated)))
      .toContain(`https://luviacreations.com${gajra.path}`);
    for (const section of gajra.sections!) {
      for (const link of section.links) {
        expect(styled.querySelector(`article a[href="${link.href}"]`)).toBeTruthy();
        const destination = new URL(link.href, 'https://luviacreations.com');
        if (destination.hash) {
          expect(new JSDOM(generated.get(destination.pathname)).window.document.getElementById(destination.hash.slice(1))).not.toBeNull();
        }
      }
    }

    const budget = contentArticles.find(article => article.path === '/handmade-gifts-by-budget/')!;
    const budgetDoc = new JSDOM(generated.get(budget.path)).window.document;
    expect(budgetDoc.title).toBe('Crochet Gift Ideas Under ₹500, ₹1,000 & ₹2,000 | Luvia');
    expect(budgetDoc.querySelector('meta[property="og:image"]')?.getAttribute('content')).toContain('bunny.webp');
    expect(budgetDoc.querySelector('h1')?.textContent).toBe(budget.title);
    expect([...budgetDoc.querySelectorAll('a[href="/p/bunny/"]')].some(link => link.textContent?.trim() === 'Bunny')).toBe(true);
    expect([...budgetDoc.querySelectorAll('section')].find(section => section.querySelector('h2')?.textContent === 'Gift ideas under ₹1,000')
      ?.querySelector('a[href="/p/bunny/"]')).toBeNull();
    expect(budgetDoc.querySelector('a[href="/p/clip/"]')).toBeNull();
    expect(budgetDoc.querySelector('a[href="/crochet-gift-guide/"]')).toBeTruthy();
    expect(renderContentSitemap([variedToy, hair], '2026-11-17', generated)).toContain(`<loc>https://luviacreations.com${gajra.path}</loc>`);
    expect(renderContentSitemap([variedToy, hair], '2026-11-17', generated)).toContain(`<loc>https://luviacreations.com${budget.path}</loc>`);
  });
  it('publishes the six style guides with complete content, current product links and discovery metadata', () => {
    const guides = contentArticles.filter(article =>
      article.path.startsWith('/style-guide/') && article.path !== '/style-guide/how-to-style-crochet-gajra/');
    const starKeychain = {
      ...toy, publicSlug: 'star-keychain', name: 'Star Keychain', price: 250,
      variants: [{ price: 250 }, { price: 275 }],
    };
    const generated = buildContentPages([starKeychain], '919205907350');
    const hub = new JSDOM(generated.get(styleGuide.path)).window.document;
    const sitemap = renderContentSitemap([starKeychain], '2026-12-08', generated);
    const llms = renderLlms(readFileSync(resolve('public', 'llms.txt'), 'utf8'), [starKeychain], undefined, [], discoveryPageLinks(generated));

    expect(guides).toHaveLength(6);
    expect(hub.querySelectorAll('nav[aria-label="Explore guides"] a')).toHaveLength(styleGuide.tiles.length);
    for (const article of guides) {
      const doc = new JSDOM(generated.get(article.path)).window.document;
      const articleText = [
        article.title, article.intro,
        ...article.sections!.flatMap(section => [section.title, ...section.paragraphs, ...section.steps]),
        ...article.faq!.flatMap(item => [item.question, item.answer]),
      ].join(' ');
      const wordCount = articleText.match(/\b[\p{L}\p{N}₹'-]+\b/gu)?.length ?? 0;

      expect(hub.querySelector(`a[href="${article.path}"]`)).toBeTruthy();
      expect(doc.querySelectorAll('h1')).toHaveLength(1);
      expect(doc.querySelector('h1')?.textContent).toBe(article.title);
      expect(doc.title).toBe(article.metaTitle);
      expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`https://luviacreations.com${article.path}`);
      const heroSource = article.path === '/style-guide/bag-charm-ideas/'
        ? getProductImageUrl(starKeychain.image, 960) : 'https://luviacreations.com/images/luvia-logo.jpg';
      expect(doc.querySelector('meta[property="og:image"]')?.getAttribute('content')).toBe(heroSource);
      expect(doc.body.textContent).toContain(`Updated ${article.updated}`);
      expect(doc.querySelectorAll('.style-faq h3')).toHaveLength(article.faq!.length);
      expect(doc.querySelector('.style-faq h2')?.textContent).toBe(article.faqHeading);
      expect(doc.querySelector('.styling-hero figcaption')?.textContent).toBe(
        article.path === '/style-guide/bag-charm-ideas/' ? 'About product imagery' : undefined);
      expect(doc.querySelector('.styling-hero h2')?.textContent).toBe(article.heroHeading);
      expect(doc.querySelector('a[href="/style-guide/"]')).toBeTruthy();
      expect(sitemap).toContain(`<loc>https://luviacreations.com${article.path}</loc>\n    <lastmod>${article.lastmod}</lastmod>`);
      expect(llms).toContain(`https://luviacreations.com${article.path}`);
      expect(wordCount).toBeGreaterThanOrEqual(600);
      expect(wordCount).toBeLessThanOrEqual(900);

      const sectionNodes = [...doc.querySelectorAll('.styling-step')];
      expect(sectionNodes).toHaveLength(article.sections!.length);
      for (const [index, section] of article.sections!.entries()) {
        expect(sectionNodes[index].querySelector('h2')?.textContent).toBe(section.title);
        const imageSource = section.image.productSlug === starKeychain.publicSlug
          ? getProductImageUrl(starKeychain.image, 960) : undefined;
        expect(sectionNodes[index].querySelector('figure img')?.getAttribute('src')).toBe(imageSource);
        if (imageSource) {
          expect(sectionNodes[index].querySelector('figcaption')?.textContent).toBe(section.image.caption);
          expect(sectionNodes[index].querySelector('figcaption')?.textContent).not.toMatch(/Styled image|Product photo/);
        }
        for (const link of section.links) expect(sectionNodes[index].querySelector(`a[href="${link.href}"]`)).toBeTruthy();
      }
    }

    const keychainDoc = new JSDOM(generated.get('/style-guide/bag-charm-ideas/')).window.document;
    expect(keychainDoc.querySelector('a[href="/p/star-keychain/"]')?.textContent).toContain('From ₹250');
    expect(keychainDoc.querySelector('a[href="/p/crescent-moon-keychain/"]')?.textContent).toContain('See current price');
    expect(generated.has('/how-to-style-crochet-gajra/')).toBe(false);
  });
  it('uses the current linked product image for both keychain guide photos and social metadata', () => {
    const currentImage = 'https://images.luviacreations.com/products/admin/current-keychain.webp';
    const product = { ...toy, publicSlug: 'star-keychain', image: currentImage };
    const renderGuide = (items: typeof product[]) => new JSDOM(
      buildContentPages(items, '919205907350').get('/style-guide/bag-charm-ideas/'),
    ).window.document;
    const checkPhotos = (doc: Document, source: string) => {
      const photos = doc.querySelectorAll('img[alt="Crochet Star Keychain"]');
      expect(photos).toHaveLength(2);
      expect([...photos].map(photo => photo.getAttribute('src'))).toEqual([source, source]);
      expect(doc.querySelector('meta[property="og:image"]')?.getAttribute('content')).toBe(source);
      expect(doc.querySelector('meta[name="twitter:image"]')?.getAttribute('content')).toBe(source);
    };
    checkPhotos(renderGuide([product]), getProductImageUrl(currentImage, 960));
    const newerImage = 'https://images.luviacreations.com/products/admin/newer-keychain.webp';
    checkPhotos(renderGuide([{ ...product, image: newerImage }]), getProductImageUrl(newerImage, 960));
    const missingStar = renderGuide([
      { ...product, image: '' },
      { ...product, publicSlug: 'crescent-moon-keychain', image: newerImage },
    ]);
    expect(missingStar.querySelectorAll('img[alt="Crochet Star Keychain"]')).toHaveLength(0);
  });
  it('omits unavailable product photos without losing links or static editorial imagery', () => {
    const generated = buildContentPages([], '919205907350');
    const keychain = new JSDOM(generated.get('/style-guide/bag-charm-ideas/')).window.document;
    expect(keychain.querySelectorAll('article figure')).toHaveLength(0);
    expect(keychain.querySelector('.styling-hero')?.classList.contains('has-photo')).toBe(false);
    expect(keychain.querySelector('a[href="/p/star-keychain/"]')).toBeTruthy();
    expect(keychain.querySelector('img[src="undefined"]')).toBeNull();
    const editorial = contentArticles.find(article => article.path === '/style-guide/how-to-style-crochet-gajra/')!;
    const doc = new JSDOM(generated.get(editorial.path)).window.document;
    expect(doc.querySelector('.styling-hero img')?.getAttribute('src')).toBe(editorial.heroImage!.src);
    expect([...doc.querySelectorAll('.styling-step figure img')].map(image => image.getAttribute('src')))
      .toEqual(editorial.sections!.map(section => section.image.src));
  });
  it('refreshes every guide product photo, tile and share image without substituting a different product', () => {
    const slugs = [...new Set([
      ...styleGuide.tiles.map(tile => tile.imageSlug),
      ...contentArticles.flatMap(article => article.sections?.flatMap(section =>
        section.image.productSlug ? [section.image.productSlug] : []) ?? []),
    ])];
    for (const version of ['current', 'updated']) {
      const catalogue = slugs.map(slug => ({ ...toy, id: slug, publicSlug: slug,
        image: `https://images.luviacreations.com/products/admin/${slug}-${version}.webp` }));
      const generated = buildContentPages(catalogue, '919205907350');
      const hub = new JSDOM(generated.get(styleGuide.path)).window.document;
      for (const tile of styleGuide.tiles) {
        expect(hub.querySelector(`a[href="${tile.path}"] img`)?.getAttribute('src'))
          .toBe(`https://images.luviacreations.com/products/admin/${tile.imageSlug}-${version}-w480.webp`);
      }
      for (const article of contentArticles.filter(item => item.heroImage?.type === 'product')) {
        const doc = new JSDOM(generated.get(article.path)).window.document;
        const hero = `https://images.luviacreations.com/products/admin/${article.heroImage!.productSlug}-${version}-w960.webp`;
        expect(doc.querySelector('.styling-hero img')?.getAttribute('src')).toBe(hero);
        expect(doc.querySelector('meta[property="og:image"]')?.getAttribute('content')).toBe(hero);
        expect(doc.querySelector('meta[name="twitter:image"]')?.getAttribute('content')).toBe(hero);
        for (const [index, section] of article.sections!.entries()) {
          expect(doc.querySelectorAll('.styling-step')[index].querySelector('figure img')?.getAttribute('src'))
            .toBe(`https://images.luviacreations.com/products/admin/${section.image.productSlug}-${version}-w960.webp`);
        }
      }
    }
  });
  it('prerenders compact budget cards, precise ranges and expandable remaining gifts', () => {
    const gifts = Array.from({ length: 7 }, (_, index) =>
      ({ ...toy, id: `gift-${index}`, publicSlug: `gift-${index}`, name: `Gift ${index}`, price: 100 + index, inStock: true }));
    const generated = buildContentPages([toy, hair, ...gifts,
      { ...toy, id: 'variant', name: 'Variant gift', price: 100, variants: [{ price: 900 }, { price: 1200 }] },
      ...[1000, 2000, 2000.01].map(price => ({ ...toy, id: `edge-${price}`, name: `Edge ${price}`, price })),
    ], '919205907350');
    const doc = new JSDOM(generated.get('/handmade-gifts-by-budget/')).window.document;
    const first = doc.getElementById('budget-500')!;
    expect(first.querySelectorAll(':scope > ul > li')).toHaveLength(6);
    expect(first.querySelectorAll('details li')).toHaveLength(2);
    expect(first.querySelector('summary')?.textContent).toBe('Show 2 more gifts in this range');
    expect(doc.querySelectorAll('nav[aria-label="Choose a gift budget"] a')).toHaveLength(4);
    expect(doc.querySelector('a[aria-label="Choose options for Gift 0"]')?.getAttribute('href')).toBe('/p/gift-0/');
    expect(first.querySelector('img')?.getAttribute('src')).toContain('bunny');
    expect(first.textContent).not.toContain('Variant gift');
    expect(doc.getElementById('budget-1000')?.textContent).toContain('Variant gift');
    expect(doc.getElementById('budget-1000')?.textContent).toContain('Edge 1000');
    expect(doc.getElementById('budget-2000')?.textContent).toContain('Edge 2000');
    expect(doc.getElementById('budget-over-2000')?.textContent).toContain('Edge 2000.01');
    expect(doc.querySelector('article a[href="/about/#contact-luvia"]')).toBeTruthy();
    expect(doc.querySelector('article a[aria-label="Share Bunny"]')).toBeNull();
  });
  it('prerenders current gift picks, separate-item pairings, and matching price-band variants', () => {
    const gift = (id: string, publicSlug: string, name: string, price: number) => ({
      ...toy, id, publicSlug, name, price, inStock: true,
    });
    const band = { ...gift('headband', 'woollen-headband', 'Headband', 500), variants: [
      { id: 'a', name: 'Standard', price: 500 }, { id: 'b', name: 'Wide', price: 800 },
    ] };
    const products = [
      band, gift('gajra', 'ivory-rose-gajra', 'Rose Gajra', 449),
      gift('pin', 'red-rose-bun-pin', 'Rose Pin', 249),
      gift('clutch', 'chunky-crochet-dumpling-clutch-bag', 'Clutch', 4000),
      { ...gift('hidden', 'star-keychain', 'Hidden price', 199), showPrice: false, variants: [{ price: 199 }] },
    ];
    const generated = buildContentPages(products, '919205907350', [], ['pin']);
    const budget = new JSDOM(generated.get('/handmade-gifts-by-budget/')).window.document;
    expect(budget.getElementById('budget-over-2000')?.textContent).toContain('Clutch');
    expect(budget.getElementById('budget-1000')?.textContent).toContain('₹800');
    expect(budget.getElementById('budget-1000')?.querySelector('a[href="/p/woollen-headband/variant/wide/"]')).toBeTruthy();
    expect(budget.querySelector('article')?.textContent).toContain('From ₹698 when bought separately');
    const pairing = [...budget.querySelectorAll('.gift-picks')].find(item => item.querySelector('h3')?.textContent === 'Rose gajra and bun pin');
    const pairingImage = pairing?.querySelector('a[href="/p/ivory-rose-gajra/"] img');
    expect(pairingImage?.getAttribute('src')).toContain('bunny-w160.webp');
    expect(pairingImage?.getAttribute('loading')).toBe('lazy');
    expect(pairing?.querySelectorAll('img')).toHaveLength(2);
    expect(budget.querySelector('article')?.textContent).toContain('add ₹251 more for free shipping');
    expect(budget.querySelector('article')?.textContent).not.toContain('Hidden price');
    const guide = new JSDOM(generated.get('/crochet-gift-guide/')).window.document;
    expect(guide.title).toBe(storeContent.giftGuide.metaTitle);
    const winter = [...guide.querySelectorAll('section')].find(section => section.querySelector('h2')?.textContent === 'Christmas and winter gifts');
    const clutchLink = winter?.querySelector('a[href="/p/chunky-crochet-dumpling-clutch-bag/"]');
    expect(clutchLink?.querySelector('img')?.getAttribute('src')).toContain('bunny-w160.webp');
    expect(clutchLink?.querySelector('img')?.getAttribute('alt')).toBe('');
    expect(clutchLink?.querySelector('img')?.getAttribute('loading')).toBe('lazy');
    expect(winter?.textContent).toContain('₹4,000');
    expect(winter?.textContent).toContain('courier delivery takes additional time');
  });
  it('prerenders consented customer stories with escaped quotes, product links and discovery but no ratings', () => {
    const generated = buildContentPages([toy, hair], '919205907350', [], [], [{
      id: 'story-1', display_name: '<Customer>', quote: 'A lovely gift & handmade keepsake.', product_ids: [toy.id, hair.id],
      has_image: true, image_url: 'https://images.luviacreations.com/customer-reviews/story-1-0123456789abcdef.webp',
      image_alt: 'Handmade toy', featured: true, sort_order: 0,
    }]);
    const html = generated.get('/customer-love/')!;
    const doc = new JSDOM(html).window.document;
    expect(doc.querySelector('#testimonial-story-1 img')?.getAttribute('src'))
      .toBe('https://images.luviacreations.com/customer-reviews/story-1-0123456789abcdef.webp');
    expect(html).not.toContain('customer-love-image');
    expect(doc.querySelector('header')).toBeTruthy();
    expect(doc.querySelector('footer')).toBeTruthy();
    expect(doc.querySelector('blockquote')?.textContent).toBe('A lovely gift & handmade keepsake.');
    expect(doc.querySelector('figcaption')?.textContent).toBe('<Customer>');
    expect(doc.querySelector('main a[href="/p/bunny/"]')).toBeTruthy();
    expect(doc.querySelector('main a[href="/p/clip/"]')).toBeTruthy();
    expect(doc.querySelector('#testimonial-story-1 blockquote')?.textContent).toBe('A lovely gift & handmade keepsake.');
    expect(html).not.toContain('aggregateRating');
    expect(html).not.toContain('consent_source');
    expect(renderContentSitemap([], '2026-11-01', generated)).toContain('/customer-love/');
    const template = readFileSync(resolve('public', 'llms.txt'), 'utf8');
    expect(renderLlms(template, [], undefined, [], discoveryPageLinks(generated))).toContain('[Customer Love](https://luviacreations.com/customer-love/)');
  });
  it('refreshes sitemap and llms.txt Customer Love entries from published stories', () => {
    const story = {
      id: 'story-1', display_name: 'Asha [Delhi]', quote: `${'Lovely '.repeat(40)}gift`, product_ids: [toy.id],
      has_image: true, image_url: 'https://images.luviacreations.com/customer-reviews/story-1-0123456789abcdef.webp',
      image_alt: 'Handmade toy', featured: true, sort_order: 0,
    };
    const generated = buildContentPages([toy], '919205907350', [], [], [{ ...story, updated_on: '2026-10-30' }]);
    const storyPath = '/customer-love/asha-delhi-1/';
    const storyDoc = new JSDOM(generated.get(storyPath)).window.document;
    expect(storyDoc.querySelector('h1')?.textContent).toBe('Customer story from Asha [Delhi]');
    expect(storyDoc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`https://luviacreations.com${storyPath}`);
    expect(storyDoc.querySelector('meta[property="og:image"]')?.getAttribute('content')).toBe(story.image_url);
    const description = storyDoc.querySelector('meta[name="description"]')?.getAttribute('content') ?? '';
    expect(description.length).toBeLessThanOrEqual(155);
    expect(description).toContain('Shared with permission');
    const withoutPhoto = new JSDOM(buildContentPages([toy], '919205907350', [], [],
      [{ ...story, has_image: false, image_url: null }]).get(storyPath)).window.document;
    expect(withoutPhoto.querySelector('meta[property="og:image"]')?.getAttribute('content')).toContain('bunny.webp');
    expect(storyDoc.querySelector('main a[href="/p/bunny/"]')).toBeTruthy();
    expect(storyDoc.querySelector('main')?.textContent).toContain('Crochet bunny.');
    expect(storyDoc.querySelector('header')).toBeTruthy();
    expect(storyDoc.querySelector('footer')).toBeTruthy();
    expect(generated.get(storyPath)).not.toContain('aggregateRating');
    expect(new JSDOM(generated.get('/customer-love/')).window.document.querySelector(`a[href="${storyPath}"]`)?.textContent).toBe('Asha [Delhi]');
    const xml = renderContentSitemap([toy], '2026-11-02', generated, [], { testimonials: [{ ...story, updated_on: '2026-10-30' }], lastmod: '2026-11-01' });
    const doc = new JSDOM(xml, { contentType: 'text/xml' }).window.document;
    const urlFor = (loc: string) => [...doc.querySelectorAll('url')].find(url => url.querySelector('loc')?.textContent === loc)!;
    const entry = urlFor('https://luviacreations.com/customer-love/');
    expect(entry.querySelector('lastmod')?.textContent).toBe('2026-11-01');
    expect(entry.getElementsByTagName('image:loc')[0]?.textContent).toBe(story.image_url);
    const storyEntry = urlFor(`https://luviacreations.com${storyPath}`);
    expect(storyEntry.querySelector('lastmod')?.textContent).toBe('2026-10-30');
    expect(storyEntry.getElementsByTagName('image:loc')[0]?.textContent).toBe(story.image_url);
    expect(xml).not.toContain('#testimonial-');
    const template = readFileSync(resolve('public', 'llms.txt'), 'utf8');
    const llms = renderLlms(template, [toy], undefined, [], discoveryPageLinks(generated), { testimonials: [story], lastmod: '2026-11-01' });
    expect(llms).toContain('1 customer story is published on [Customer Love](https://luviacreations.com/customer-love/) (last updated 2026-11-01)');
    expect(llms).toContain(`- [Asha \\[Delhi\\]](https://luviacreations.com${storyPath}): "Lovely`);
    expect(llms).not.toContain('#testimonial-');
    expect(llms.split(storyPath).length - 1).toBe(1);
    for (const loc of doc.querySelectorAll('url > loc')) expect(llms).toContain(`](${loc.textContent})`);
    expect(llms).toContain('..." Related: [Bunny](https://luviacreations.com/p/bunny/).');
    expect(llms).not.toContain('<!--customer-love-->');
    const withdrawn = renderLlms(template, [toy], undefined, [], discoveryPageLinks(buildContentPages([toy], '919205907350')),
      { testimonials: [], lastmod: '2026-11-02' });
    expect(withdrawn).not.toContain('#testimonial-story-1');
    expect(withdrawn).toContain('Customer stories shared with permission will appear on [Customer Love]');
    expect(renderContentSitemap([toy], '2026-11-02', buildContentPages([toy], '919205907350'), [], { testimonials: [], lastmod: '2026-11-02' }))
      .not.toContain('customer-reviews/');
    expect(() => renderLlms(template.replace(/<!--customer-love-->[\s\S]*?<!--\/customer-love-->/, ''), [])).toThrow(/customer-love/);
  });
  it('includes only known tagged-product details in story HTML', () => {
    const story = {
      id: 'story-1', display_name: 'Asha', quote: 'Lovely gift', product_ids: [toy.id],
      has_image: false, image_url: null, image_alt: '', featured: true, sort_order: 0,
    };
    const item = { ...toy, materials: '**Cotton** yarn', careInstructions: 'Hand wash <gently>' };
    const html = buildContentPages([item], '919205907350', [], [], [story]).get('/customer-love/asha-1/')!;
    const doc = new JSDOM(html).window.document;
    expect(doc.querySelector('main')?.textContent).toContain('Materials: Cotton yarn');
    expect(doc.querySelector('main')?.textContent).toContain('Care instructions: Hand wash <gently>');
    expect(doc.querySelector('main')?.textContent).not.toContain('Dimensions:');
    expect(html).toContain('&lt;gently&gt;');
  });
  it('prerenders the international quote page with contact/destination guidance, product links and automatic discovery', () => {
    const doc = documentFor('/international-quote/');
    expect(doc.querySelector('h1')?.textContent).toBe('Request an international quote');
    expect(doc.querySelector('header')).toBeTruthy();
    expect(doc.querySelector('footer')).toBeTruthy();
    expect(doc.querySelector('main a[href="/p/bunny/"]')?.textContent).toBe('Bunny');
    expect(doc.querySelector('main a[href="/p/clip/"]')?.textContent).toBe('Rose Clip');
    expect(doc.querySelector('main a[href^="mailto:orders@"]')).toBeTruthy();
    expect(doc.body.textContent).toContain('ZIP / postal code');
    expect(doc.body.textContent).toContain('does not send it automatically');
    expect(renderContentSitemap([toy, hair], '2026-10-31', pages)).toContain('<loc>https://luviacreations.com/international-quote/</loc>');
    const template = readFileSync(resolve('public', 'llms.txt'), 'utf8');
    expect(renderLlms(template, [toy, hair], undefined, [], discoveryPageLinks(pages)))
      .toContain('[Request an international quote](https://luviacreations.com/international-quote/)');
  });
  it('automatically includes new public pages and removes stale/private pages from both discovery outputs', () => {
    const template = readFileSync(resolve('public', 'llms.txt'), 'utf8');
    const generated = new Map(pages);
    generated.set('/new-public-page/', '<html><head><title>New &amp; current | Luvia Creations</title></head></html>');
    generated.set('/private-fixture/', '<meta name="robots" content="noindex, follow"><title>Private</title>');
    const llms = renderLlms(template, [toy, hair], undefined, [], discoveryPageLinks(generated));
    const sitemap = renderContentSitemap([toy, hair], '2026-10-31', generated);
    const doc = new JSDOM(sitemap, { contentType: 'text/xml' }).window.document;
    for (const loc of doc.querySelectorAll('url > loc')) expect(llms).toContain(`](${loc.textContent})`);
    expect(llms).toContain('[New & current](https://luviacreations.com/new-public-page/)');
    expect(llms).not.toContain('/private-fixture/');
    expect(sitemap).not.toContain('/private-fixture/');
    expect(llms).not.toContain('/artisans/');
    generated.delete('/new-public-page/');
    const next = renderLlms(template, [], undefined, [], discoveryPageLinks(generated));
    expect(next).not.toContain('/new-public-page/');
    expect(next).not.toContain('https://luviacreations.com/p/bunny/');
    expect(next).not.toContain('<!--public-pages-->');
    expect(next).not.toContain('{{WHATSAPP');
  });
  it('keeps the initial Collections page compact with bottom navigation before the app loads', () => {
    const doc = documentFor('/collections/');
    const logo = doc.querySelector('header .brand');
    expect(logo?.textContent).toBe('Luvia Creations');
    expect(logo?.querySelector('img')?.getAttribute('width')).toBe('48');
    expect([...doc.querySelectorAll('a')].find(link => link.textContent === 'Shop all products')?.getAttribute('href')).toBe('/#products');
    const navigation = doc.querySelector('nav[aria-label="Mobile navigation"]');
    expect(navigation?.querySelector('[aria-current="page"]')?.textContent).toBe('Collections');
    expect(navigation?.querySelector('a[href="/?checkout=cart"]')).toBeTruthy();
    expect(doc.querySelector('style')?.textContent).toContain('position:fixed');
    expect(doc.querySelector('style')?.textContent).toContain('header>nav{display:none}');
  });
  it('prerenders the full founder story with matching social metadata, contact details and sitemap discovery', () => {
    const doc = documentFor('/about/');
    const story = doc.querySelector('article');
    expect(story?.querySelector('img')?.getAttribute('src')).toBe(storeContent.brandStory.portrait.src);
    expect(story?.querySelector('img')?.getAttribute('alt')).toBe(storeContent.brandStory.portrait.alt);
    expect(doc.querySelector('h1')?.textContent).toBe(`${storeContent.brandStory.title}™`);
    expect(story?.textContent).toContain(storeContent.brandStory.intro);
    expect(story?.textContent).toContain(storeContent.brandStory.founderNote.title);
    expect(story?.textContent).toContain(storeContent.brandStory.founderNote.text);
    expect(story?.textContent).toContain(storeContent.brandStory.founderNote.role);
    for (const section of storeContent.brandStory.sections) {
      expect([...story!.querySelectorAll('h2')].map(heading => heading.textContent)).toContain(section.title);
      for (const paragraph of section.paragraphs) expect(story?.textContent).toContain(paragraph);
    }
    expect(story?.querySelector('a[href="/collections/"]')).toBeTruthy();
    const linkedin = story?.querySelector('a[href="https://www.linkedin.com/in/tanushreemithal/"]');
    expect(linkedin?.textContent).toBe('Connect with Tanushree on LinkedIn');
    for (const selector of ['meta[name="description"]', 'meta[property="og:description"]', 'meta[name="twitter:description"]']) {
      expect(doc.querySelector(selector)?.getAttribute('content')).toBe(storeContent.brandStory.description);
    }
    expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://luviacreations.com/about/');
    const contact = doc.querySelector('section[aria-labelledby="contact-luvia"]');
    expect(contact?.querySelector('a[href^="https://wa.me/"]')).toBeTruthy();
    expect(contact?.querySelector('a[href="mailto:orders@luviacreations.com"]')).toBeTruthy();
    expect(contact?.querySelector('a[href="mailto:hello@luviacreations.com"]')).toBeTruthy();
    expect(contact?.querySelector('a[href="https://www.instagram.com/luvia.craftedwithlove/"]')).toBeTruthy();
    const collections = doc.querySelector('nav[aria-label="Explore collections"]');
    expect(collections?.querySelector('a[href="/collections/toys/"]')?.textContent).toContain('1 product');
    expect(collections?.querySelector('a[href="/collections/toys/"] img')?.getAttribute('src')).toContain('bunny-w160.webp');
    expect(collections?.querySelector('a[href="/collections/toys/"] img')?.getAttribute('loading')).toBe('lazy');
    expect(collections?.querySelector('a[href="/collections/hair-accessories/"]')).toBeTruthy();
    expect(doc.body.textContent).not.toContain(storeContent.dispatch);
    expect(doc.body.textContent).not.toContain('Ordering across India');
    expect([...doc.querySelectorAll('a')].find(link => link.textContent === 'Read our FAQ')?.getAttribute('href')).toBe('/faq/#faq-ordering');
    expect(renderContentSitemap([toy], '2026-10-25', pages)).toContain('https://luviacreations.com/about/');
    const llms = readFileSync(resolve('public', 'llms.txt'), 'utf8');
    expect(llms).toContain('https://luviacreations.com/about/');
    expect(llms).toContain('Tanushree Mithal');
  });
  it.each(['/collections/toys/', '/bestsellers/', '/featured/', '/search/', '/bulk-orders/', '/international-quote/'])(
    'prerenders linked category thumbnails on %s', pathname => {
      const doc = documentFor(pathname);
      const nav = doc.querySelector('nav[aria-label="Explore collections"]');
      const thumbnail = nav?.querySelector('a[href="/collections/toys/"] img');
      expect(thumbnail?.getAttribute('src')).toContain('bunny-w160.webp');
      expect(thumbnail?.getAttribute('loading')).toBe('lazy');
      expect(thumbnail?.getAttribute('alt')).toBe('');
    },
  );
  it('prerenders the return policy with matching social previews and the standard site layout', () => {
    const doc = documentFor('/return-policy/');
    const content = (selector: string) => doc.querySelector(selector)?.getAttribute('content');
    expect(content('meta[property="og:type"]')).toBe('website');
    expect(content('meta[property="og:title"]')).toBe(doc.title);
    expect(content('meta[property="og:description"]')).toBe(content('meta[name="description"]'));
    expect(content('meta[property="og:url"]')).toBe(doc.querySelector('link[rel="canonical"]')?.getAttribute('href'));
    expect(content('meta[property="og:image"]')).toContain('bunny.webp');
    expect(content('meta[name="twitter:card"]')).toBe('summary_large_image');
    for (const field of ['title', 'description', 'image']) {
      expect(doc.querySelectorAll(`meta[name="twitter:${field}"]`)).toHaveLength(1);
      expect(content(`meta[name="twitter:${field}"]`)).toBe(content(`meta[property="og:${field}"]`));
    }
    expect([undefined, 'index, follow']).toContain(content('meta[name="robots"]'));
    expect(doc.querySelectorAll('h1')).toHaveLength(1);
    expect(doc.querySelector('header nav[aria-label="Main navigation"] a[href="/style-guide/"]')).toBeTruthy();
    expect(doc.querySelector('header nav[aria-label="Main navigation"] a[href="/return-policy/"]')).toBeNull();
    expect(doc.querySelector('footer nav[aria-label="Footer navigation"] a[href="/return-policy/"]')).toBeTruthy();
    expect(doc.getElementById('cancellation')).toBeTruthy();
  });
  it('marks video products above the photo watermark in prerendered cards only', () => {
    const withVideo = { ...toy, makingVideo: { title: 'Making Bunny' } };
    const doc = new JSDOM(buildContentPages([withVideo, hair], '919205907350').get('/collections/toys/')).window.document;
    const badge = doc.querySelector('[aria-label="Watch making video for Bunny"]');
    expect(badge?.getAttribute('style')).toContain('top:8px;right:8px');
    expect(badge?.getAttribute('href')).toBe('/p/bunny/?watch=making-video#making-video');
    expect(badge?.parentElement?.closest('a')).toBeNull();
    expect(documentFor('/collections/hair-accessories/').querySelector('[title="Watch making video"]')).toBeNull();
  });
  it('uses product photos for collections and the gift guide, and preserves logo fallbacks', () => {
      const generated = buildContentPages([toy], '919205907350', [], [], [], null,
        new Map([[toy.id, { url: 'https://luviacreations.com/p/bunny/og.jpg' }]]));
      for (const pathname of ['/collections/', '/crochet-gift-guide/', '/handmade-gifts-by-budget/', '/faq/',
        '/return-policy/', '/privacy-policy/', '/terms-and-conditions/', '/account-deletion/',
        '/bulk-orders/', '/international-quote/', '/customer-love/']) {
        const doc = new JSDOM(generated.get(pathname)).window.document;
        expect(doc.querySelector('meta[property="og:image"]')?.getAttribute('content')).toBe('https://luviacreations.com/p/bunny/og.jpg');
        expect(doc.querySelector('meta[name="twitter:image"]')?.getAttribute('content')).toBe('https://luviacreations.com/p/bunny/og.jpg');
      }
      expect(documentFor('/about/').querySelector('meta[property="og:image"]')?.getAttribute('content'))
        .toBe('https://luviacreations.com/tanushree-mithal.webp');
      const empty = buildContentPages([], '919205907350');
      expect(new JSDOM(empty.get('/collections/')).window.document.querySelector('meta[property="og:image"]')?.getAttribute('content'))
        .toBe('https://luviacreations.com/images/luvia-logo.jpg');
  });
  it('adds relevant collection guidance without replacing the authored overview', () => {
      const item = { ...toy, category: 'Bags' };
      const doc = new JSDOM(buildContentPages([item], '919205907350', [{ name: 'Bags', overview: 'Original collection overview.' }]).get('/collections/bags/')).window.document;
      expect(doc.querySelector('main')?.textContent).toContain('Original collection overview.');
      expect(doc.querySelector('main')?.textContent).toContain(storeContent.collectionGuidance.Bags);
  });
  it('publishes curated pages with ranked product links, shared chrome, metadata, schema and sitemap entries', () => {
    const available = toProduct({
      id: 'p1', public_slug: 'bunny', name: 'Bunny', category: 'Toys', description: 'Crochet bunny.',
      featured: true, price: 500, image_url: 'https://images.luviacreations.com/products/admin/bunny.webp',
      product_variants: [{ id: 'v1', in_stock: true, available_quantity: 2 }],
    });
    const second = { ...available, id: 'second', publicSlug: 'second', name: 'Second', sortOrder: 2 };
    const sold = { ...available, id: 'sold', publicSlug: 'sold', variants: [{ inStock: true, availableQuantity: 0 }] };
    const result = buildContentPages([available, second, sold, hair], '919205907350', [], ['second', 'p1', 'missing', 'sold']);
    for (const [pathname, title, slugs] of [
      ['/bestsellers/', 'Bestsellers', ['second', 'bunny']],
      ['/featured/', 'Featured products', ['bunny', 'second']],
    ] as const) {
      const doc = new JSDOM(result.get(pathname)).window.document;
      expect(doc.querySelector('h1')?.textContent).toBe(title);
      expect(doc.querySelector('header .brand')?.textContent).toBe('Luvia Creations');
      expect(doc.querySelector(`footer a[href="${pathname}"]`)).not.toBeNull();
      expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`https://luviacreations.com${pathname}`);
      const description = doc.querySelector('meta[name="description"]')?.getAttribute('content') ?? '';
      expect(description.length).toBeGreaterThan(80);
      expect(description.length).toBeLessThanOrEqual(155);
      expect(doc.querySelector('meta[property="og:image"]')?.getAttribute('content')).toContain('bunny.webp');
      expect([...doc.querySelectorAll('main h2 a')].map(link => link.getAttribute('href'))).toEqual(slugs.map(slug => `/p/${slug}/`));
      const schema = JSON.parse(doc.querySelector('script[type="application/ld+json"]')!.textContent!);
      expect(schema['@type']).toBe('CollectionPage');
      expect(schema.mainEntity.numberOfItems).toBe(2);
      expect(schema.mainEntity.itemListElement.map((item: { url: string }) => item.url))
        .toEqual(slugs.map(slug => `https://luviacreations.com/p/${slug}/`));
      expect(schema.breadcrumb.itemListElement.map((item: { name: string }) => item.name)).toEqual(['Home', title]);
      expect(renderContentSitemap([available], '2026-10-24', result)).toContain(`https://luviacreations.com${pathname}`);
    }
  });
  it('bounds descriptions while retaining full collection and bulk-order copy', () => {
    const overview = 'Handmade crochet accessories with thoughtful details. '.repeat(9);
    const result = buildContentPages([toy], '919205907350', [{ name: 'Toys', visible: true, overview }]);
    for (const pathname of ['/collections/toys/', '/bulk-orders/']) {
      const doc = new JSDOM(result.get(pathname)).window.document;
      const description = doc.querySelector('meta[name="description"]')?.getAttribute('content') ?? '';
      expect(description.length).toBeLessThanOrEqual(155);
      if (pathname === '/collections/toys/') expect(description).toBe('Meet the handmade crochet toys in the Luvia collection.');
      else expect(description.endsWith('…')).toBe(true);
      expect(doc.querySelector('meta[property="og:description"]')?.getAttribute('content')).toBe(description);
      expect(doc.querySelector('meta[name="twitter:description"]')?.getAttribute('content')).toBe(description);
      expect(doc.querySelector('main')?.textContent?.length).toBeGreaterThan(description.length);
    }
  });
  it('keeps curated pages discoverable and honest when no products qualify', () => {
    for (const pathname of ['/bestsellers/', '/featured/']) {
      const doc = documentFor(pathname);
      expect(doc.querySelector('main ul.grid')).toBeNull();
      expect(doc.querySelector('main')?.textContent).toContain('available right now.');
      expect(doc.querySelector('meta[name="robots"]')).toBeNull();
    }
  });
  it('includes the locally hosted American Express logo in every generated footer', () => {
    for (const html of pages.values()) {
      const doc = new JSDOM(html).window.document;
      expect(doc.querySelector('footer')?.textContent).toContain('Sector 79, Gurugram, Haryana, India');
      expect(doc.querySelector('footer img[alt="American Express"]')?.getAttribute('src'))
        .toBe('/images/payments/amex.png');
      expect(doc.querySelector('footer section[aria-label="Payment methods"]')?.textContent)
        .toContain('Secure online payments. Available payment methods are shown at checkout.');
      expect(doc.querySelector('footer')?.textContent).not.toContain('Razorpay');
    }
  });
  it.each([
    ['/collections/', ['Home', 'Explore our handmade collections'], ['/', '/collections/']],
    ['/collections/toys/', ['Home', 'Collections', 'Handmade Toys'], ['/', '/collections/', '/collections/toys/']],
  ])('matches visible breadcrumbs and structured data at %s', (pathname, names, paths) => {
    const doc = documentFor(pathname);
    const nav = doc.querySelector('nav[aria-label="Breadcrumb"]')!;
    expect([...nav.children].map(item => item.textContent)).toEqual(names);
    expect([...nav.querySelectorAll('a')].map(link => link.getAttribute('href'))).toEqual(paths.slice(0, -1));
    const schema = JSON.parse(doc.querySelector('script[type="application/ld+json"]')!.textContent!);
    expect(schema.breadcrumb).toEqual({
      '@type': 'BreadcrumbList',
      itemListElement: names.map((name, index) => ({
        '@type': 'ListItem', position: index + 1, name, item: `https://luviacreations.com${paths[index]}`,
      })),
    });
  });

  it('publishes regular category covers, product hotspots and category-specific social preview images', () => {
    const cover = 'https://images.luviacreations.com/products/admin/look.webp';
    const categories = [{ name: 'Toys', priority: 1, coverImage: cover, imageHotspots: [
      { productId: 'p1', x: 20, y: 75 }, { productId: 'removed', x: 30, y: 30 },
    ] }];
    const result = buildContentPages([toy], '919205907350', categories);
    const doc = new JSDOM(result.get('/collections/toys/')).window.document;
    expect(doc.querySelector('meta[property="og:image"]')?.getAttribute('content')).toBe(cover);
    expect(doc.querySelector('meta[name="twitter:image"]')?.getAttribute('content')).toBe(cover);
    expect(doc.querySelectorAll('section[aria-label="Shop the look: Toys"] a')).toHaveLength(2);
    expect(doc.querySelector('section[aria-label="Shop the look: Toys"] a')?.getAttribute('style')).toContain('left:20%;top:75%');
    expect(doc.querySelector('section[aria-label="Shop the look: Toys"] a')?.textContent).toBe('');
    expect(doc.querySelector('ol[aria-label="Products in this look"]')?.className).toBe('hotspot-links');
    expect(result.get('/collections/')).toContain('look-w480.webp');
    const fallback = new JSDOM(buildContentPages([toy], '919205907350').get('/collections/toys/')).window.document;
    expect(fallback.querySelector('meta[property="og:image"]')?.getAttribute('content')).toBe(toy.image);
  });
  it('renders variant-specific hotspot links in the static collection page', () => {
    const variant = { ...toy.variants[0], id: 'pink', name: 'Pink', publicSlug: 'pink' };
    const categories = [{ name: 'Toys', priority: 1, coverImage: '/look.webp',
      imageHotspots: [{ productId: 'p1', variantId: 'pink', x: 20, y: 75 }] }];
    const doc = new JSDOM(buildContentPages([{ ...toy, variants: [variant] }], '919205907350', categories).get('/collections/toys/')).window.document;
    const links = [...doc.querySelectorAll('section[aria-label="Shop the look: Toys"] a')];
    expect(links).toHaveLength(2);
    expect(links.every(link => link.getAttribute('href')?.endsWith('/variant/pink/'))).toBe(true);
    expect(links[1].textContent).toContain('Pink');
  });
  it('publishes a bulk gifting page with branded email, WhatsApp and sitemap discovery', () => {
    const doc = documentFor('/bulk-orders/');
    expect(doc.querySelector('h1')?.textContent).toBe('Bulk Orders & Corporate Gifting');
    expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://luviacreations.com/bulk-orders/');
    const email = new URL(doc.querySelector<HTMLAnchorElement>('main a[href^="mailto:"]')!.href);
    expect(email.pathname).toBe('bulkorder@luviacreations.com');
    expect(email.searchParams.get('subject')).toBe('Luvia Creations | Bulk Orders & Corporate Gifting Enquiry');
    expect(doc.querySelector('main a[href^="https://wa.me/919205907350"]')).toBeTruthy();
    expect(renderContentSitemap([toy], '2026-10-14', pages)).toContain('https://luviacreations.com/bulk-orders/');
  });
  it.each([
    ['/terms-and-conditions/', 'Terms & Conditions', 'Prices and payment'],
    ['/privacy-policy/', 'Privacy Policy', 'Your choices and requests'],
  ])('publishes crawlable policy content and sitemap entry at %s', (path, title, heading) => {
    const doc = documentFor(path);
    expect(doc.querySelector('h1')?.textContent).toBe(title);
    expect(doc.querySelector('main')?.textContent).toContain(heading);
    expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`https://luviacreations.com${path}`);
    expect(doc.querySelector(`footer a[href="${path}"]`)).not.toBeNull();
    expect(renderContentSitemap([toy], '2026-10-14', pages)).toContain(`https://luviacreations.com${path}`);
  });
  it('renders custom seasonal covers on static cards with product fallback after removal', () => {
    const category = { name: 'Festive', priority: 1, isSeasonal: true, productIds: ['p1'], coverImage: 'https://images.luviacreations.com/products/admin/season.webp' };
    const result = buildContentPages([toy], '919205907350', [category]);
    expect(result.get('/collections/')).toContain('season-w480.webp');
    const doc = new JSDOM(result.get('/collections/festive/')).window.document;
    expect(doc.querySelector('img[alt="Festive collection"]')).toBeNull();
    expect(doc.querySelector('nav[aria-label="Explore collections"] a[href="/collections/festive/"] img')?.getAttribute('src')).toContain('season-w160.webp');
    expect(doc.body.textContent).toContain('Bunny');
    const removed = buildContentPages([toy], '919205907350', [{ ...category, coverImage: '' }]);
    expect(removed.get('/collections/')).not.toContain('season-w480.webp');
    expect(removed.get('/collections/')).toContain('bunny-w480.webp');
    expect(removed.get('/collections/festive/')).not.toContain('alt="Festive collection"');
  });
  it('includes the AI imagery disclosure in the crawlable FAQ', () => {
    const doc = documentFor('/faq/');
    const disclosure = [...doc.querySelectorAll('details')].find(detail =>
      detail.querySelector('summary')?.textContent === 'Are your product images generated using AI?');
    expect(disclosure?.textContent).toContain('photographs of our actual handmade products');
    expect(disclosure?.textContent).toContain('may not reproduce every stitch, colour or proportion exactly');
    expect(disclosure?.textContent).toContain('actual product photograph');
  });
  it('omits the redundant homepage shopping button on static collections', () => {
    const result = buildContentPages([toy], '919205907350');
    expect(result.get('/collections/toys/')).not.toContain('with the cart');
    expect(result.get('/collections/toys/')).toContain('Choose options &amp; add to cart');
  });
  it('caps stored long overviews at 90 words in static pages too', () => {
    const result = buildContentPages([toy], '919205907350', [{ name: 'Toys', priority: 10, overview: Array(200).fill('crochet').join(' ') }]);
    const doc = new JSDOM(result.get('/collections/toys/')).window.document;
    const schema = JSON.parse(doc.querySelector('script[type="application/ld+json"]')!.textContent!);
    expect(schema.description.split(/\s+/)).toHaveLength(90);
    expect(doc.querySelector('meta[name="description"]')?.getAttribute('content')?.length).toBeLessThanOrEqual(155);
  });
  it('shows seasonal products in both collections and omits hidden seasonal pages and links', () => {
    const categories = [{ name: 'Navaratri', priority: 999, isSeasonal: true, visible: true, productIds: ['p1', 'p2'], overview: 'Reviewed overview & handmade gifts.' }];
    const seasonal = buildContentPages([toy, hair], '919205907350', categories);
    const doc = new JSDOM(seasonal.get('/collections/navaratri/')).window.document;
    expect(doc.querySelector('.grid')?.textContent).toContain('Bunny');
    expect(doc.querySelector('.grid')?.textContent).toContain('Rose Clip');
    expect(doc.body.textContent).toContain('Reviewed overview & handmade gifts.');
    expect([...seasonal.keys()][0]).toBe('/collections/navaratri/');
    expect(seasonal.get('/collections/toys/')).toContain('Bunny');
    expect(seasonal.get('/collections/hair-accessories/')).toContain('Rose Clip');
    const hidden = buildContentPages([toy, hair], '919205907350', [{ ...categories[0], visible: false }]);
    expect(hidden.has('/collections/navaratri/')).toBe(false);
    expect(hidden.get('/collections/')).not.toContain('Navaratri');
    expect(hidden.get('/collections/toys/')).toContain('Bunny');
  });
  it('omits hidden regular collection pages without removing products from visible seasonal collections', () => {
    const categories = [
      { name: 'Toys', priority: 1, visible: false },
      { name: 'Gifts', priority: 2, isSeasonal: true, visible: true, productIds: ['p1'] },
    ];
    const pages = buildContentPages([toy], '919205907350', categories);
    expect(pages.has('/collections/toys/')).toBe(false);
    expect(pages.get('/collections/')).not.toContain('Handmade Toys');
    expect(pages.get('/collections/gifts/')).toContain('Bunny');
    expect(renderContentSitemap([toy], '2026-10-06', pages, categories)).not.toContain('/collections/toys/');
  });
  it('discloses the actual catalogue payment model and additional shipping in crawlable pages', () => {
    for (const pathname of ['/faq/']) {
      const text = documentFor(pathname).body.textContent;
      expect(text).toContain(pathname === '/about/'
        ? 'does not take payment or confirm an order'
        : 'Adding items or sending a message does not confirm an order');
      expect(text).toContain(pathname === '/about/' ? 'Prices are in Indian rupees' : 'Product prices are in Indian rupees');
      expect(text).not.toContain('include GST');
      expect(text).toContain(pathname === '/about/'
        ? 'Shipping charges, if applicable, are shown before payment.'
        : 'Any shipping charge is shown in your checkout total before payment.');
      expect(text).toContain('Never share your card PIN, OTP or passwords');
      expect(text).not.toContain('Admin Razorpay');
      expect(text).not.toContain('sandbox demonstration');
      expect(text).not.toContain('when online checkout is available');
    }
    expect(documentFor('/faq/').body.textContent).not.toContain('Does this website take payment or complete checkout?');
    expect(documentFor('/collections/toys/').body.textContent).not.toContain('confirm shipping and dispatch before paying');
    expect(documentFor('/privacy-policy/').body.textContent).toContain('latest eight submitted search keywords');
  });
  it('creates populated collections, information pages and dedicated policies', () => {
    expect([...pages.keys()]).toEqual([
      '/collections/toys/', '/collections/hair-accessories/', '/bestsellers/', '/featured/', '/collections/', '/style-guide/', '/crochet-gift-guide/',
      ...contentArticles.map(article => article.path), '/search/', '/about/', '/faq/', '/terms-and-conditions/', '/privacy-policy/',
      '/account-deletion/', '/return-policy/', '/bulk-orders/', '/international-quote/', '/artisans/', '/customer-love/', '/from-instagram/',
    ]);
    expect(collectionPath('../Toys / gifts')).toBe('/collections/toys-gifts/');
    expect(collectionPath('玩具')).toBe('/collections/%E7%8E%A9%E5%85%B7/');
    expect(() => buildContentPages([toy, { ...toy, category: 'toys' }], '919205907350')).toThrow('Duplicate collection path');
  });
  it('prerenders account deletion instructions and actionable email links', () => {
    const doc = documentFor('/account-deletion/');
    expect(doc.querySelector('a[href="mailto:hello@luviacreations.com?subject=Luvia%20account%20deletion"]')).toBeTruthy();
    expect(doc.body.textContent).toContain('not an immediate automated deletion');
    expect(documentFor('/privacy-policy/').querySelector('a[href="/account-deletion/"]')).toBeTruthy();
  });

  it('gives every page one H1, unique metadata, canonical and no client-app dependency', () => {
    const titles = new Set();
    for (const [pathname, html] of pages) {
      const doc = new JSDOM(html).window.document;
      expect(doc.querySelectorAll('h1')).toHaveLength(1);
      expect(doc.querySelector('meta[name="description"]')?.getAttribute('content')).toBeTruthy();
      expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`https://luviacreations.com${pathname}`);
      expect(doc.querySelector('meta[property="og:url"]')?.getAttribute('content')).toBe(`https://luviacreations.com${pathname}`);
      titles.add(doc.title);
      expect(doc.querySelector('script[type="module"]')).toBeNull();
      expect(doc.querySelector('a[href="#main"]')).toBeTruthy();
    }
    expect(titles.size).toBe(pages.size);
  });

  it('includes only matching products and a matching ordered structured item list', () => {
    const doc = documentFor('/collections/toys/');
    expect(doc.querySelector('.grid')?.textContent).toContain('Bunny');
    expect(doc.querySelector('.grid')?.textContent).not.toContain('Rose Clip');
    expect(doc.querySelector('img[alt="Bunny"]')?.getAttribute('loading')).toBe('eager');
    expect(doc.querySelector('.product-card .product-photo img[aria-hidden="true"]')).toBeTruthy();
    expect(doc.querySelector('.product-copy h2 a')?.textContent).toBe('Bunny');
    expect(doc.querySelector('a[href="/p/bunny/"]')).toBeTruthy();
    expect(doc.querySelector('a[href="/?category=Toys"]')).toBeNull();
    expect(doc.querySelector('.product-copy a.button[href="/p/bunny/"]')?.textContent).toContain('add to cart');
    expect(doc.querySelector('.product-copy a[aria-label="Share Bunny"]')?.getAttribute('href')).toContain(encodeURIComponent('https://luviacreations.com/p/bunny/'));
    const schema = JSON.parse(doc.querySelector('script[type="application/ld+json"]')!.textContent!);
    expect(schema['@type']).toBe('CollectionPage');
    expect(schema.mainEntity.itemListElement).toEqual([{ '@type': 'ListItem', position: 1, name: 'Bunny', url: 'https://luviacreations.com/p/bunny/' }]);
    expect(doc.body.textContent).toContain('catalogue snapshot');
    expect(documentFor('/collections/hair-accessories/').body.textContent).toContain('Price on request');
  });

  it('renders a photo-led collections hub without long descriptions or duplicate links', () => {
    const doc = documentFor('/collections/');
    const nav = doc.querySelector('nav[aria-label="Explore collections"]');
    expect(nav?.querySelectorAll('.collection-tile')).toHaveLength(2);
    expect(nav?.querySelector('a[href="/collections/toys/"] img')?.getAttribute('src')).toContain('bunny-w480.webp');
    expect(nav?.querySelector('a[href="/collections/toys/"]')?.textContent).toContain('1 product');
    expect(nav?.textContent).not.toContain('Meet the handmade crochet toys');
    expect(nav?.textContent).toContain('Handmade crochet characters and keepsakes.');
    expect(doc.querySelector('a.button[href="/#products"]')?.textContent).toBe('Shop all products');
  });
  it('uses variant prices rather than an obsolete base price', () => {
    const adjusted = { ...toy, price: 100, variants: [{ price: 600 }, { price: 800 }] };
    const html = buildContentPages([adjusted], '919205907350').get('/collections/toys/');
    expect(new JSDOM(html).window.document.querySelector('.card')?.textContent).toContain('From ₹600');
  });

  it('escapes authored content and keeps script JSON safe', () => {
    const malicious = { ...toy, name: '</script><img src=x onerror=alert(1)>', category: '<script>Toys</script>' };
    const html = buildContentPages([malicious], '919205907350').get(collectionPath(malicious.category));
    const doc = new JSDOM(html).window.document;
    expect(doc.querySelector('img[onerror]')).toBeNull();
    expect(doc.querySelectorAll('script')).toHaveLength(1);
    expect(JSON.parse(doc.querySelector('script')!.textContent!).mainEntity.itemListElement[0].name).toBe(malicious.name);
  });

  it('includes factual contact links and accessible FAQs without invented rich-result claims', () => {
    const about = documentFor('/about/');
    expect(about.body.textContent).toContain('Gurugram, Haryana, India');
    expect(about.querySelector('a[href="mailto:orders@luviacreations.com"]')).toBeTruthy();
    expect(about.querySelector('a[href^="https://wa.me/919205907350"]')).toBeTruthy();
    const faq = documentFor('/faq/');
    expect(faq.querySelectorAll('details summary')).toHaveLength(storeContent.questions.length + 1);
    expect(faq.body.textContent).toContain('does not confirm an order');
    expect(faq.body.textContent).toContain('before you pay');
    expect(faq.querySelector('a[href="/return-policy/"]')).toBeTruthy();
    const tracking = faq.getElementById('track-order')!;
    expect(tracking.textContent).toContain('If you ordered as a guest');
    expect(tracking.querySelector('a[href="/?account=orders"]')).toBeTruthy();
    expect(tracking.querySelector('a[href="/about/"]')).toBeTruthy();
    for (const group of storeContent.faqGroups) {
      expect(faq.querySelector(`nav[aria-label="FAQ topics"] a[href="#${group.id}"] .faq-icon[aria-hidden="true"] path`)?.getAttribute('d')).toBe(group.iconPath);
      expect(faq.getElementById(group.id)?.querySelector('h2')?.textContent).toBe(group.title);
    }
    for (const [question, answer] of storeContent.questions) {
      const details = [...faq.querySelectorAll('details')].filter(item => item.querySelector('summary')?.textContent === question);
      expect(details).toHaveLength(1);
      expect(details[0].textContent).toContain(answer);
    }
    for (const html of pages.values()) {
      const doc = new JSDOM(html).window.document;
      for (const link of doc.querySelectorAll('a[href^="/faq/"]')) {
        const destination = new URL(link.getAttribute('href')!, 'https://luviacreations.com');
        if (destination.hash) expect(faq.getElementById(destination.hash.slice(1))).not.toBeNull();
      }
    }
    expect(JSON.parse(faq.querySelector('script')!.textContent!)['@type']).toBe('WebPage');
  });

  it('keeps fallback sitemap and AI discovery links aligned with public information pages', () => {
    const xml = new JSDOM(readFileSync(resolve('public', 'sitemap.xml'), 'utf8'), { contentType: 'text/xml' }).window.document;
    const urls = [...xml.querySelectorAll('url > loc')].map(node => node.textContent);
    const expected = ['/', '/about/', '/collections/', '/bestsellers/', '/featured/', '/faq/', '/bulk-orders/',
      '/international-quote/', '/terms-and-conditions/', '/privacy-policy/', '/return-policy/'];
    expect(new Set(urls).size).toBe(urls.length);
    const llms = readFileSync(resolve('public', 'llms.txt'), 'utf8');
    for (const pathname of expected) {
      expect(urls).toContain(`https://luviacreations.com${pathname}`);
      expect(llms).toContain(`](https://luviacreations.com${pathname})`);
      if (pathname !== '/') expect(pages.has(pathname)).toBe(true);
    }
    for (const url of urls) {
      expect(new URL(url!).search).toBe('');
      expect(new URL(url!).hash).toBe('');
      expect(url).not.toMatch(/\/(?:artisans|search)\/|checkout|account|admin|invite/);
    }
    expect(llms).toContain('https://luviacreations.com/#collaborate');
    expect(llms).not.toContain('https://luviacreations.com/artisans/');
    expect(llms).toContain('gajras, scrunchies, headbands');
    expect(llms).toContain('[packaging FAQ](https://luviacreations.com/faq/#packaging)');
    expect(llms).toContain('https://www.facebook.com/profile.php?id=61596614701476');
  });

  it('adds all public content URLs to the sitemap without indexing query filters', () => {
    const xml = renderContentSitemap([toy, hair], '2026-10-06', pages);
    for (const pathname of pages.keys()) {
      if (pathname === '/search/' || pathname === '/artisans/') expect(xml).not.toContain(`<loc>https://luviacreations.com${pathname}</loc>`);
      else expect(xml).toContain(`<loc>https://luviacreations.com${pathname}</loc>`);
    }
    expect(documentFor('/search/').querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex,follow');
    expect(documentFor('/search/').querySelector('form[role="search"] input[name="q"]')).toBeTruthy();
    const artisans = documentFor('/artisans/');
    expect(artisans.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex,follow');
    expect(artisans.querySelector('meta[name="referrer"]')?.getAttribute('content')).toBe('no-referrer');
    expect(artisans.body.textContent).toContain('private admin invitation');
    expect(artisans.body.textContent).toContain(artisanOnboarding.dispatchTermsTitle);
    for (const paragraph of artisanOnboarding.dispatchTerms) expect(artisans.body.textContent).toContain(paragraph);
    expect(artisans.querySelector('header')).toBeTruthy();
    expect(artisans.querySelector('footer')).toBeTruthy();
    expect(xml).not.toContain('?category=');
    expect(buildContentPages([], '919205907350').has('/collections/toys/')).toBe(false);
  });

  it('adds clean category covers and fallback images only to indexable collection entries', () => {
    const cover = 'https://images.luviacreations.com/products/admin/look.webp';
    const categories = [
      { name: 'Toys', priority: 1, coverImage: cover },
      { name: 'Festive', priority: 2, isSeasonal: true, productIds: [toy.id], coverImage: cover },
      { name: 'Empty', priority: 3, coverImage: cover },
    ];
    const generated = buildContentPages([toy, hair], '919205907350', categories);
    const xml = renderContentSitemap([toy, hair], '2026-10-18', generated, categories);
    const doc = new JSDOM(xml, { contentType: 'text/xml' }).window.document;
    const entries = [...doc.getElementsByTagName('url')];
    for (const pathname of ['/collections/toys/', '/collections/festive/']) {
      const entry = entries.find(node => node.querySelector('loc')?.textContent === `https://luviacreations.com${pathname}`)!;
      expect(entry.getElementsByTagNameNS('http://www.google.com/schemas/sitemap-image/1.1', 'loc')[0].textContent).toContain('look');
    }
    expect(xml).not.toContain('/collections/empty/');
    expect(xml).not.toContain('hotspot');
    const fallback = renderContentSitemap([toy], '2026-10-18', buildContentPages([toy], '919205907350'));
    const entry = fallback.split('<url>').find(node => node.includes('<loc>https://luviacreations.com/collections/toys/</loc>'))!;
    expect(entry).toContain('bunny');
    expect(entry).toContain('<image:image>');
  });

  it('generates the dedicated Instagram page and includes it in the public sitemap', () => {
    const pages = buildContentPages([], '919205907350');
    const html = pages.get('/from-instagram/');
    expect(html).toContain('<title>Crochet Gifts &amp; Accessories from Instagram | Luvia Creations</title>');
    expect(html).toContain('https://www.instagram.com/luvia.craftedwithlove/');
    expect(renderContentSitemap([], '2026-10-18', pages)).toContain('https://luviacreations.com/from-instagram/');
    expect(readFileSync(resolve('public', 'sitemap.xml'), 'utf8')).toContain('https://luviacreations.com/from-instagram/');
    expect(renderLlms(readFileSync(resolve('public', 'llms.txt'), 'utf8'), [], undefined, [], discoveryPageLinks(pages)))
      .toContain('- [Crochet Gifts & Accessories from Instagram](https://luviacreations.com/from-instagram/)');
    expect(html).not.toContain('name="robots" content="noindex');
  });

  it('creates new admin categories including empty ones and removes deleted category pages on rebuild', () => {
    const next = buildContentPages([], '919205907350', [{ name: 'New Gifts', priority: 1 }]);
    expect(next.has('/collections/new-gifts/')).toBe(true);
    expect(next.has('/collections/toys/')).toBe(false);
    expect(new JSDOM(next.get('/collections/new-gifts/')).window.document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex,follow');
    expect(renderContentSitemap([], '2026-10-06', next)).not.toContain('/collections/new-gifts/');
    expect(new JSDOM(next.get('/collections/')).window.document.querySelector('a[href="/collections/new-gifts/"]')).toBeNull();
    const published = buildContentPages([{ ...toy, category: 'New Gifts' }], '919205907350', [{ name: 'New Gifts', priority: 1 }]);
    expect(new JSDOM(published.get('/collections/')).window.document.querySelector('a[href="/collections/new-gifts/"]')).toBeTruthy();
  });
});
