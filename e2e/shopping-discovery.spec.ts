import { expect, test, type Locator } from '@playwright/test';
import { installMockSupabase } from './mockSupabase';

async function contrastAgainst(element: Locator, background: [number, number, number]) {
  return element.evaluate((node, backgroundColor) => {
    const components = getComputedStyle(node).color.match(/[\d.]+/g)?.map(Number) ?? [];
    const alpha = components[3] ?? 1;
    const foreground = backgroundColor.map((channel, index) => components[index] * alpha + channel * (1 - alpha));
    const luminance = (channels: number[]) => channels.reduce((sum, channel, index) => {
      const value = channel / 255;
      return sum + (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][index];
    }, 0);
    const light = luminance(backgroundColor);
    const dark = luminance(foreground);
    return (Math.max(light, dark) + 0.05) / (Math.min(light, dark) + 0.05);
  }, background);
}

test('homepage campaign labels and product variants have readable contrast', async ({ page }) => {
  await installMockSupabase(page);
  await page.goto('/');
  const tiles = page.getByRole('region', { name: 'Explore gifting and customisation' });
  for (const [label, background] of [
    ['Gifting', [248, 220, 210]],
    ['Corporate', [246, 231, 181]],
    ['Personal', [223, 232, 210]],
  ] as const) {
    expect(await contrastAgainst(tiles.getByText(label, { exact: true }), [...background])).toBeGreaterThanOrEqual(4.5);
  }
  const product = page.getByRole('article', { name: 'Product: Rose Charm' });
  await expect(product.getByText('Variant: Rose Pink')).toBeVisible();
  expect(await contrastAgainst(product.getByText('Variant: Rose Pink'), [253, 237, 201])).toBeGreaterThanOrEqual(4.5);
});

test.describe('mobile collection loading', () => {
test.use({ serviceWorkers: 'block' });

test('mobile collection navigation keeps the homepage visible while the page code loads', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Mobile navigation');
  await installMockSupabase(page);
  let releaseChunk!: () => void;
  const chunkReady = new Promise<void>(resolve => { releaseChunk = resolve; });
  let chunkRequested!: () => void;
  const chunkStarted = new Promise<void>(resolve => { chunkRequested = resolve; });
  await page.route('**/assets/StorePages-*.js', async route => {
    chunkRequested();
    await chunkReady;
    await route.continue();
  });
  try {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    const collections = page.getByRole('navigation', { name: 'Explore collections' });
    await collections.getByRole('link', { name: 'Charms', exact: true }).click();
    await chunkStarted;
    await expect(page.getByRole('status').filter({ hasText: 'Opening collection' })).toBeVisible();
    await expect(collections).toBeVisible();
    await expect(page.getByText('Loading page…')).toHaveCount(0);
    await expect(page).toHaveURL('/');
    await collections.getByRole('link', { name: 'Home Decor', exact: true }).click();
    releaseChunk();
    await expect(page).toHaveURL(/\/collections\/home-decor\/$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Handmade Home Decor' })).toBeVisible();
    await expect(page).toHaveTitle(/Handmade Home Decor/);
    await page.goBack();
    await expect(page).toHaveURL('/');
    await expect(collections).toBeVisible();
    await collections.getByRole('link', { name: 'Charms', exact: true }).click();
    await expect(page).toHaveURL(/\/collections\/charms\/$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Handmade Charms' })).toBeVisible();
  } finally {
    releaseChunk();
  }
});

test('opening an account cancels a pending mobile collection navigation', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Mobile navigation');
  await installMockSupabase(page);
  let releaseChunk!: () => void;
  const chunkReady = new Promise<void>(resolve => { releaseChunk = resolve; });
  let chunkRequested!: () => void;
  const chunkStarted = new Promise<void>(resolve => { chunkRequested = resolve; });
  await page.route('**/assets/StorePages-*.js', async route => {
    chunkRequested();
    await chunkReady;
    await route.continue();
  });
  try {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await page.getByRole('navigation', { name: 'Explore collections' }).getByRole('link', { name: 'Charms', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Opening collection' })).toBeVisible();
    await chunkStarted;
    await page.getByRole('button', { name: 'Sign in or create account' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Opening collection' })).toHaveCount(0);
    const response = page.waitForResponse(/\/assets\/StorePages-[^/]+\.js/);
    releaseChunk();
    await response;
    await page.waitForTimeout(500);
    await expect(page).toHaveURL('/');
    await expect(page.getByRole('dialog')).toBeVisible();
  } finally {
    releaseChunk();
  }
});
});

test('makes the Google review link accessible without showing a store rating', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 800 });
  await installMockSupabase(page);
  await page.route('**/rest/v1/rpc/list_customer_love', route => route.fulfill({ json: [{
    id: 'story-1', display_name: 'Customer', quote: 'Beautiful handmade gifts.', product_ids: [],
    has_image: false, image_url: null, image_alt: '', featured: true, sort_order: 0,
  }] }));
  await page.goto('/');
  await expect(page.locator('a[aria-label^="Luvia store rating:"]')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Customer Love' })).toBeVisible();
  const reviewLink = page.getByRole('contentinfo').getByRole('link', { name: 'Review us on Google' });
  await expect(reviewLink).toBeVisible();
  await expect(reviewLink).toHaveAttribute('href', 'https://g.page/r/CX1zdj6bLPIAEAE/review');
  await expect(reviewLink).toHaveAttribute('target', '_blank');
  await expect(reviewLink.locator('img')).toBeVisible();
  await expect(reviewLink.locator('img')).toHaveAttribute('src', '/images/google-g-192.png');
  if (isMobile) {
    const imageBox = await reviewLink.locator('img').boundingBox();
    const messageBox = await reviewLink.getByText('Luvia Creations would love your feedback.').boundingBox();
    expect(imageBox).not.toBeNull();
    expect(messageBox).not.toBeNull();
    expect(imageBox!.x + imageBox!.width).toBeLessThan(messageBox!.x);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  }
  await page.getByRole('button', { name: 'Open navigation' }).click();
  const menuReviewLink = page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Review us on Google' });
  await expect(menuReviewLink).toBeVisible();
  await expect(menuReviewLink).toHaveAttribute('href', 'https://g.page/r/CX1zdj6bLPIAEAE/review');
  await expect(menuReviewLink.locator('img')).toBeVisible();
  await page.goto('/p/rose-charm/');
  await expect(page.locator('a[aria-label^="Luvia store rating:"]')).toHaveCount(0);
  await page.goto('/customer-love/');
  await expect(page.locator('a[aria-label^="Luvia store rating:"]')).toHaveCount(0);
});

test('homepage uses saved responsive Instagram images without losing the live post link', async ({ page }) => {
  await installMockSupabase(page);
  const timestamp = new Date().toISOString();
  const post = { id: '123', permalink: 'https://www.instagram.com/p/example/', caption: 'Crochet flowers',
    mediaType: 'IMAGE', timestamp, previewUrl: 'https://scontent.cdninstagram.com/example.jpg' };
  const feed = { username: 'luvia', posts: [post], fetchedAt: timestamp, stale: false };
  const saved = { ...feed, posts: [{ ...post, previewUrl: '/instagram-snapshot/123.webp' }] };
  await page.route('http://127.0.0.1:4187/', async route => {
    const response = await route.fetch();
    const html = (await response.text()).replace('</head>', `<script id="instagram-snapshot" type="application/json">${JSON.stringify(saved)}</script></head>`);
    await route.fulfill({ response, body: html });
  });
  await page.route('**/functions/v1/instagram-feed', route => route.fulfill({ json: feed }));
  await page.route('**/instagram-snapshot/*.webp', route =>
    route.fulfill({ path: 'public/images/google-g-192.png', contentType: 'image/png' }));
  await page.goto('/');
  const carousel = page.getByRole('region', { name: 'From Instagram' });
  await expect(carousel.getByText('@luvia')).toBeVisible();
  expect(await contrastAgainst(carousel.getByText('@luvia'), [255, 255, 255])).toBeGreaterThanOrEqual(4.5);
  const link = carousel.getByRole('link', { name: /View photo from @luvia on Instagram/ }).first();
  const image = link.locator('img');
  await expect(image).toHaveAttribute('src', '/instagram-snapshot/123.webp');
  await expect(image).toHaveAttribute('srcset', '/instagram-snapshot/123-w480.webp 480w, /instagram-snapshot/123.webp 960w');
  await expect(link).toHaveAttribute('href', post.permalink);
  await image.scrollIntoViewIfNeeded();
  await expect.poll(() => image.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
});

test('curated Instagram reel keeps its product link when the live feed is unmatched', async ({ page }) => {
  const state = await installMockSupabase(page);
  const product = state.products[0];
  product.id = '1012411c-0ac7-434c-a020-095b79b93c11';
  product.name = 'Crochet Muffler';
  for (const variant of product.product_variants) variant.product_id = product.id;
  const timestamp = new Date().toISOString();
  await page.route('**/functions/v1/instagram-feed', route => route.fulfill({ json: {
    username: 'luvia', fetchedAt: timestamp, stale: false,
    posts: [{ id: '18098446496682883', permalink: 'https://www.instagram.com/reel/Dgc2tdqSP-m/',
      previewUrl: 'https://scontent.cdninstagram.com/example.jpg', caption: 'Handmade scarf',
      mediaType: 'VIDEO', timestamp, productId: null, productMatchStatus: 'unmatched' }],
  } }));

  await page.goto('/');
  const carousel = page.getByRole('region', { name: 'From Instagram' });
  await expect(carousel.getByRole('link', { name: 'Shop this · ₹349' })).toHaveAttribute('href', /\/p\/crochet-muffler\//);
  await page.goto('/from-instagram/');
  const gallery = page.getByRole('region', { name: 'Instagram post gallery' });
  await expect(gallery.getByRole('link', { name: 'Shop Crochet Muffler · ₹349' })).toHaveAttribute('href', /\/p\/crochet-muffler\//);
});

test('caches versioned fonts for repeat visits', async ({ page, context }) => {
  await installMockSupabase(page);
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await expect.poll(() => page.evaluate(() =>
    performance.getEntriesByType('resource').some(entry => /\/assets\/[^/]+-[A-Za-z0-9_-]{8}\.woff2$/.test(entry.name)))).toBe(true);
  const font = await page.evaluate(() =>
    performance.getEntriesByType('resource').find(entry => /\/assets\/[^/]+-[A-Za-z0-9_-]{8}\.woff2$/.test(entry.name))!.name);
  await page.evaluate(url => fetch(url, { cache: 'no-store' }), font);
  await expect.poll(() => page.evaluate(async url => Boolean(await (await caches.open('versioned-assets')).match(url)), font)).toBe(true);
  try {
    await context.setOffline(true);
    expect(await page.evaluate(async url => (await fetch(url, { cache: 'no-store' })).ok, font)).toBe(true);
  } finally {
    await context.setOffline(false);
  }
});

test('homepage initially shows eight products and can reveal the rest', async ({ page, isMobile }) => {
  const state = await installMockSupabase(page);
  const sample = state.products[0];
  state.products = Array.from({ length: 12 }, (_, index) => {
    const id = `home-item-${index + 1}`;
    return {
      ...sample, id, name: `Home test item ${index + 1}`, sort_order: index, featured: false,
      product_variants: sample.product_variants.map(variant => ({ ...variant, id: `${id}-variant`, product_id: id })),
    };
  });
  await page.goto('/');
  const cards = page.locator('article[aria-label^="Product: Home test item"]');
  await expect(cards).toHaveCount(12);
  await expect(cards.first().getByRole('img', { name: 'Home test item 1' })).toHaveAttribute('loading', 'lazy');
  await expect(cards.first().getByRole('img', { name: 'Home test item 1' })).not.toHaveAttribute('fetchpriority', 'high');
  await expect(cards.filter({ visible: true })).toHaveCount(8);
  await expect(page.getByText('Showing 8 of 12 products')).toBeVisible();
  expect(await contrastAgainst(page.getByText('Showing 8 of 12 products'), [255, 250, 240])).toBeGreaterThanOrEqual(4.5);
  await page.getByRole('button', { name: 'View all 12 products' }).click();
  await expect(cards.filter({ visible: true })).toHaveCount(12);
  await page.getByRole('button', { name: 'Show fewer products' }).click();
  await expect(cards.filter({ visible: true })).toHaveCount(8);
  if (!isMobile) {
    const browseLinks = page.getByRole('link', { name: 'Browse collections' });
    await expect(browseLinks).toHaveCount(2);
    await expect(browseLinks.first()).toHaveAttribute('href', '/collections/');
    await expect(browseLinks.last()).toBeVisible();
    await expect(browseLinks.last()).toHaveAttribute('href', '/collections/');
    await page.getByLabel('Search crochet items').fill('Home test item 12');
    await expect(cards.filter({ visible: true })).toHaveCount(1);
    await expect(page.getByRole('article', { name: 'Product: Home test item 12' })).toBeVisible();
    await expect(page.getByRole('article', { name: 'Product: Home test item 12' }).getByRole('img', { name: 'Home test item 12' }))
      .toHaveAttribute('fetchpriority', 'high');
    await expect(page.getByRole('button', { name: /View all 12 products/ })).toHaveCount(0);
  }
});

test('desktop collection shortcuts stay available and product strips show four cards', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Desktop layout');
  const state = await installMockSupabase(page);
  const sample = state.products[0];
  state.products = Array.from({ length: 6 }, (_, index) => {
    const id = `strip-item-${index}`;
    return {
      ...sample, id, name: `Strip item ${index}`, category: index === 0 ? 'Toys' : 'Charms',
      featured: true, sort_order: index,
      product_variants: sample.product_variants.map(variant => ({
        ...variant, id: `${id}-variant`, product_id: id, in_stock: true, available_quantity: 2,
      })),
    };
  });
  state.categories = ['Toys', 'Charms'];
  await page.route('**/rest/v1/rpc/get_catalogue_bestsellers', route =>
    route.fulfill({ json: state.products.map(product => ({ product_id: product.id })) }));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const quickLinks = page.getByRole('navigation', { name: 'Quick collection links' });
  await expect(quickLinks.getByRole('link', { name: 'Toys' })).toHaveAttribute('href', '/collections/toys/');
  await expect(quickLinks.getByRole('link', { name: 'All collections' })).toHaveAttribute('href', '/collections/');
  for (const name of ['Bestsellers', 'Featured products']) {
    const track = page.getByRole('region', { name, exact: true }).getByRole('group', { name });
    const geometry = await track.evaluate(element => ({
      width: element.clientWidth,
      item: element.firstElementChild!.getBoundingClientRect().width,
      gap: parseFloat(getComputedStyle(element).columnGap),
    }));
    expect(Math.abs(geometry.item * 4 + geometry.gap * 3 - geometry.width)).toBeLessThan(2);
    await expect(page.getByRole('region', { name, exact: true }).getByRole('button', { name: /^Next / })).toBeVisible();
  }
  await page.getByRole('heading', { name: 'Shop the Collection' }).scrollIntoViewIfNeeded();
  await expect.poll(async () => (await quickLinks.boundingBox())?.y).toBe(0);
  const bar = await quickLinks.boundingBox();
  const search = await page.getByRole('searchbox', { name: 'Search crochet items' }).boundingBox();
  expect(search!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height);
  await quickLinks.getByRole('link', { name: 'Toys' }).click();
  await expect(page).toHaveURL(/\/collections\/toys\/$/);
});

test('desktop collection shortcuts put overflow in an accessible More menu', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Desktop layout');
  const state = await installMockSupabase(page);
  const sample = state.products[0];
  const names = ['Bags', 'Decor', 'Anklets', 'Hair Accessories', 'Brooches', 'Charms & Keychains',
    'Toys', 'Wearables', 'Curtain Ties', 'Flowers', 'Gifts', 'Keepsakes', 'Winter Special'];
  state.products = names.map((category, index) => {
    const id = `category-item-${index}`;
    return { ...sample, id, name: `Category item ${index}`, category, featured: false,
      product_variants: sample.product_variants.map(variant => ({ ...variant, id: `${id}-variant`, product_id: id })) };
  });
  state.categories = names;
  state.categorySettings = Object.fromEntries(names.map((name, index) => [name, {
    priority: index, ...(name === 'Winter Special' ? { isSeasonal: true, productIds: ['category-item-12'] } : {}),
  }]));
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  const nav = page.getByRole('navigation', { name: 'Quick collection links' });
  const more = nav.getByLabel('More collections');
  await expect(more).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Winter Special' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'All collections' })).toBeVisible();
  const barLinks = nav.locator(':scope > div > div > a');
  expect(await barLinks.count()).toBeLessThanOrEqual(8);
  const fits = await nav.evaluate(element => {
    const area = element.querySelector<HTMLElement>(':scope > div > div')!;
    const right = area.getBoundingClientRect().right;
    return [...area.children].every(child => child.getBoundingClientRect().right <= right + 1);
  });
  expect(fits).toBe(true);
  await more.click();
  await expect(nav.getByRole('link', { name: 'Keepsakes' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(nav.getByRole('link', { name: 'Keepsakes' })).toBeHidden();
  await expect(more).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 768 });
  await expect.poll(() => barLinks.count()).toBe(8);
  await more.click();
  await nav.getByRole('link', { name: 'Keepsakes' }).click();
  await expect(page).toHaveURL(/\/collections\/keepsakes\/$/);
});

test('spotlight carousel works on mobile and uses a square desktop image', async ({ page }) => {
  const state = await installMockSupabase(page);
  Object.assign(state.products[2], {
    dimensions: '73 by 3 inches', materials: 'Premium Acrylic Yarn with a Soft Handmade Finish',
  });
  state.products[2].product_variants[0].product_variant_images.push({
    id: 'heart-angle', variant_id: 'variant-4', image_path: 'seed/heart-angle.jpg',
    image_url: '/images/favicon-96.png', sort_order: 0,
  });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  const spotlight = page.getByRole('region', { name: 'Latest from Luvia' });
  const mobile = spotlight.locator('[data-spotlight-mobile]');
  await expect(mobile).toBeVisible();
  await expect(mobile.getByText('Handmade', { exact: true })).toBeVisible();
  const tags = mobile.getByRole('list', { name: 'Product details' }).locator('li');
  await expect(tags).toHaveCount(3);
  await expect(mobile.getByText('73 by 3 inches')).toBeVisible();
  const tagLayout = await tags.evaluateAll(items => {
    const list = items[0].parentElement!;
    const bounds = list.getBoundingClientRect();
    return {
      rows: new Set(items.map(item => item.getBoundingClientRect().top)).size,
      fits: list.scrollWidth <= list.clientWidth && items.every(item => {
        const tag = item.getBoundingClientRect();
        return tag.left >= bounds.left && tag.right <= bounds.right;
      }),
    };
  });
  expect(tagLayout.rows).toBeGreaterThan(1);
  expect(tagLayout.fits).toBe(true);
  const mobileExplore = mobile.getByRole('link', { name: 'Explore this piece' });
  await expect(mobileExplore).toBeVisible();
  const mobileButtonColor = await mobileExplore.evaluate(element => getComputedStyle(element).backgroundColor);
  const mobileCart = mobile.getByRole('button', { name: 'Add to cart — New Heart Charm' });
  const cartBox = await mobileCart.boundingBox();
  const exploreBox = await mobileExplore.boundingBox();
  expect(cartBox).not.toBeNull();
  expect(exploreBox).not.toBeNull();
  expect(cartBox!.x).toBeGreaterThanOrEqual(exploreBox!.x + exploreBox!.width);
  expect(Math.abs(cartBox!.y - exploreBox!.y)).toBeLessThan(1);
  expect(Math.abs(cartBox!.width - exploreBox!.width)).toBeLessThan(1);
  const cartColor = await mobileCart.evaluate(element => getComputedStyle(element).backgroundColor);
  expect(cartColor).not.toBe(mobileButtonColor);
  await mobileCart.click();
  await expect(page.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('button', { name: 'Open cart with 1 item' })).toBeVisible();
  const mobileImage = mobile.getByRole('img', { name: 'New Heart Charm' });
  const previous = mobile.getByRole('button', { name: 'Previous spotlight photo' });
  const next = mobile.getByRole('button', { name: 'Next spotlight photo' });
  const mobileBox = await mobileImage.boundingBox();
  expect(mobileBox).not.toBeNull();
  expect(mobileBox!.width).toBeGreaterThan(300);
  expect(Math.abs(mobileBox!.width - mobileBox!.height)).toBeLessThan(1);
  const controlsBox = await next.locator('..').boundingBox();
  expect(controlsBox).not.toBeNull();
  expect(controlsBox!.x).toBeGreaterThanOrEqual(mobileBox!.x);
  expect(controlsBox!.y).toBeGreaterThanOrEqual(mobileBox!.y + mobileBox!.height);
  const initialImage = await mobileImage.getAttribute('src');
  await expect(mobile.getByLabel('Photo 1 of 2')).toBeVisible();
  await mobileImage.scrollIntoViewIfNeeded();
  await expect.poll(() => mobileImage.getAttribute('src'), { timeout: 8000 }).not.toBe(initialImage);
  const secondImage = await mobileImage.getAttribute('src');
  await expect(mobile.getByLabel('Photo 2 of 2')).toBeVisible();
  await previous.click();
  await expect(mobileImage).toHaveAttribute('src', initialImage!);
  await next.click();
  await expect(mobileImage).toHaveAttribute('src', secondImage!);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.mouse.move(0, 0);
  await expect(mobile).toBeHidden();
  const desktop = spotlight.locator('[data-spotlight-desktop]');
  await expect(desktop).toBeVisible();
  const image = desktop.getByRole('img', { name: 'New Heart Charm' });
  const box = await image.boundingBox();
  expect(box).not.toBeNull();
  expect(Math.abs(box!.width - box!.height)).toBeLessThan(1);
  await expect(desktop.getByRole('link', { name: 'Explore this piece' })).toBeVisible();
  await expect(desktop.getByText('Handmade', { exact: true })).toBeVisible();
  await expect(desktop.getByRole('link', { name: 'Explore this piece' })).toHaveCSS('background-color', mobileButtonColor);
  await expect(desktop.getByRole('button', { name: /Add to cart/ })).toBeVisible();
  await desktop.scrollIntoViewIfNeeded();
  const firstDesktopImage = await image.getAttribute('src');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect.poll(() => image.getAttribute('src'), { timeout: 8000 }).not.toBe(firstDesktopImage);
});

test('spotlight keeps many photos compact and shows the variant price range', async ({ page }) => {
  const state = await installMockSupabase(page);
  const product = state.products[2];
  product.show_price = true;
  product.price = 250;
  const variant = product.product_variants[0];
  variant.price = 300;
  variant.product_variant_images = Array.from({ length: 10 }, (_, index) => ({
    id: `angle-${index}`, variant_id: variant.id, image_path: `seed/angle-${index}.jpg`,
    image_url: `/images/favicon-96.png?photo=${index}`, sort_order: index,
  }));
  product.product_variants.push({ ...variant, id: 'variant-price-2', name: 'Large', price: 600, product_variant_images: [] });
  await page.setViewportSize({ width: 320, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const spotlight = page.getByRole('region', { name: 'Latest from Luvia' });
  const mobile = spotlight.locator('[data-spotlight-mobile]');
  await expect(mobile.getByText('₹300–₹600')).toBeVisible();
  await expect(mobile.getByLabel('Photo 1 of 11')).toBeVisible();
  const controls = mobile.getByRole('group', { name: 'New Heart Charm photos' });
  const box = await controls.boundingBox();
  const image = await mobile.getByRole('img', { name: 'New Heart Charm' }).boundingBox();
  expect(box).not.toBeNull();
  expect(image).not.toBeNull();
  expect(box!.y).toBeGreaterThanOrEqual(image!.y + image!.height);
  expect(box!.height).toBeLessThanOrEqual(48);
  expect(box!.width).toBeLessThan(160);
  await mobile.getByRole('button', { name: 'Next spotlight photo' }).click();
  await expect(mobile.getByLabel('Photo 2 of 11')).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(spotlight.locator('[data-spotlight-desktop]').getByText('₹300–₹600')).toBeVisible();
});

test('admin can choose and customize the homepage spotlight', async ({ page, isMobile }) => {
  const state = await installMockSupabase(page);
  await page.goto('/#admin');
  await page.getByLabel('Email', { exact: true }).fill('admin@luvia.test');
  await page.getByLabel('Password', { exact: true }).fill('test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Manage catalogue' })).toBeVisible();
  if (isMobile) await page.getByLabel('Jump to admin section').selectOption({ label: 'Settings' });
  else await page.getByRole('navigation', { name: 'Admin workspace' }).getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Homepage spotlight' }).click();
  await page.getByLabel('Spotlight product').selectOption({ label: 'Rose Charm' });
  await page.getByLabel('Main heading').fill('Seasonal favourite');
  await page.getByLabel('Spotlight description').fill('A carefully chosen handmade gift.');
  await page.getByLabel('Product link text').fill('View the gift');
  await page.getByRole('button', { name: 'Save spotlight' }).click();
  await expect(page.getByRole('status')).toContainText('Spotlight settings saved');
  expect(state.spotlight.product_id).toBe('product-1');
  await page.goto('/');
  const spotlight = page.getByRole('region', { name: 'Seasonal favourite' });
  await expect(spotlight).toBeVisible();
  const layout = spotlight.locator(isMobile ? '[data-spotlight-mobile]' : '[data-spotlight-desktop]');
  await expect(layout.getByRole('heading', { name: 'Rose Charm' })).toBeVisible();
  await expect(layout.getByText('A carefully chosen handmade gift.')).toBeVisible();
  await expect(layout.getByRole('link', { name: 'View the gift' })).toBeVisible();
});

test('admin can review and adjust inventory in the Products workspace', async ({ page, isMobile }) => {
  const state = await installMockSupabase(page);
  state.products[1].published = false;
  await page.route('**/rest/v1/rpc/update_variant_inventory', async route => {
    const request = route.request().postDataJSON() as {
      target_variant_id: string; expected_quantity: number; expected_in_stock: boolean; new_quantity: number;
    };
    const variant = state.products.flatMap(product => product.product_variants).find(item => item.id === request.target_variant_id);
    if (!variant || variant.available_quantity !== request.expected_quantity || variant.in_stock !== request.expected_in_stock) {
      await route.fulfill({ status: 409, json: { message: 'Stock changed. Reload the latest inventory.' } });
      return;
    }
    variant.in_stock = request.new_quantity > 0 && (variant.in_stock || variant.available_quantity === 0);
    variant.available_quantity = request.new_quantity;
    await route.fulfill({ json: null });
  });
  if (isMobile) await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/#admin');
  await page.getByLabel('Email', { exact: true }).fill('admin@luvia.test');
  await page.getByLabel('Password', { exact: true }).fill('test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Manage catalogue' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Product tools' }).getByRole('button', { name: 'Inventory' }).click();
  const inventory = page.getByRole('region', { name: 'Inventory', exact: true });
  await expect(inventory.getByText('Hidden from shop')).toBeVisible();
  const stockTotals = async () => (await inventory.locator('details > summary').allTextContents())
    .map(text => Number(text.match(/(\d+) in stock/)?.[1]));
  expect(await stockTotals()).toEqual([3, 1, 0]);
  await inventory.getByText('Rose Charm', { exact: true }).click();
  const quantity = inventory.getByLabel('Quantity for Rose Charm - Rose Pink');
  await expect(quantity).toHaveValue('3');
  await inventory.getByRole('button', { name: 'Increase Rose Charm - Rose Pink' }).click();
  await inventory.getByLabel('Sort by stock').selectOption('low');
  expect(await stockTotals()).toEqual([0, 1, 3]);
  await expect(quantity).toHaveValue('4');
  await quantity.locator('..').getByRole('button', { name: 'Save' }).click();
  await expect(inventory.getByText('Inventory saved.')).toBeVisible();
  expect(state.products[0].product_variants[0].available_quantity).toBe(4);
  await expect(quantity.locator('../..').getByText('In stock', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(isMobile ? 320 : 1280);
});

test('admin can save a private hamper draft', async ({ page, isMobile }) => {
  await installMockSupabase(page);
  let saved: { name: string; items: { variantId: string; quantity: number }[] } | null = null;
  await page.route('**/rest/v1/hamper_drafts?*', route => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/rpc/save_hamper_draft', async route => {
    const body = route.request().postDataJSON() as {
      p_name: string; p_description: string; p_packaging_label: string;
      p_packaging_price: number; p_discount_percent: number; p_items: { variantId: string; quantity: number }[];
      p_pricing: Record<string, number | null>;
    };
    saved = { name: body.p_name, items: body.p_items };
    await route.fulfill({ json: {
      id: 'draft-1', revision: 1, name: body.p_name, description: body.p_description,
      packaging_label: body.p_packaging_label, packaging_price: body.p_packaging_price,
      discount_percent: body.p_discount_percent, items: body.p_items, pricing: body.p_pricing,
    } });
  });
  if (isMobile) await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/#admin');
  await page.getByLabel('Email', { exact: true }).fill('admin@luvia.test');
  await page.getByLabel('Password', { exact: true }).fill('test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Manage catalogue' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Product tools' }).getByRole('button', { name: 'Hampers' }).click();
  const editor = page.getByRole('region', { name: 'Hamper drafts' });
  await editor.getByLabel('Hamper name').fill('Birthday box');
  await editor.getByLabel('Packaging', { exact: true }).fill('Gift box');
  await editor.getByLabel('Add a product variant').selectOption({ label: 'Rose Charm — Rose Pink' });
  await expect(editor.locator('img')).toHaveAttribute('src', /seed\/mock\.png/);
  await editor.getByRole('button', { name: 'Add variant' }).click();
  await expect(editor.locator('img')).toBeVisible();
  await editor.getByLabel('Packaging price (₹)').fill('40');
  await editor.getByLabel('Item discount (%)').fill('5');
  await editor.getByLabel('Total labour cost (₹)').fill('80');
  await editor.getByLabel('Total material cost (₹)').fill('40');
  await editor.getByLabel('Packaging cost (₹)').fill('20');
  await editor.getByLabel('Shipping cost (₹)').fill('100');
  await expect(editor.getByRole('region', { name: 'Hamper profit estimate' })).toContainText('Estimated margin');
  const estimate = editor.getByRole('region', { name: 'Hamper price estimate' });
  await expect(estimate).toContainText('₹349');
  await expect(estimate).toContainText('−₹17');
  await expect(estimate).toContainText('₹372');
  await editor.getByRole('button', { name: 'Save draft' }).click();
  await expect(editor.getByRole('status')).toContainText('not visible to customers');
  expect(saved).toEqual({ name: 'Birthday box', items: [{ variantId: 'variant-1', quantity: 1 }] });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(isMobile ? 320 : 1280);
});

test('hamper items keep aligned controls for different product name lengths', async ({ page, isMobile }) => {
  const state = await installMockSupabase(page);
  const sample = state.products[0];
  const names = ['Bunny Toy', 'Handmade Crochet Lotus Flower Decoration', 'Crochet Muffler'];
  const variants = ['Pink', 'A Very Long Floral Variant Name', 'Burgundy Mesh Muffler'];
  state.products = names.map((name, index) => {
    const id = `layout-product-${index}`;
    return {
      ...sample, id, name, product_variants: [{
        ...sample.product_variants[0], id: `layout-variant-${index}`, product_id: id, name: variants[index],
      }],
    };
  });
  await page.route('**/rest/v1/hamper_drafts?*', route => route.fulfill({ json: [{
    id: 'layout-draft', revision: 1, name: 'Layout test', description: '', packaging_label: '',
    packaging_price: 0, discount_percent: 0,
    pricing: { labourCost: null, materialCost: null, packagingCost: null, shippingCost: 150, gstPercent: 5,
      gatewayFeePercent: 2.5, gatewayFeeGstPercent: 18, marketingPercent: 15, returnsReservePercent: 4, overheadPercent: 5 },
    items: names.map((_, index) => ({ variantId: `layout-variant-${index}`, quantity: 1 })),
  }] }));
  if (isMobile) await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/#admin');
  await page.getByLabel('Email', { exact: true }).fill('admin@luvia.test');
  await page.getByLabel('Password', { exact: true }).fill('test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('navigation', { name: 'Product tools' }).getByRole('button', { name: 'Hampers' }).click();
  const editor = page.getByRole('region', { name: 'Hamper drafts' });
  await editor.getByLabel('Choose a draft').selectOption({ label: 'Layout test' });
  const quantities = names.map((name, index) => editor.getByLabel(`Quantity for ${name} — ${variants[index]}`));
  const removes = names.map((name, index) => editor.getByRole('button', { name: `Remove ${name} — ${variants[index]}` }));
  const quantityBoxes = await Promise.all(quantities.map(input => input.boundingBox()));
  const removeBoxes = await Promise.all(removes.map(button => button.boundingBox()));
  for (let index = 0; index < names.length; index++) {
    expect(quantityBoxes[index]).not.toBeNull();
    expect(removeBoxes[index]).not.toBeNull();
    expect(Math.abs(quantityBoxes[index]!.x - quantityBoxes[0]!.x)).toBeLessThan(1);
    expect(Math.abs(removeBoxes[index]!.x - removeBoxes[0]!.x)).toBeLessThan(1);
    expect(quantityBoxes[index]!.x + quantityBoxes[index]!.width).toBeLessThanOrEqual(removeBoxes[index]!.x);
    if (isMobile) {
      const image = await quantities[index].locator('..').locator('..').locator('img').boundingBox();
      expect(image).not.toBeNull();
      expect(image!.y + image!.height).toBeLessThanOrEqual(quantityBoxes[index]!.y);
    }
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(isMobile ? 320 : 1280);
  await quantities[1].fill('2');
  await removes[2].click();
  await expect(quantities[1]).toHaveValue('2');
  await expect(quantities[2]).toHaveCount(0);
});

test('Instagram gallery opens posts separately from visible product links', async ({ page }) => {
  const state = await installMockSupabase(page);
  const product = state.products[0];
  product.name = 'Handmade Crochet Rose Charm for Bags and Keys';
  const timestamp = new Date().toISOString();
  await page.route('**/functions/v1/instagram-feed', route => route.fulfill({ json: {
    username: 'luvia', fetchedAt: timestamp, stale: false,
    posts: [
      { id: '123', permalink: 'https://www.instagram.com/reel/gallery-video/',
        previewUrl: 'https://scontent.cdninstagram.com/video.jpg', caption: 'Handmade crochet flowers for thoughtful gifts and special celebrations with friends and family.', mediaType: 'VIDEO', timestamp, productId: product.id },
      { id: '456', permalink: 'https://www.instagram.com/p/gallery-photo/',
        previewUrl: 'https://scontent.cdninstagram.com/photo.jpg', caption: 'Another favourite', mediaType: 'IMAGE', timestamp },
      { id: '789', permalink: 'https://www.instagram.com/p/gallery-third/',
        previewUrl: 'https://scontent.cdninstagram.com/third.jpg', caption: 'Third favourite', mediaType: 'IMAGE', timestamp },
    ],
  } }));
  await page.goto('/from-instagram/');
  const gallery = page.getByRole('region', { name: 'Instagram post gallery' });
  const media = gallery.getByRole('link', { name: /View video from @luvia on Instagram/ });
  await expect(media).toHaveAttribute('href', 'https://www.instagram.com/reel/gallery-video/');
  await expect(media).toHaveAttribute('target', '_blank');
  await expect(gallery.getByRole('link', { name: 'View photo from @luvia on Instagram: Another favourite' }))
    .toHaveAttribute('href', 'https://www.instagram.com/p/gallery-photo/');
  const shop = gallery.getByRole('link', { name: `Shop ${product.name} · ₹349` });
  await expect(shop).toHaveAttribute('href', /\/p\//);
  await expect(shop).toHaveText('Shop this · ₹349→');
  await expect(shop).toHaveClass(/border-cocoa/);
  await expect(gallery.getByRole('link', { name: 'View on Instagram' })).toHaveCount(0);
  await expect(gallery.getByRole('link', { name: 'Ask on WhatsApp' })).toHaveCount(0);
  await expect(gallery.getByRole('link', { name: 'Follow Luvia' })).toHaveCount(2);
  const caption = media.locator('..').locator('summary').first();
  for (const width of [320, 393, 1280]) {
    await page.setViewportSize({ width, height: 852 });
    await expect(shop).toBeVisible();
    const layout = await shop.evaluate(element => ({
      fits: element.scrollWidth <= element.clientWidth,
      height: element.getBoundingClientRect().height,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    }));
    expect(layout.fits, `product link at ${width}px`).toBe(true);
    expect(layout.height).toBeGreaterThanOrEqual(44);
    expect(layout.overflow, `page at ${width}px`).toBe(false);
    const preview = await caption.locator('span').first().evaluate(element => ({
      height: element.getBoundingClientRect().height,
      lineHeight: Number.parseFloat(getComputedStyle(element).lineHeight),
    }));
    expect(preview.height, `caption at ${width}px`).toBeLessThanOrEqual(preview.lineHeight * 2 + 1);
    if (width < 640) {
      const nextRow = gallery.getByRole('link', { name: /View photo from @luvia on Instagram: Third favourite/ });
      const shopBox = await shop.boundingBox();
      const nextRowBox = await nextRow.boundingBox();
      if (!shopBox || !nextRowBox) throw new Error('Gallery elements are not visible');
      const gap = nextRowBox.y - (shopBox.y + shopBox.height);
      expect(gap, `row spacing at ${width}px`).toBeGreaterThanOrEqual(32);
    }
  }
  await caption.click();
  await expect(caption.locator('..').locator('p')).toHaveText('Handmade crochet flowers for thoughtful gifts and special celebrations with friends and family.');
  await shop.click();
  await expect(page).toHaveURL(/\/p\//);
});

test('Instagram mobile cards have room for separate header actions and unobstructed photos', async ({ page }) => {
  const state = await installMockSupabase(page);
  state.products[0].product_variants[0].in_stock = true;
  state.products[0].product_variants[0].available_quantity = 2;
  const timestamp = new Date().toISOString();
  await page.route('**/functions/v1/instagram-feed', route => route.fulfill({ json: {
    username: 'luvia.craftedwithlove', fetchedAt: timestamp, stale: false,
    posts: Array.from({ length: 6 }, (_, index) => ({
      id: String(index + 1), permalink: `https://www.instagram.com/p/mobile${index}/`,
      previewUrl: 'https://scontent.cdninstagram.com/mobile.jpg',
      caption: 'A handmade crochet favourite, made with love for your everyday adventures.',
      mediaType: 'CAROUSEL_ALBUM', timestamp, likesCount: 8, productId: state.products[0].id,
    })),
  } }));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const section = page.getByRole('region', { name: 'From Instagram', exact: true });
  const track = section.getByRole('group', { name: 'From Instagram' });
  await expect(track.getByRole('link', { name: /View photo carousel/ }).first()).toBeAttached();
  for (const width of [320, 393, 430, 1280]) {
    await page.setViewportSize({ width, height: 852 });
    await page.evaluate(() => document.fonts.ready);
    await section.scrollIntoViewIfNeeded();
    await track.evaluate(element => element.scrollTo({ left: 0, behavior: 'instant' }));
    const geometry = await section.evaluate(element => {
      const bounds = (node: Element) => node.getBoundingClientRect();
      const track = element.querySelector('[role="group"]')!;
      const card = track.firstElementChild!;
      const photo = bounds(card.querySelector('a')!);
      const share = bounds(card.querySelector('button')!);
      const heading = bounds(element.querySelector('h2')!);
      const viewAll = bounds(element.querySelector('a[href="/from-instagram/"]')!);
      const follow = bounds(element.querySelector('a[href^="https://www.instagram.com/"]')!);
      const shop = bounds(card.querySelector('a[href*="/p/"]')!);
      return { trackWidth: track.clientWidth, cardWidth: bounds(card).width,
        photoTop: photo.top, photoBottom: photo.bottom, shareTop: share.top,
        shareWidth: share.width, shareHeight: share.height, shopHeight: shop.height,
        headingBottom: heading.bottom, actionsTop: Math.min(viewAll.top, follow.top),
        viewAllRight: viewAll.right, followLeft: follow.left,
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth };
    });
    expect(geometry.overflow, `page overflow at ${width}px`).toBe(false);
    expect(geometry.shareWidth).toBeGreaterThanOrEqual(44);
    expect(geometry.shareHeight).toBeGreaterThanOrEqual(44);
    if (width < 640) {
      expect(geometry.cardWidth / geometry.trackWidth).toBeGreaterThan(0.8);
      expect(geometry.cardWidth / geometry.trackWidth).toBeLessThan(0.85);
      expect(geometry.shareTop).toBeGreaterThanOrEqual(geometry.photoBottom);
      expect(geometry.actionsTop).toBeGreaterThan(geometry.headingBottom);
      expect(geometry.viewAllRight).toBeLessThan(geometry.followLeft);
      expect(geometry.shopHeight).toBeGreaterThanOrEqual(44);
      const card = track.locator(':scope > div').nth(1);
      for (const control of [
        card.getByRole('button', { name: 'Share this Instagram post' }),
        card.getByRole('link', { name: /Shop this/ }),
      ]) {
        await control.evaluate(element => {
          const track = element.closest('[role="group"]')!;
          const backToTop = document.querySelector('[aria-label="Go to top"]')!;
          track.scrollLeft += element.getBoundingClientRect().left - backToTop.getBoundingClientRect().left + 10;
          const controlRect = element.getBoundingClientRect();
          const buttonRect = backToTop.getBoundingClientRect();
          window.scrollBy(0, controlRect.top + controlRect.height / 2 - buttonRect.top - buttonRect.height / 2);
        });
        const collision = await control.evaluate(element => {
          const rect = element.getBoundingClientRect();
          const button = document.querySelector('[aria-label="Go to top"]')!.getBoundingClientRect();
          const x = Math.max(rect.left, button.left) + 2;
          const y = Math.max(rect.top, button.top) + 2;
          const hit = document.elementFromPoint(x, y);
          return {
            overlaps: x < Math.min(rect.right, button.right) && y < Math.min(rect.bottom, button.bottom),
            clickable: Boolean(hit && element.contains(hit)),
          };
        });
        expect(collision.overlaps, `test setup at ${width}px`).toBe(true);
        expect(collision.clickable, `control obscured at ${width}px`).toBe(true);
      }
    } else {
      expect(geometry.cardWidth / geometry.trackWidth).toBeLessThan(0.26);
      expect(geometry.shareTop).toBeGreaterThanOrEqual(geometry.photoTop);
      expect(geometry.shareTop).toBeLessThan(geometry.photoBottom);
    }
  }
});

test('Instagram sharing and shopping survive repeated posts and cancelled shares resume rotation', async ({ page }) => {
  await page.addInitScript(() => {
    const calls: string[] = [];
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (data: ShareData) => {
      calls.push(data.url ?? '');
      if (Reflect.get(window, 'instagramShareCancellation')) throw new DOMException('Share cancelled', 'AbortError');
    } });
    Object.defineProperty(window, 'instagramShareCalls', { value: calls });
  });
  const state = await installMockSupabase(page);
  state.products[0].product_variants[0].in_stock = true;
  state.products[0].product_variants[0].available_quantity = 2;
  const timestamp = new Date().toISOString();
  await page.route('**/functions/v1/instagram-feed', route => route.fulfill({ json: {
    username: 'luvia', fetchedAt: timestamp, stale: false,
    posts: Array.from({ length: 6 }, (_, index) => ({
      id: String(index + 1), permalink: `https://www.instagram.com/p/repeat${index}/`,
      previewUrl: 'https://scontent.cdninstagram.com/repeated.jpg',
      caption: `Handmade favourite ${index}`, mediaType: 'IMAGE', timestamp, productId: state.products[0].id,
    })),
  } }));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const track = page.getByRole('group', { name: 'From Instagram', exact: true });
  const original = track.locator(':scope > div').first();
  const repeated = track.locator(':scope > div').nth(6);
  const activateShare = async () => {
    const button = original.getByRole('button', { name: 'Share this Instagram post' });
    if (test.info().project.use.hasTouch) await button.tap();
    else await button.click();
  };
  await expect(repeated).toHaveAttribute('inert', '');
  await activateShare();
  await expect(original.getByRole('status')).toHaveText('Instagram post shared.');
  await activateShare();
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'instagramShareCalls').length)).toBe(2);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(() => Reflect.set(window, 'instagramShareCancellation', true));
  await activateShare();
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'instagramShareCalls').length)).toBe(3);
  await expect(original.getByRole('button', { name: 'Share this Instagram post' })).not.toBeFocused();
  if (!test.info().project.use.hasTouch) await page.mouse.move(0, 0);
  const position = await track.evaluate(element => element.scrollLeft);
  await expect.poll(() => track.evaluate(element => element.scrollLeft)).toBeGreaterThan(position + 5);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => Reflect.set(window, 'instagramShareCancellation', false));
  await repeated.evaluate(element => element.scrollIntoView({ inline: 'start', block: 'nearest', behavior: 'instant' }));
  await expect(repeated).not.toHaveAttribute('inert');
  await expect(original).toHaveAttribute('inert', '');
  await expect(track.getByRole('button', { name: 'Share this Instagram post' })).toHaveCount(6);
  const share = repeated.getByRole('button', { name: 'Share this Instagram post' });
  await share.click();
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'instagramShareCalls').length)).toBe(4);
  await share.focus();
  await share.press('Enter');
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'instagramShareCalls').length)).toBe(5);
  await expect(share).toBeFocused();
  await track.evaluate(element => element.scrollTo({ left: 0, behavior: 'instant' }));
  await expect(original).not.toHaveAttribute('inert');
  await expect(repeated).toHaveAttribute('inert', '');
  await original.getByRole('button', { name: 'Share this Instagram post' }).click();
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'instagramShareCalls').length)).toBe(6);
  await repeated.evaluate(element => element.scrollIntoView({ inline: 'start', block: 'nearest', behavior: 'instant' }));
  await repeated.getByRole('link', { name: /Shop this/ }).click();
  await expect(page).toHaveURL(/\/p\//);
  await expect(page.getByRole('heading', { name: state.products[0].name, exact: true })).toBeVisible();
});

test('making-video badges stay above the watermark and do not request media', async ({ page }) => {
  const state = await installMockSupabase(page);
  state.products[0].product_making_videos = {
    title: 'Making Rose Charm', video_url: 'https://videos.luviacreations.com/badge-test.mp4',
    poster_url: state.products[0].image_url, duration_seconds: 20, width: 720, height: 720,
  };
  const requests: string[] = [];
  page.on('request', request => { if (request.url().endsWith('badge-test.mp4')) requests.push(request.url()); });
  await page.goto('/');
  const card = page.getByRole('article', { name: `Product: ${state.products[0].name}` });
  const badge = card.getByRole('link', { name: `Watch making video for ${state.products[0].name}` });
  await expect(badge).toBeVisible();
  const photo = await card.getByRole('button', { name: `View ${state.products[0].name}`, exact: true }).boundingBox();
  const box = await badge.boundingBox();
  expect(box!.y).toBeGreaterThanOrEqual(photo!.y);
  expect(box!.y + box!.height).toBeLessThan(photo!.y + photo!.height / 2);
  expect(box!.x + box!.width).toBeLessThanOrEqual(photo!.x + photo!.width);
  await expect(page.getByRole('article', { name: `Product: ${state.products[1].name}` })
    .getByRole('link', { name: /^Watch making video for/ })).toHaveCount(0);
  const featured = page.getByRole('region', { name: 'Featured products', exact: true });
  await expect(featured.getByRole('link', { name: /^Watch making video for/ })).toHaveCount(1);
  expect(requests).toEqual([]);
  await card.getByRole('button', { name: `View ${state.products[0].name}`, exact: true }).click();
  await expect(page).toHaveURL(/\/p\//);
  await expect(page.getByRole('heading', { name: 'Making Rose Charm' })).toBeVisible();
  expect(requests).toEqual([]);
});

test('featured products sit below bestsellers and link to the dedicated pages', async ({ page }) => {
  const state = await installMockSupabase(page);
  for (const [index, product] of state.products.entries()) {
    product.featured = true;
    for (const variant of product.product_variants) {
      variant.in_stock = true;
      variant.available_quantity = index < 2 ? 2 : 0;
    }
  }
  await page.route('**/rest/v1/rpc/get_catalogue_bestsellers', route =>
    route.fulfill({ json: [{ product_id: 'product-2' }, { product_id: 'product-1' }] }));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const bestsellers = page.getByRole('region', { name: 'Bestsellers', exact: true });
  const featured = page.getByRole('region', { name: 'Featured products', exact: true });
  await expect(featured).toBeVisible();
  await expect(bestsellers).toBeVisible();
  expect((await featured.boundingBox())!.y).toBeGreaterThanOrEqual(
    (await bestsellers.boundingBox())!.y + (await bestsellers.boundingBox())!.height);
  expect((await page.getByRole('searchbox').boundingBox())!.y).toBeGreaterThan((await featured.boundingBox())!.y);
  const links = featured.getByRole('group', { name: 'Featured products' }).getByRole('link');
  await expect(links).toHaveCount(2);
  await expect(links.first()).toHaveAttribute('href', /\/p\//);
  await expect(featured.getByRole('button', { name: 'Resume featured product rotation' })).toBeDisabled();
  await expect(featured.getByRole('img').first()).toHaveCSS('object-fit', 'contain');
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  await featured.getByRole('link', { name: 'View all: Featured products' }).click();
  await expect(page).toHaveURL(/\/featured\/$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Featured products' })).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(2);
  await expect(page.getByRole('banner')).toBeVisible();
  await expect(page.getByRole('contentinfo')).toHaveCount(1);
  await page.getByRole('navigation', { name: 'More products' }).getByRole('link', { name: 'Bestsellers' }).click();
  await expect(page).toHaveURL(/\/bestsellers\/$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Bestsellers' })).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(2);
  await expect(page.getByRole('article').first()).toHaveAttribute('aria-label', `Product: ${state.products[1].name}`);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/bestsellers\/$/);
  await page.getByRole('button', { name: `View ${state.products[1].name}`, exact: true }).click();
  await expect(page).toHaveURL(/\/p\//);
  await expect(page.getByRole('heading', { name: state.products[1].name, exact: true })).toBeVisible();
});

test('dedicated bestsellers reports ranking failures and supports retry instead of inventing products', async ({ page }) => {
  const state = await installMockSupabase(page);
  state.products[0].product_variants[0].available_quantity = 2;
  let fail = true;
  await page.route('**/rest/v1/rpc/get_catalogue_bestsellers', route => fail
    ? route.fulfill({ status: 503, json: { message: 'Ranking unavailable' } })
    : route.fulfill({ json: [{ product_id: 'product-1' }] }));
  await page.goto('/bestsellers/');
  await expect(page.getByText('Unable to load the latest bestsellers. Please try again.')).toBeVisible();
  await expect(page.getByText('No bestsellers are available right now.')).toHaveCount(0);
  await expect(page.getByRole('article')).toHaveCount(0);
  fail = false;
  await page.getByRole('button', { name: /try again/i }).click();
  await expect(page.getByRole('article', { name: `Product: ${state.products[0].name}` })).toBeVisible();
  await expect(page.getByText('Unable to load the latest bestsellers. Please try again.')).toHaveCount(0);
});

test('seasonal collection cards match neighbouring card and label heights when names wrap', async ({ page }) => {
  const state = await installMockSupabase(page);
  const longName = 'Handmade Gifts for Every Celebration';
  state.products[0].category = longName;
  state.products[1].category = 'Brooches';
  state.categories.push('Winter Special', longName, 'Brooches');
  state.categorySettings['Winter Special'] = { priority: 1, isSeasonal: true, productIds: [state.products[0].id] };
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const collections = page.getByRole('navigation', { name: 'Explore collections' });
  await expect(collections.getByRole('link', { name: longName, exact: true })).toBeVisible();
  const viewport = page.viewportSize()!;
  for (const width of viewport.width < 640 ? [320, 393, 430] : [1280]) {
    await page.setViewportSize({ width, height: viewport.height });
    await page.evaluate(() => document.fonts.ready);
    const cards = await collections.locator('a:not([aria-hidden="true"])').evaluateAll(links => links.map(link => {
      const card = link.getBoundingClientRect();
      const image = link.querySelector('img')!.getBoundingClientRect();
      const label = link.querySelector('span')!;
      return { height: card.height, bottom: card.bottom, labelHeight: label.getBoundingClientRect().height,
        imageHeight: image.height, imageWidth: image.width, textFits: label.scrollHeight <= label.clientHeight };
    }));
    expect(cards.length).toBeGreaterThanOrEqual(3);
    for (const metric of ['height', 'bottom', 'labelHeight', 'imageHeight'] as const) {
      const values = cards.map(card => card[metric]);
      expect(Math.max(...values) - Math.min(...values), `${metric} at ${width}px`).toBeLessThan(1);
    }
    for (const card of cards) {
      expect(Math.abs(card.imageHeight - card.imageWidth)).toBeLessThan(1);
      expect(card.textFits).toBe(true);
    }
  }
});

test('homepage collections auto-rotate in a compact carousel above bestsellers and the catalogue', async ({ page }) => {
  const state = await installMockSupabase(page);
  for (const product of state.products.slice(0, 2)) {
    product.product_variants[0].in_stock = true;
    product.product_variants[0].available_quantity = 2;
  }
  const names = ['Festive', 'Gifts', 'Toys', 'Flowers', 'Bags', 'Accessories', 'Decor', 'Keepsakes'];
  for (const name of names) {
    state.categories.push(name);
    state.categorySettings[name] = { priority: 1, isSeasonal: true, productIds: [state.products[0].id],
      coverImage: 'https://images.luviacreations.com/products/admin/season.webp' };
  }
  await page.route('**/rest/v1/rpc/get_catalogue_bestsellers', route =>
    route.fulfill({ json: [{ product_id: 'product-1' }, { product_id: 'product-2' }] }));
  await page.goto('/');
  const collections = page.getByRole('navigation', { name: 'Explore collections' });
  await expect(collections).toHaveCount(1);
  const bestsellers = page.getByRole('region', { name: 'Bestsellers' });
  await expect(bestsellers).toBeVisible();
  expect((await collections.boundingBox())!.y).toBeLessThan((await bestsellers.boundingBox())!.y);
  expect((await page.getByRole('heading', { name: 'Shop the Collection', exact: true }).boundingBox())!.y).toBeGreaterThan(
    (await bestsellers.boundingBox())!.y + (await bestsellers.boundingBox())!.height);
  const geometry = await collections.evaluate(element => ({
    width: element.clientWidth, overflow: element.scrollWidth > element.clientWidth,
    card: element.querySelector('a')!.getBoundingClientRect().width,
    names: [...element.querySelectorAll('a')].map(link => link.textContent),
  }));
  expect(geometry.overflow).toBe(true);
  expect(names).toContain(geometry.names[0]);
  const pinnedCard = collections.locator('[data-pinned="true"] a');
  await expect(pinnedCard).toHaveClass(/card-seasonal-glow/);
  const pause = page.getByRole('button', { name: 'Pause collection rotation' });
  await expect(pause).toHaveClass(/sr-only/);
  const movement = await collections.evaluate(element => new Promise<number[]>(resolve => {
    const started = performance.now();
    const positions: number[] = [];
    const sample = () => {
      positions.push(element.scrollLeft);
      if (performance.now() - started < 6500) requestAnimationFrame(sample);
      else resolve(positions);
    };
    requestAnimationFrame(sample);
  }));
  expect(new Set(movement.map(position => Math.round(position))).size).toBeGreaterThan(15);
  expect(movement[movement.length - 1]).toBeGreaterThan(0);
  const durationDistance = movement[movement.length - 1] - movement[0];
  expect(durationDistance).toBeGreaterThan(100);
  expect(durationDistance).toBeLessThan(200);
  await pause.focus();
  await pause.press('Enter');
  await expect(page.getByRole('button', { name: 'Resume collection rotation' })).toHaveAttribute('aria-pressed', 'true');
  await collections.evaluate(element => element.scrollTo({ left: 0, behavior: 'instant' }));
  await expect.poll(() => collections.evaluate(element => element.scrollLeft)).toBeLessThanOrEqual(2);
  if (page.viewportSize()!.width < 640) {
    expect(geometry.width / geometry.card).toBeGreaterThan(2.4);
    expect(geometry.width / geometry.card).toBeLessThan(2.8);
    await expect(page.getByRole('button', { name: 'Next collections' })).toBeHidden();
    await collections.evaluate(element => element.scrollBy({ left: element.clientWidth, behavior: 'instant' }));
    const touchTarget = collections.locator('a').nth(1);
    const box = await touchTarget.boundingBox();
    if (box) {
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    }
  } else {
    await expect(page.getByRole('button', { name: 'Previous collections' })).toBeDisabled();
    const arrow = await page.getByRole('button', { name: 'Next collections' }).boundingBox();
    const carousel = await collections.boundingBox();
    expect(arrow!.x).toBeGreaterThan(carousel!.x);
    expect(arrow!.x + arrow!.width).toBeLessThanOrEqual(carousel!.x + carousel!.width);
    expect(arrow!.y).toBeGreaterThan(carousel!.y);
    expect(arrow!.y + arrow!.height).toBeLessThanOrEqual(carousel!.y + carousel!.height);
    const photo = await collections.locator('a:not([aria-hidden]) img').first().boundingBox();
    expect(Math.abs(arrow!.y + arrow!.height / 2 - (photo!.y + photo!.height / 2))).toBeLessThan(2);
    await page.getByRole('button', { name: 'Next collections' }).click();
  }
  await expect.poll(() => collections.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
  await expect(collections.locator('img').first()).toHaveCSS('object-fit', 'contain');
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  await page.getByRole('region', { name: 'Explore collections', exact: true }).getByRole('link', { name: 'View all: Explore collections', exact: true }).click();
  await expect(page).toHaveURL(/\/collections\/$/);
});

test('six bestsellers rotate smoothly with arrows inside their own carousel', async ({ page }) => {
  const state = await installMockSupabase(page);
  while (state.products.length < 6) {
    const index = state.products.length;
    const copy = structuredClone(state.products[0]);
    copy.id = `bestseller-${index}`;
    copy.name = `Bestseller ${index}`;
    copy.product_variants = copy.product_variants.map((variant, i) => ({ ...variant,
      id: `bestseller-${index}-variant-${i}`, product_id: copy.id }));
    state.products.push(copy);
  }
  for (const product of state.products) {
    product.product_variants[0].in_stock = true;
    product.product_variants[0].available_quantity = 2;
  }
  await page.route('**/rest/v1/rpc/get_catalogue_bestsellers', route =>
    route.fulfill({ json: state.products.slice(0, 6).map(product => ({ product_id: product.id })) }));
  await page.goto('/');
  const section = page.getByRole('region', { name: 'Bestsellers' });
  await section.scrollIntoViewIfNeeded();
  const track = section.getByRole('group', { name: 'Bestsellers' });
  await expect(track.getByRole('link')).toHaveCount(6);
  await expect.poll(() => track.evaluate(element => element.scrollLeft), { timeout: 8000 }).toBeGreaterThan(0);
  await expect(section.getByRole('button', { name: 'Pause bestseller rotation' })).toHaveClass(/sr-only/);
  if (page.viewportSize()!.width >= 640) {
    const arrow = await section.getByRole('button', { name: 'Next bestsellers' }).boundingBox();
    const box = await track.boundingBox();
    expect(arrow!.y).toBeGreaterThan(box!.y);
    expect(arrow!.y + arrow!.height).toBeLessThanOrEqual(box!.y + box!.height);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
});

test('bestsellers retain full portrait and landscape photos inside square cards', async ({ page }) => {
  const state = await installMockSupabase(page);
  const products = state.products.slice(0, 2);
  for (const [index, product] of products.entries()) {
    product.product_variants[0].in_stock = true;
    product.product_variants[0].available_quantity = 2;
    product.product_variants[0].image_url = `https://images.luviacreations.com/framing-${index}.svg`;
  }
  await page.route('**/framing-*.svg', route => {
    const portrait = route.request().url().includes('framing-0');
    const width = portrait ? 300 : 600;
    const height = portrait ? 600 : 300;
    return route.fulfill({ contentType: 'image/svg+xml',
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="pink"/><rect x="${width - 30}" y="${height - 30}" width="30" height="30" fill="brown"/></svg>` });
  });
  await page.route('**/rest/v1/rpc/get_catalogue_bestsellers', route =>
    route.fulfill({ json: products.map(product => ({ product_id: product.id })) }));
  await page.goto('./');
  const section = page.getByRole('region', { name: 'Bestsellers' });
  await section.scrollIntoViewIfNeeded();
  for (const image of await section.getByRole('img').all()) {
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    const fits = await image.evaluate(node => {
      const img = node as HTMLImageElement;
      const box = img.getBoundingClientRect();
      const scale = Math.min(box.width / img.naturalWidth, box.height / img.naturalHeight);
      return getComputedStyle(img).objectFit === 'contain'
        && img.naturalWidth * scale <= box.width + 0.1
        && img.naturalHeight * scale <= box.height + 0.1;
    });
    expect(fits).toBe(true);
  }
});

test('bestsellers open product details with delivery policies and recommendations', async ({ page }) => {
  const state = await installMockSupabase(page);
  await page.route('**/rest/v1/rpc/get_catalogue_bestsellers', route =>
    route.fulfill({ json: [{ product_id: 'product-1' }, { product_id: 'product-2' }] }));
  const coaster = state.products.find(product => product.id === 'product-2')!;
  coaster.category = state.products.find(product => product.id === 'product-1')!.category;
  coaster.in_stock = true;
  coaster.product_variants[0].in_stock = true;
  coaster.product_variants[0].available_quantity = 2;
  await page.goto('./');
  const section = page.getByRole('region', { name: 'Bestsellers' });
  await expect(section).toBeVisible();
  await expect(section.getByRole('group', { name: 'Bestsellers' }).getByRole('link')).toHaveCount(2);
  for (const image of await section.getByRole('img').all()) {
    await expect.poll(() => image.evaluate(node => getComputedStyle(node).objectFit)).toBe('contain');
  }
  const collections = page.getByRole('navigation', { name: 'Explore collections' });
  await expect(collections.getByRole('link', { name: 'Charms', exact: true }).locator('img')).toBeVisible();
  await section.getByRole('link', { name: /Rose Charm/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/\/p\/rose-charm\/$/);
  await expect(page.getByRole('region', { name: 'Delivery and returns' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'You May Also Like' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Delivery and returns' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Full return and refund policy', includeHidden: true })).toHaveAttribute('href', '/return-policy/');
  const recommendations = page.getByRole('region', { name: 'You May Also Like' });
  await recommendations.getByRole('link', { name: /Flower Coaster/ }).click();
  await expect(page.getByRole('heading', { name: 'Flower Coaster', exact: true })).toBeVisible();
});

test('bestsellers stay hidden with insufficient sales-backed products', async ({ page }) => {
  await installMockSupabase(page);
  await page.route('**/rest/v1/rpc/get_catalogue_bestsellers', route =>
    route.fulfill({ json: [{ product_id: 'product-1' }] }));
  await page.goto('./');
  await expect(page.getByRole('article', { name: 'Product: Rose Charm' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Bestsellers' })).toHaveCount(0);
});
