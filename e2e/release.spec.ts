import { expect, test } from '@playwright/test';
import { goToAdminSection } from './adminNavigation';
import { installMockSupabase } from './mockSupabase';
import { readFileSync } from 'node:fs';
import { attachProductApp, injectShell } from '../scripts/prerender.mjs';

const makingVideoUrl = 'https://videos.luviacreations.com/making-videos/release/video.mp4';
const makingPosterUrl = 'https://videos.luviacreations.com/making-videos/release/poster.webp';
// Locally generated two-second H.264 colour fixture; release tests need no encoder.
const makingVideoBytes = readFileSync(new URL('./fixtures/making-video.mp4', import.meta.url));

test.beforeEach(async ({ page }) => {
  await installMockSupabase(page);
  await page.goto('./', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Shop the Collection' })).toBeVisible();
});

test('signed-out customers can see and open sign in', async ({ page, isMobile }) => {
  const signIn = isMobile
    ? page.getByRole('button', { name: 'Sign in or create account' })
    : page.getByRole('button', { name: 'Sign in to your account' });
  await expect(signIn).toBeVisible();
  await expect(signIn).toHaveText('Sign in');
  await signIn.click();
  await expect(page.getByRole('dialog', { name: 'Sign in to Luvia' })).toBeVisible();
});

test('public settings start loading while the app bundle is still downloading', async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    await installMockSupabase(page);
    let settingsStarted = false;
    let resolveSettingsStarted!: () => void;
    const settingsStartedPromise = new Promise<void>(resolve => { resolveSettingsStarted = resolve; });
    await page.route('**/rest/v1/site_integrations*', async route => {
      settingsStarted = true;
      resolveSettingsStarted();
      await route.fulfill({ json: [{
        whatsapp_number: '919999888877',
        google_analytics_measurement_id: '',
        meta_pixel_id: '',
      }] });
    });
    let settingsStartedBeforeBundle = false;
    await page.route('**/assets/index-*.js', async route => {
      await Promise.race([settingsStartedPromise, new Promise(resolve => setTimeout(resolve, 3000))]);
      settingsStartedBeforeBundle = settingsStarted;
      await route.continue();
    });
    const template = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
    const prerendered = attachProductApp('<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="" /><style></style></head><body></body></html>', template);
    await page.route('**/collections/', route => route.fulfill({ contentType: 'text/html', body: prerendered }));
    await page.goto('/collections/');
    await expect(page.getByRole('heading', { name: 'Explore our handmade collections' })).toBeVisible();
    expect(settingsStartedBeforeBundle).toBe(true);
    await expect(page.locator('footer a[aria-label="Contact on WhatsApp"]'))
      .toHaveAttribute('href', /^https:\/\/wa\.me\/919999888877\?/);
  } finally {
    await context.close();
  }
});

test('mobile collections navigate without reloading and restore history and metadata', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Mobile collection navigation');
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => false });
    Object.defineProperty(navigator, 'userAgent', { get: () => 'Analytics regression browser' });
    Object.defineProperty(navigator, 'userAgentData', { get: () => undefined });
    window.dataLayer = [];
    window.gtag = (...args: unknown[]) => { window.dataLayer?.push(args); };
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Shop the Collection' })).toBeVisible();
  const homepageMetadata = await page.evaluate(() => ({
    title: document.title,
    description: document.querySelector('meta[name="description"]')?.getAttribute('content'),
    canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href'),
    social: [...document.querySelectorAll('meta[property^="og:"], meta[name^="twitter:"], meta[name="robots"]')]
      .map(node => node.getAttribute('content')),
    schemas: [...document.querySelectorAll('script[type="application/ld+json"]')].map(node => node.textContent),
  }));
  await page.evaluate(() => {
    (window as Window & { navigationMarker?: string }).navigationMarker = 'same document';
    window.scrollTo(0, 300);
    document.addEventListener('click', () => performance.mark('collection-click'), { capture: true, once: true });
  });
  let documentRequests = 0;
  await page.route('**/collections/**', async route => {
    if (route.request().isNavigationRequest()) {
      documentRequests += 1;
      await new Promise(resolve => setTimeout(resolve, 800));
    }
    await route.continue();
  });
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('link', { name: 'Collections' }).click();
  await expect(page.getByRole('heading', { name: 'Explore our handmade collections' })).toBeVisible();
  const clientTime = await page.evaluate(() => performance.now() - performance.getEntriesByName('collection-click')[0].startTime);
  expect(documentRequests).toBe(0);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/collections\/$/);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /Browse Luvia Creations collections/);
  const hubImage = await page.locator('meta[property="og:image"]').getAttribute('content');
  const link = page.getByRole('navigation', { name: 'Explore collections' }).getByRole('link').first();
  const categoryName = await link.getAttribute('aria-label');
  const categoryPath = await link.getAttribute('href');
  await link.click();
  await expect(page).toHaveURL(new RegExp(`${categoryPath}$`));
  await expect(page.getByRole('heading', { name: `Handmade ${categoryName}` })).toBeVisible();
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', new RegExp(`${categoryPath}$`));
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'index,follow');
  await page.getByLabel('Filter by price', { exact: true }).click();
  await page.getByRole('button', { name: 'Up to ₹500' }).click();
  await expect(page.getByLabel('Clear price filter')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Explore our handmade collections' })).toBeVisible();
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', hubImage!);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Shop the Collection' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
  expect(await page.evaluate(() => ({
    title: document.title,
    description: document.querySelector('meta[name="description"]')?.getAttribute('content'),
    canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href'),
    social: [...document.querySelectorAll('meta[property^="og:"], meta[name^="twitter:"], meta[name="robots"]')]
      .map(node => node.getAttribute('content')),
    schemas: [...document.querySelectorAll('script[type="application/ld+json"]')].map(node => node.textContent),
  }))).toEqual(homepageMetadata);
  await page.goForward();
  await expect(page.getByRole('heading', { name: 'Explore our handmade collections' })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole('heading', { name: `Handmade ${categoryName}` })).toBeVisible();
  await expect(page.getByLabel('Clear price filter')).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Explore our handmade collections' })).toBeVisible();
  expect(await page.evaluate(() => (window as Window & { navigationMarker?: string }).navigationMarker)).toBe('same document');
  expect(documentRequests).toBe(0);
  await expect.poll(() => page.evaluate(() => window.dataLayer?.filter(value =>
    Array.isArray(value) && value[1] === 'page_view').map(value => value[2]))).toEqual([
    expect.objectContaining({ page_path: '/', page_title: homepageMetadata.title }),
    expect.objectContaining({ page_path: '/collections/', page_title: expect.stringContaining('Explore our handmade collections') }),
    expect.objectContaining({ page_path: categoryPath, page_title: expect.stringContaining(`Handmade ${categoryName}`) }),
    expect.objectContaining({ page_path: '/collections/', page_title: expect.stringContaining('Explore our handmade collections') }),
    expect.objectContaining({ page_path: '/', page_title: homepageMetadata.title }),
    expect.objectContaining({ page_path: '/collections/', page_title: expect.stringContaining('Explore our handmade collections') }),
    expect.objectContaining({ page_path: categoryPath, page_title: expect.stringContaining(`Handmade ${categoryName}`) }),
    expect.objectContaining({ page_path: '/collections/', page_title: expect.stringContaining('Explore our handmade collections') }),
  ]);

  const reloadStart = Date.now();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Explore our handmade collections' })).toBeVisible();
  const reloadTime = Date.now() - reloadStart;
  expect(documentRequests).toBe(1);
  console.log(`Mobile collections: client navigation ${clientTime}ms; reload with 800ms document delay ${reloadTime}ms`);
});

test('mobile collection links retain modified-click and unsupported-link behavior', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Mobile collection navigation');
  const results = await page.evaluate(() => {
    const collection = document.querySelector<HTMLAnchorElement>('nav[aria-label="Mobile navigation"] a[href="/collections/"]')!;
    const unsupported = document.createElement('a');
    unsupported.href = '/collections/unknown-category/';
    document.body.append(unsupported);
    const observed: boolean[] = [];
    const observe = (event: MouseEvent) => { observed.push(event.defaultPrevented); event.preventDefault(); };
    document.addEventListener('click', observe);
    collection.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
    unsupported.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    document.removeEventListener('click', observe);
    unsupported.remove();
    return observed;
  });
  expect(results).toEqual([false, false]);
  await expect(page).toHaveURL('/');
});

test('product share opens a visible modal above fixed mobile controls', async ({ page }) => {
  await page.goto('/p/rose-charm/');
  const trigger = page.getByRole('button', { name: 'Share this product' });
  await trigger.click();
  const modal = page.getByRole('dialog', { name: 'Share product' });
  await expect(modal).toBeVisible();
  await expect(modal.getByRole('link', { name: 'Share on WhatsApp' })).toBeVisible();
  await expect(modal.getByRole('button', { name: 'Copy product link' })).toBeVisible();
  const box = await modal.boundingBox();
  const viewport = page.viewportSize();
  expect(box && viewport && box.y >= 0 && box.y + box.height <= viewport.height).toBe(true);
  await page.keyboard.press('Escape');
  await expect(modal).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('homepage introduction is visible and fits on mobile and desktop', async ({ page, isMobile }) => {
  const full = page.getByText(/Discover thoughtfully crafted crochet accessories/);
  const compact = page.getByText(/Handmade crochet accessories, gifts, toys & decor by Luvia/);
  const introduction = isMobile ? compact : full;
  await expect(isMobile ? full : compact).toBeHidden();
  await expect(introduction).toBeVisible();
  await expect(introduction).toContainText('Luvia™.');
  await expect(page.getByRole('link', { name: 'Luvia Creations — home' }).locator('span[aria-hidden="true"]')).toHaveText('™');
  const fits = await introduction.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    return bounds.left >= 0 && bounds.right <= document.documentElement.clientWidth
      && element.scrollWidth <= element.clientWidth;
  });
  expect(fits).toBe(true);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Premium Handmade Crochet Gifts, Accessories & Cute Creations');
  await expect(page).toHaveTitle('Premium Handmade Crochet Gifts & Accessories India | Luvia');
  await page.getByRole('link', { name: 'Shop Handmade Collection', exact: true }).click();
  await expect(page).toHaveURL(/#products$/);
  await expect(page.getByRole('heading', { name: 'Shop the Collection', exact: true })).toBeInViewport();
  await page.getByRole('link', { name: 'Explore Gift Ideas', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Crochet Gift Ideas in India by Budget & Occasion', exact: true })).toBeVisible();
});

test('mobile menu reveals more links and reverses the arrow when expanded', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Mobile navigation layout');
  for (const viewport of [{ width: 320, height: 568 }, { width: 393, height: 852 }]) {
    await page.setViewportSize(viewport);
    await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Open navigation' }).click();
    const menu = page.getByRole('navigation', { name: 'Main navigation' });
    const summary = menu.getByText('More links & policies');
    const arrow = summary.locator('svg');
    await expect(arrow).toHaveCSS('rotate', 'none');
    await summary.click();
    await expect(arrow).toHaveCSS('rotate', '180deg');
    const positions = await menu.evaluate(nav => {
      const bounds = nav.getBoundingClientRect();
      const summaryBounds = nav.querySelector('summary')!.getBoundingClientRect();
      const linkBounds = [...nav.querySelectorAll('a')].find(link => link.textContent === 'Ordering FAQ')!.getBoundingClientRect();
      return { top: bounds.top, bottom: bounds.bottom, summaryTop: summaryBounds.top, linkBottom: linkBounds.bottom };
    });
    expect(positions.summaryTop).toBeGreaterThanOrEqual(positions.top);
    expect(positions.linkBottom).toBeLessThanOrEqual(positions.bottom);
    await summary.click();
    await expect(arrow).toHaveCSS('rotate', 'none');
    await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Close navigation' }).click();
  }
});

test('mobile menu social links open their profiles in a new tab', async ({ page, context, isMobile }) => {
  test.skip(!isMobile, 'Mobile navigation layout');
  await context.route(/^https:\/\/www\.(instagram|facebook)\.com\//, route => route.fulfill({ contentType: 'text/html', body: 'Social profile' }));
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Open navigation' }).click();
  const menu = page.getByRole('navigation', { name: 'Main navigation' });
  for (const [name, host] of [['Instagram', 'www.instagram.com'], ['Facebook', 'www.facebook.com']]) {
    const popupPromise = page.waitForEvent('popup');
    await menu.getByRole('link', { name, exact: true }).click();
    const popup = await popupPromise;
    await popup.waitForURL(url => url.hostname === host);
    await popup.close();
  }
});

test('mobile menu prioritizes collections and keeps a single active bottom-bar item', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Mobile navigation layout');
  await page.setViewportSize({ width: 375, height: 812 });
  const state = await installMockSupabase(page);
  const names = ['Bags', 'Decor', 'Anklets', 'Hair Accessories', 'Brooches', 'Charms & Keychains', 'Toys', 'Wearables'];
  const sample = state.products[0];
  state.products = names.map((category, index) => ({
    ...sample, id: `mobile-category-${index}`, name: `Mobile product ${index}`, category, product_variants: [],
  }));
  state.categories = ['Winter Special', ...names];
  state.categorySettings = Object.fromEntries([
    ['Winter Special', { priority: 0, isSeasonal: true, featuredTicker: true, productIds: ['mobile-category-0'] }],
    ...names.map((name, index) => [name, { priority: index + 1 }] as const),
  ]);
  await page.goto('/collections/');
  const bar = page.getByRole('navigation', { name: 'Mobile navigation' });
  await bar.getByRole('button', { name: 'Open navigation' }).click();
  const menu = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(bar.getByRole('link', { name: 'Collections' })).not.toHaveAttribute('aria-current', 'page');
  await expect(bar.getByRole('button', { name: 'Close navigation' })).toHaveAttribute('aria-expanded', 'true');
  await expect(menu.getByText('Explore Luvia', { exact: false })).toHaveCount(0);
  await expect(menu.getByRole('link', { name: 'Home', exact: true })).toHaveCount(0);
  const bounds = (await menu.boundingBox())!;
  const priorityLinks = ['Winter Special', ...names.slice(0, 7).map(name =>
    name === 'Charms & Keychains' ? 'Crochet Keychains & Bag Charms' : name)];
  let visible = 0;
  for (const name of priorityLinks) {
    const link = menu.getByRole('link', { name, exact: true });
    const box = (await link.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    if (box.y >= bounds.y && box.y + box.height <= bounds.y + bounds.height) visible += 1;
  }
  expect(visible).toBeGreaterThanOrEqual(6);
  await expect(menu.getByRole('link', { name: 'View all collections' })).toHaveAttribute('href', '/collections/');
  await expect(menu.getByRole('link', { name: 'Contact on WhatsApp' })).toHaveAttribute('href', /^https:\/\/wa\.me\//);
  await page.keyboard.press('Escape');
  await expect(bar.getByRole('link', { name: 'Collections' })).toHaveAttribute('aria-current', 'page');
});

test('desktop drawer keeps navigation, search and account actions accessible', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Desktop navigation drawer');
  await page.setViewportSize({ width: 1280, height: 700 });
  const trigger = page.getByRole('button', { name: 'Open navigation' });
  await trigger.click();
  const drawer = page.getByRole('dialog', { name: 'Main menu' });
  const menu = drawer.getByRole('navigation', { name: 'Main navigation' });
  await drawer.evaluate(async element => { await Promise.all(element.getAnimations().map(animation => animation.finished)); });
  const box = (await drawer.boundingBox())!;
  expect(box.x).toBe(0);
  expect(box.y).toBe(0);
  expect(box.width).toBe(380);
  expect(box.height).toBe(700);
  await expect(drawer.getByRole('button', { name: 'Close menu' })).toBeFocused();
  await expect(menu.getByRole('link', { name: 'Home Decor', exact: true })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Guides' })).toHaveAttribute('href', '/style-guide/');
  await expect(menu.getByRole('link', { name: 'Track Order' })).toHaveAttribute('href', '/faq/#track-order');
  const create = menu.getByRole('button', { name: 'Create account' });
  const before = (await create.boundingBox())!;
  await menu.locator('.overflow-y-auto').evaluate(element => { element.scrollTop = element.scrollHeight; });
  const after = (await create.boundingBox())!;
  expect(after.y).toBeCloseTo(before.y, 0);
  await expect(menu.getByRole('link', { name: 'Pinterest', exact: true })).toBeVisible();
  await menu.getByRole('link', { name: 'Luvia Creations — home' }).focus();
  await page.keyboard.press('Shift+Tab');
  await expect(menu.getByRole('link', { name: 'Pinterest', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(menu.getByRole('link', { name: 'Luvia Creations — home' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.mouse.click(900, 400);
  await expect(drawer).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await trigger.click();
  await expect(drawer).toHaveCSS('animation-name', 'none');
  await menu.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('dialog', { name: 'Create your Luvia account' })).toBeVisible();
  await page.keyboard.press('Escape');
  await trigger.click();
  await menu.getByRole('searchbox', { name: 'Search products' }).fill('crochet bunny');
  await menu.getByRole('searchbox', { name: 'Search products' }).press('Enter');
  await expect(page).toHaveURL(/\/search\/\?q=crochet\+bunny$/);
  await expect(page.getByRole('heading', { name: 'Search products' })).toBeVisible();
});

test('trademark mark stays by the logo on full and compact headers', async ({ page }) => {
  for (const path of ['/', '/p/rose-charm/']) {
    if (path !== '/') await page.goto(path);
    const link = page.getByRole('link', { name: 'Luvia Creations — home' });
    const mark = link.locator('span[aria-hidden="true"]');
    await expect(mark).toBeVisible();
    const imageBox = await link.getByRole('img').boundingBox();
    const markBox = await mark.boundingBox();
    const viewport = page.viewportSize();
    expect(imageBox && markBox && viewport).toBeTruthy();
    expect(Math.abs(markBox!.x + markBox!.width / 2 - (imageBox!.x + imageBox!.width))).toBeLessThan(2);
    expect(markBox!.y).toBeLessThan(imageBox!.y + imageBox!.height / 2);
    expect(markBox!.x + markBox!.width).toBeLessThanOrEqual(viewport!.width);
    if (path !== '/') {
      const brandBox = await link.locator('span.font-heading').boundingBox();
      expect(markBox!.x + markBox!.width).toBeLessThanOrEqual(brandBox!.x);
      await expect(link).toContainText('Luvia™ Creations');
    }
  }
});

test('desktop social links do not overlap header content', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Desktop header layout');
  for (const width of [1024, 1280, 1680]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ['/', '/p/rose-charm/']) {
      await page.goto(path);
      const header = page.locator('header').first();
      const social = header.getByRole('group', { name: 'Follow Luvia on social media' });
      await expect(social).toBeVisible();
      const socialBox = await social.boundingBox();
      expect(socialBox).toBeTruthy();
      const links = social.getByRole('link');
      await expect(links).toHaveCount(3);
      const socialNames = ['Instagram', 'Facebook', 'Pinterest'];
      let previousRight = 0;
      for (let i = 0; i < socialNames.length; i++) {
        const link = links.nth(i);
        await expect(link).toHaveAccessibleName(`Follow Luvia on ${socialNames[i]}`);
        const box = (await link.boundingBox())!;
        const iconBox = (await link.locator('svg').boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(previousRight);
        expect(iconBox.width).toBe(24);
        expect(iconBox.height).toBe(24);
        previousRight = box.x + box.width;
      }
      const searchBox = (await header.getByRole('link', { name: 'Search products' }).boundingBox())!;
      const cartBox = (await header.getByRole('button', { name: /Open cart with/ }).boundingBox())!;
      expect(searchBox.x - previousRight).toBeGreaterThanOrEqual(12);
      expect(searchBox.x + searchBox.width).toBeLessThanOrEqual(cartBox.x);
      expect(Math.abs(socialBox!.y - searchBox.y)).toBeLessThan(5);
      await expect(header.getByText('Follow', { exact: true })).toHaveCount(0);
      for (const element of [
        header.getByRole('link', { name: 'Luvia Creations — home' }),
        header.getByRole('link', { name: 'Search products' }),
        header.getByRole('button', { name: 'Open navigation' }),
        header.getByRole('heading', { level: 1 }),
      ]) {
        if (!await element.count() || !await element.isVisible()) continue;
        const box = await element.boundingBox();
        expect(box).toBeTruthy();
        expect(socialBox!.x + socialBox!.width <= box!.x || box!.x + box!.width <= socialBox!.x
          || socialBox!.y + socialBox!.height <= box!.y || box!.y + box!.height <= socialBox!.y).toBe(true);
      }
    }
  }
});

test('social links stay in the menu and footer on mobile and tablet', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Viewport sizes are exercised in the desktop browser');
  for (const width of [375, 768, 1023]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const header = page.locator('header').first();
    await expect(header.locator('[role="group"][aria-label="Follow Luvia on social media"]')).toBeHidden();
    const menuButton = width < 640
      ? page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Open navigation' })
      : header.getByRole('button', { name: 'Open navigation' });
    await menuButton.click();
    const menu = page.getByRole('navigation', { name: 'Main navigation' });
    for (const name of ['Instagram', 'Facebook', 'Pinterest']) {
      await expect(menu.getByRole('link', { name, exact: true })).toBeVisible();
    }
    await page.keyboard.press('Escape');
    const footer = page.locator('footer');
    if (width < 768) await footer.getByRole('button', { name: 'Help & information' }).click();
    await expect(footer.getByRole('group', { name: 'Follow Luvia on social media' })).toBeVisible();
  }
});

test('desktop header controls sit at the edges without overlapping the brand', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Desktop navigation layout');
  for (const width of [640, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ['/', '/p/rose-charm/']) {
      await page.goto(path);
      const menu = page.getByRole('button', { name: 'Open navigation' });
      const menuBox = await menu.boundingBox();
      const logoBox = await page.getByRole('link', { name: 'Luvia Creations — home' }).boundingBox();
      expect(menuBox && logoBox).toBeTruthy();
      expect(menuBox!.x).toBeCloseTo(24, 0);
      expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(logoBox!.x);
      const searchBox = await page.getByRole('link', { name: 'Search products' }).boundingBox();
      const cartBox = await page.locator('header').first().getByRole('button', { name: /Open cart with/ }).boundingBox();
      expect(searchBox && cartBox).toBeTruthy();
      expect(width - cartBox!.x - cartBox!.width).toBeCloseTo(24, 0);
      expect(searchBox!.x + searchBox!.width).toBeLessThanOrEqual(cartBox!.x);
      expect(logoBox!.x + logoBox!.width).toBeLessThanOrEqual(searchBox!.x);
      await menu.click();
      await page.getByRole('dialog', { name: 'Main menu' }).evaluate(async element => {
        await Promise.all(element.getAnimations().map(animation => animation.finished));
      });
      const navBox = await page.getByRole('navigation', { name: 'Main navigation' }).boundingBox();
      expect(navBox!.x).toBeCloseTo(0, 0);
      expect(navBox!.width).toBeCloseTo(380, 0);
      await page.keyboard.press('Escape');
    }
  }
  await page.goto('/');
  await page.getByRole('button', { name: 'Add to cart — Rose Charm', exact: true }).click();
  const cart = page.locator('header').first().getByRole('button', { name: 'Open cart with 1 item' });
  await cart.evaluate(async element => { await Promise.all(element.getAnimations().map(animation => animation.finished)); });
  const beforeScroll = await cart.boundingBox();
  expect(1920 - beforeScroll!.x - beforeScroll!.width).toBeCloseTo(24, 0);
  await page.evaluate(() => window.scrollTo(0, 600));
  const afterScroll = await cart.boundingBox();
  expect(afterScroll!.x).toBeCloseTo(beforeScroll!.x, 0);
  expect(afterScroll!.y).toBeCloseTo(beforeScroll!.y, 0);
});

test('admin hides storefront social links and offers the bulk browse control', async ({ page }) => {
  await page.goto('./#admin');
  await page.getByLabel('Email', { exact: true }).fill('admin@luvia.test');
  await page.getByLabel('Password', { exact: true }).fill('test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Manage catalogue' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Follow Luvia on social media' })).toHaveCount(0);
  await page.getByRole('button', { name: /Manage products/ }).click();
  await page.getByRole('button', { name: 'Bulk Pinterest photos and prompts' }).click();
  const chooser = page.getByLabel('Choose Pinterest photos');
  await expect(chooser).toHaveAttribute('multiple', '');
  await expect(chooser.locator('..')).toContainText('Browse images');
  await expect(chooser.locator('..').locator('svg[aria-hidden="true"]')).toBeVisible();
});

test('admin groups live and test gateways and uses consistent settings headings', async ({ page }) => {
  await page.goto('./#admin');
  await page.getByLabel('Email', { exact: true }).fill('admin@luvia.test');
  await page.getByLabel('Password', { exact: true }).fill('test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Manage catalogue' })).toBeVisible();
  await goToAdminSection(page, 'Settings');
  const section = page.getByRole('region', { name: 'Payment gateways' });
  const toggle = section.getByRole('button', { name: 'Payment gateways', exact: true });
  const coupon = page.getByText('First-order coupon — ILOVELUVIA');
  expect(await toggle.evaluate(el => getComputedStyle(el).fontSize))
    .toBe(await coupon.evaluate(el => getComputedStyle(el).fontSize));
  await toggle.click();
  await expect(section.getByRole('button', { name: 'Live payment gateways' })).toBeVisible();
  await section.getByRole('button', { name: 'Payment gateway testing' }).click();
  await expect(section.getByRole('button', { name: 'Razorpay sandbox test' })).toBeVisible();
  expect(await section.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test('admin reviews and saves a Google category suggestion', async ({ page }) => {
  await page.route('**/functions/v1/analyze-product', async route => {
    expect(route.request().postDataJSON().mode).toBe('google-product-category');
    await route.fulfill({ json: { id: '6552', path: 'Apparel & Accessories > Handbag & Wallet Accessories', reason: 'A bag charm.' } });
  });
  await page.goto('./#admin');
  await page.getByLabel('Email', { exact: true }).fill('admin@luvia.test');
  await page.getByLabel('Password', { exact: true }).fill('test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: /Manage products/ }).click();
  const product = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Rose Charm', exact: true }) });
  await product.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(product.getByRole('heading', { name: 'Google product category', exact: true })).toHaveCount(1);
  await product.getByRole('button', { name: 'Suggest Google category with Gemini' }).click();
  await expect(product.getByText('A bag charm.')).toBeVisible();
  await product.getByRole('button', { name: 'Apply category to draft' }).click();
  await expect(product.getByRole('heading', { name: 'Google product category', exact: true })).toHaveCount(1);
  await expect(product.getByText(/Draft category: 6552 \(not saved yet\)/)).toBeVisible();
  await product.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Rose Charm was updated.')).toBeVisible();
  await product.getByRole('button', { name: 'Close Edit Rose Charm' }).click();
  await product.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(product.getByText(/Saved feed category: 6552 \(reviewed selection\)/)).toBeVisible();
});

test('the initial catalogue is styled and usable while the app script is delayed', async ({ browser, isMobile }) => {
  const context = await browser.newContext({
    viewport: isMobile ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    serviceWorkers: 'block',
  });
  const firstLoad = await context.newPage();
  await installMockSupabase(firstLoad);
  const template = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  const initialHtml = injectShell(template, []);
  await firstLoad.route('**/?initial-shell-test=1', route => route.fulfill({
    status: 200, contentType: 'text/html', body: initialHtml,
  }));
  let releaseScript: () => void = () => {};
  const scriptGate = new Promise<void>(resolve => { releaseScript = resolve; });
  await firstLoad.route('**/assets/index-*.js', async route => {
    await scriptGate;
    await route.continue();
  });
  try {
    await firstLoad.goto('http://127.0.0.1:4187/?initial-shell-test=1', { waitUntil: 'commit' });
    const shell = firstLoad.locator('.catalogue-shell');
    await expect(shell).toBeVisible();
    const heading = shell.getByRole('heading', { name: 'Premium Handmade Crochet Gifts, Accessories & Cute Creations' });
    await expect(heading).toBeVisible();
    await expect(heading).toHaveCSS('font-weight', '700');
    await expect(shell.locator('header')).toHaveCSS('text-align', 'center');
    expect(await firstLoad.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await shell.getByText('Browse Luvia').click();
    await expect(shell.getByRole('link', { name: 'Collections', exact: true })).toBeVisible();
    releaseScript();
    await expect(firstLoad.getByRole('heading', { name: 'Shop the Collection' })).toBeVisible();
    await expect(shell).toHaveCount(0);
  } finally {
    releaseScript();
    await context.close();
  }
});

test('shop-the-look attribution survives product navigation and reaches cart items', async ({ page }) => {
  const state = await installMockSupabase(page);
  const product = state.products[0];
  state.categorySettings[product.category].coverImage = product.image_url;
  state.categorySettings[product.category].imageHotspots = [{ productId: product.id, x: 50, y: 50 }];
  await page.route('https://images.luviacreations.com/**', route => route.fulfill({
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="600" height="900" fill="#fdf6ec"/></svg>',
  }));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => false });
    Object.defineProperty(navigator, 'userAgent', { get: () => 'Analytics regression browser' });
    Object.defineProperty(navigator, 'userAgentData', { get: () => undefined });
    window.dataLayer = [];
    window.gtag = (...args: unknown[]) => { window.dataLayer?.push(args); };
  });
  await page.goto(`/collections/${product.category.toLowerCase()}/`);
  const look = page.getByRole('region', { name: `Shop the look: ${product.category}` });
  await look.getByRole('button', { name: `Explore ${product.name}, hotspot 1` }).click();
  await look.getByRole('link', { name: `View ${product.name}`, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: product.name, exact: true })).toBeVisible();
  const expected = { item_id: product.id, promotion_id: `shop_the_look:${product.category}`,
    promotion_name: `Shop this look: ${product.category}`, creative_slot: 'hotspot_1' };
  await expect.poll(() => page.evaluate(() => {
    const event = window.dataLayer?.find(value => Array.isArray(value) && value[1] === 'view_item');
    return Array.isArray(event) ? event[2].items[0] : null;
  })).toMatchObject(expected);
  await page.getByRole('button', { name: `Add to cart — ${product.name}`, exact: true }).click();
  await expect.poll(() => page.evaluate(() => {
    const event = window.dataLayer?.find(value => Array.isArray(value) && value[1] === 'add_to_cart');
    return Array.isArray(event) ? event[2].items[0] : null;
  })).toMatchObject(expected);
});

test('account deletion instructions are reachable without sign-in and linked from privacy', async ({ page }) => {
  await page.goto('/privacy-policy/');
  await expect(page.getByRole('heading', { name: 'The Luvia Android app' })).toBeVisible();
  await page.getByRole('link', { name: 'Request account and data deletion', exact: true }).click();
  await expect(page).toHaveURL(/\/account-deletion\/$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Delete your Luvia account' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Email an account-deletion request', exact: true }))
    .toHaveAttribute('href', 'mailto:hello@luviacreations.com?subject=Luvia%20account%20deletion');
  await expect(page.getByText(/not an immediate automated deletion/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('section anchors land below sticky controls on PWA launches, reloads and history navigation', async ({ page }) => {
  const expectAnchored = async (id: string) => {
    await expect.poll(() => page.locator(`#${id}`).evaluate(element => {
      const desired = Number.parseFloat(getComputedStyle(element).scrollMarginTop);
      return Math.abs(element.getBoundingClientRect().top - desired);
    })).toBeLessThan(3);
  };
  await page.route('**/rest/v1/products?*', async route => {
    await new Promise(resolve => setTimeout(resolve, 300));
    await route.fallback();
  });
  for (const id of ['collaborate', 'bulk-orders', 'products']) {
    await page.goto(`./?utm_source=pwa&utm_medium=app#${id}`);
    await expect(page.getByRole('button', { name: 'View Rose Charm' })).toBeAttached();
    await expectAnchored(id);
    expect(new URL(page.url()).search).toBe('?utm_source=pwa&utm_medium=app');
    await page.reload();
    await expectAnchored(id);
  }
  await page.evaluate(() => { location.hash = 'collaborate'; });
  await expectAnchored('collaborate');
  await page.evaluate(() => { location.hash = 'products'; });
  await expectAnchored('products');
  await page.goBack();
  await expect(page).toHaveURL(/#collaborate$/);
  await expectAnchored('collaborate');
  await page.goForward();
  await expectAnchored('products');
  await page.getByRole('button', { name: 'View Rose Charm' }).click();
  await expect(page.getByRole('heading', { name: 'Rose Charm', level: 1 })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/#products$/);
  await expectAnchored('products');
});

test('international enquiries are explained without offering overseas online checkout', async ({ page }) => {
  await page.goto('/faq/');
  await page.getByText('Can I order from outside India?', { exact: true }).click();
  await expect(page.getByText(/International orders are by enquiry, not online checkout/)).toBeVisible();
  await page.goto('/bulk-orders/');
  await expect(page.getByText(/Planning gifts for an overseas team or event/)).toBeVisible();
  await expect(page.getByLabel('Delivery country, city / postal code')).toBeVisible();
  await page.goto('/?checkout=cart');
  await expect(page.getByText(/Online checkout currently supports delivery within India/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Request an international quote' })).toHaveAttribute('href', '/international-quote/');
});

test('international quote page selects products and quantities and prepares email/WhatsApp destination requests', async ({ page }) => {
  await page.getByRole('button', { name: 'View Rose Charm' }).click();
  await page.getByRole('link', { name: 'Request an international quote', exact: true }).click();
  await expect(page).toHaveURL(/\/international-quote\/\?product=/);
  await expect(page.getByRole('heading', { level: 1, name: 'Request an international quote' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Product 1 Rose Charm' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Product 1 Rose Charm' })).toBeVisible();
  await page.getByLabel('Quantity 1', { exact: true }).fill('2');
  await page.getByRole('button', { name: 'Add another product' }).click();
  await page.getByRole('button', { name: 'Product 2 Select a product' }).click();
  const picker = page.getByRole('dialog', { name: 'Choose a product' });
  await expect(picker).toBeVisible();
  await expect(picker.getByRole('searchbox', { name: 'Search products' })).toBeVisible();
  expect(await picker.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await expect(picker.getByRole('button', { name: 'Rose Charm Already added' })).toBeDisabled();
  await picker.getByRole('searchbox', { name: 'Search products' }).fill('Rose');
  await expect(picker.getByRole('button', { name: 'Rose Charm Already added' })).toBeVisible();
  await picker.getByRole('searchbox', { name: 'Search products' }).clear();
  await picker.locator('section button:not([disabled])').first().click();
  await page.getByLabel('Quantity 2', { exact: true }).fill('3');
  for (const [label, value] of [
    ['Your name', 'Synthetic Quote Test'], ['Reply email', 'quote@example.test'],
    ['Country', 'United Kingdom'], ['City', 'London'],
    ['State / province / region (if applicable)', 'Greater London'], ['ZIP / postal code', 'SW1A 1AA'],
  ]) await page.getByRole('textbox', { name: label, exact: true }).fill(value);
  await page.getByRole('button', { name: 'Prepare quote request' }).click();
  const email = new URL((await page.getByRole('link', { name: 'Send via email' }).getAttribute('href'))!);
  const whatsapp = new URL((await page.getByRole('link', { name: 'Send via WhatsApp' }).getAttribute('href'))!);
  expect(email.pathname).toBe('orders@luviacreations.com');
  expect(whatsapp.origin).toBe('https://wa.me');
  expect(whatsapp.searchParams.get('text')).toBe(email.searchParams.get('body'));
  for (const text of ['Rose Charm x 2', ' x 3', 'Country: United Kingdom', 'City: London',
    'State / province / region: Greater London', 'ZIP / postal code: SW1A 1AA',
    'Phone / WhatsApp (optional): Not provided']) expect(email.searchParams.get('body')).toContain(text);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.getByRole('textbox', { name: 'City', exact: true }).fill('Oxford');
  await expect(page.getByRole('link', { name: 'Send via email' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Remove item 2' }).click();
  await expect(page.getByRole('button', { name: /^Product 2 / })).toHaveCount(0);
  await page.goto('/international-quote/');
  await expect(page.getByRole('form', { name: 'International quote request' })).toBeVisible();
  const footer = page.locator('footer');
  if (!(await footer.getByRole('link', { name: 'International quotes', exact: true }).isVisible())) {
    await footer.getByRole('button', { name: 'Help & information' }).click();
  }
  await expect(footer.getByRole('link', { name: 'International quotes', exact: true })).toHaveAttribute('href', '/international-quote/');
});

test('homepage and shared pages link to bulk gifting without duplicating the enquiry page', async ({ page }) => {
  for (const pathname of ['/', '/p/rose-charm/', '/collections/', '/featured/', '/about/', '/faq/']) {
    await page.goto(pathname);
    await expect(page.getByRole('region', { name: 'Create with Luvia', exact: true })).toHaveCount(1);
    const invitation = page.getByRole('region', { name: 'Bulk Orders & Corporate Gifting', exact: true });
    if (pathname === '/') {
      await expect(invitation).toHaveCount(0);
      const tiles = page.getByRole('region', { name: 'Explore gifting and customisation' });
      await expect(tiles.getByRole('link', { name: /Bulk orders & gifting/ })).toHaveAttribute('href', '/bulk-orders/');
    } else {
      await expect(invitation).toHaveCount(1);
      await expect(invitation.getByRole('link', { name: 'Explore bulk gifting' })).toHaveAttribute('href', '/bulk-orders/');
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  }
  await page.getByRole('link', { name: 'Explore bulk gifting', exact: true }).click();
  await expect(page.getByRole('form', { name: 'Bulk order email enquiry' })).toBeVisible();
  await expect(page.locator('#bulk-orders')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Explore bulk gifting' })).toHaveCount(0);
  await page.goto('/artisans/');
  await expect(page.locator('#bulk-orders, #collaborate')).toHaveCount(0);
});

test('home page opens a product page with current purchase actions', async ({ page }) => {
  await page.getByRole('button', { name: 'View Rose Charm' }).click();
  await expect(page).toHaveURL(/\/p\/rose-charm\/$/);
  await expect(page.getByRole('heading', { name: 'Rose Charm', level: 1 })).toBeVisible();
  const purchase = page.getByLabel('Product purchase actions', { exact: true });
  await expect(purchase).toBeVisible();
  await expect(page.getByRole('button', { name: 'Share this product' })).toBeVisible();
  await expect(purchase.getByRole('link', { name: 'Ask on WhatsApp' })).toBeVisible();
  await page.locator('summary').filter({ hasText: 'Delivery and returns' }).click();
  await expect(page.getByRole('link', { name: 'Request an international quote' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Making video', exact: true })).toHaveCount(0);
});

test('watch pages use compact branding with the shared header and footer and keep video deferred', async ({ page }) => {
  const state = await installMockSupabase(page);
  state.products[0].product_making_videos = {
    video_url: makingVideoUrl, poster_url: makingPosterUrl, duration_seconds: 2, width: 320, height: 180,
  };
  const headerBackground = await page.locator('header').evaluate(element => getComputedStyle(element).backgroundColor);
  const footerStyle = await page.locator('footer').evaluate(element => getComputedStyle(element).backgroundColor);
  const requests: string[] = [];
  page.on('request', request => { if (request.url() === makingVideoUrl) requests.push(request.url()); });
  await page.goto('/watch/rose-charm/', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Making Rose Charm', level: 1 })).toBeVisible();
  expect(await page.locator('header').evaluate(element => ({
    background: getComputedStyle(element).backgroundColor,
    logoWidth: element.querySelector('img')!.getBoundingClientRect().width,
  }))).toEqual({ background: headerBackground, logoWidth: 48 });
  const logo = (await page.getByRole('link', { name: 'Luvia Creations — home' }).boundingBox())!;
  if (page.viewportSize()!.width < 640) expect(logo.x).toBe(16);
  expect(await page.locator('footer').evaluate(element => getComputedStyle(element).backgroundColor)).toBe(footerStyle);
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
  await page.getByRole('button', { name: page.viewportSize()!.width < 640 ? 'Close navigation' : 'Close menu' }).click();
  const information = page.getByRole('button', { name: 'Help & information' });
  if (await information.isVisible()) {
    await information.click();
    await expect(information).toHaveAttribute('aria-expanded', 'true');
  }
  await expect(page.locator('footer').getByRole('link', { name: 'Contact on Instagram' })).toBeVisible();
  await expect(page.locator('main video')).toHaveAttribute('preload', 'none');
  expect(requests).toHaveLength(0);
});

test('video badges navigate to the video section and start muted playback after a tap', async ({ page }) => {
  const state = await installMockSupabase(page);
  state.products[0].product_making_videos = {
    video_url: makingVideoUrl, poster_url: state.products[0].image_url, duration_seconds: 2, width: 320, height: 180,
  };
  await page.route(makingVideoUrl, route => route.fulfill({
    contentType: 'video/mp4', body: makingVideoBytes,
  }));
  for (const route of ['/', '/featured/', '/collections/charms/']) {
    await page.goto(route);
    const card = page.getByRole('article', { name: 'Product: Rose Charm' });
    await card.getByRole('link', { name: 'Watch making video for Rose Charm' }).click();
    await expect(page).toHaveURL(/\/p\/rose-charm\/\?watch=making-video#making-video$/);
    const section = page.getByRole('region', { name: 'Making video', exact: true });
    await expect(section).toBeInViewport();
    await expect.poll(() => section.locator('video').evaluate(video => ({
      muted: video.muted, played: video.currentTime > 0,
    }))).toEqual({ muted: true, played: true });
  }
  await page.goto('/');
  await page.getByRole('region', { name: 'Featured products', exact: true })
    .getByRole('link', { name: 'Watch making video for Rose Charm' }).click();
  await expect(page.getByRole('region', { name: 'Making video', exact: true })).toBeInViewport();
  await expect.poll(() => page.locator('video').evaluate(video => video.currentTime)).toBeGreaterThan(0);
});

test('optional making video requests no media before a tap and plays inline without changing product photos', async ({ page }) => {
  const state = await installMockSupabase(page);
  state.products[0].product_making_videos = {
    video_url: makingVideoUrl, poster_url: makingPosterUrl, duration_seconds: 2, width: 320, height: 180,
  };
  const requests: string[] = [];
  page.on('request', request => {
    if (request.url() === makingVideoUrl) requests.push(request.url());
  });
  await page.route(makingPosterUrl, route => route.fulfill({ status: 200, contentType: 'image/png',
    body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z4l8AAAAASUVORK5CYII=', 'base64') }));
  await page.route(makingVideoUrl, route => route.fulfill({ status: 200, contentType: 'video/mp4',
    headers: { 'Accept-Ranges': 'bytes' }, body: makingVideoBytes }));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'View Rose Charm' }).click();
  const making = page.getByRole('region', { name: 'Making video', exact: true });
  await expect(making).toBeVisible();
  await expect(making.locator('video')).toHaveCount(1);
  await expect(making.locator('video')).toHaveAttribute('preload', 'none');
  await expect(making.getByRole('button', { name: 'Play making video for Rose Charm' })).toBeVisible();
  await expect(making.getByRole('img', { name: 'Preview of Rose Charm being made' })).toBeVisible();
  await expect.poll(() => making.locator('img').evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
  expect(await making.locator('img').evaluate(element =>
    element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))).toBe(false);
  await expect(making.locator('img')).toHaveAttribute('draggable', 'false');
  await page.evaluate(() => Object.defineProperty(navigator, 'share', {
    configurable: true,
    value: async (data: ShareData) => document.body.setAttribute('data-video-share-url', data.url ?? ''),
  }));
  await making.getByRole('button', { name: 'Share making video' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-video-share-url', /\/p\/[^/]+\/\?watch=making-video#making-video$/);
  await expect(making.locator('video')).toHaveCount(1);
  expect(requests).toHaveLength(0);
  const photos = await page.locator('img[alt^="Rose Charm"]').evaluateAll(images =>
    images.map(image => image.getAttribute('src')));
  await making.getByRole('button', { name: 'Play making video for Rose Charm' }).click();
  const video = making.locator('video');
  await expect(video).toHaveAttribute('src', makingVideoUrl);
  await expect(video).toHaveAttribute('preload', 'none');
  await expect(video).toHaveAttribute('controlslist', 'nodownload');
  await expect(video).toHaveAttribute('draggable', 'false');
  expect(await video.evaluate(element =>
    element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))).toBe(false);
  await expect(video).not.toHaveAttribute('autoplay', '');
  await expect.poll(() => video.evaluate(element => (element as HTMLVideoElement).currentTime), { timeout: 15_000 })
    .toBeGreaterThan(0);
  expect(requests.length).toBeGreaterThan(0);
  expect(await video.evaluate(element => (element as HTMLVideoElement).playsInline)).toBe(true);
  expect(await page.locator('img[alt^="Rose Charm"]').evaluateAll(images =>
    images.map(image => image.getAttribute('src')))).toEqual(photos);
  const sharedUrl = await page.locator('body').getAttribute('data-video-share-url');
  await page.goto(sharedUrl!);
  const sharedVideo = page.getByRole('region', { name: 'Making video', exact: true }).locator('video');
  await expect(sharedVideo).toBeVisible();
  await expect.poll(() => sharedVideo.evaluate(element => (element as HTMLVideoElement).currentTime),
    { timeout: 15_000 }).toBeGreaterThan(0);
  expect(await sharedVideo.evaluate(element => (element as HTMLVideoElement).muted)).toBe(true);
  await expect(page.getByRole('button', { name: 'Turn sound on' })).toBeVisible();
  const bounds = await sharedVideo.boundingBox();
  expect(bounds!.y).toBeGreaterThanOrEqual(0);
  expect(bounds!.y).toBeLessThan(300);
  const legacyUrl = new URL(sharedUrl!);
  legacyUrl.search = '';
  await page.goto(legacyUrl.href);
  await expect(page).toHaveURL(/#making-video$/);
  const legacyVideo = page.locator('#making-video video');
  await expect(legacyVideo).toBeVisible();
  await expect.poll(() => legacyVideo.evaluate(element => (element as HTMLVideoElement).currentTime),
    { timeout: 15_000 }).toBeGreaterThan(0);
});

test('making-video playback errors offer retry while purchase actions remain usable', async ({ page }) => {
  const state = await installMockSupabase(page);
  state.products[0].product_making_videos = {
    video_url: makingVideoUrl, poster_url: makingPosterUrl, duration_seconds: 2, width: 320, height: 180,
  };
  await page.route(makingPosterUrl, route => route.fulfill({ status: 204, body: '' }));
  await page.route(makingVideoUrl, route => route.fulfill({ status: 503, body: 'Unavailable' }));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'View Rose Charm' }).click();
  const making = page.getByRole('region', { name: 'Making video', exact: true });
  await making.getByRole('button', { name: 'Play making video for Rose Charm' }).click();
  await expect(making.getByRole('alert')).toContainText('could not be played');
  await making.getByRole('button', { name: 'Retry video' }).click();
  await expect(making.locator('video')).toHaveCount(1);
  await expect(making.getByRole('button', { name: 'Play making video for Rose Charm' })).toBeVisible();
  await expect(page.getByLabel('Product purchase actions', { exact: true }).getByRole('link', { name: 'Ask on WhatsApp' }))
    .toBeVisible();
});

test('private signed native video preview plays cross-origin without any bucket CORS headers', async ({ page }) => {
  const privateUrl = 'https://private-fixture.r2.cloudflarestorage.com/private/making-videos/review/video.mp4?X-Amz-Expires=300&X-Amz-Signature=fixture';
  const posterUrl = privateUrl.replace('video.mp4', 'poster.webp');
  const requests: string[] = [];
  await page.route(privateUrl, route => {
    requests.push(route.request().url());
    return route.fulfill({
      status: 200, contentType: 'video/mp4', body: makingVideoBytes,
      // Intentionally no Access-Control-Allow-Origin or other CORS headers.
      headers: { 'Cache-Control': 'private, no-store', 'Accept-Ranges': 'bytes' },
    });
  });
  await page.route(posterUrl, route => route.fulfill({
    status: 200, contentType: 'image/png',
    body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z4l8AAAAASUVORK5CYII=', 'base64'),
  }));
  // Match ProductVideoManager's native preview attributes; do not add crossorigin,
  // fetch media bytes in JS, or draw frames into a readable canvas.
  await page.evaluate(({ privateUrl, posterUrl }) => {
    const region = document.createElement('section');
    region.setAttribute('aria-label', 'Private preview CORS verification');
    const video = document.createElement('video');
    video.src = privateUrl; video.poster = posterUrl;
    video.controls = true; video.playsInline = true; video.preload = 'none';
    video.width = 320; video.height = 180;
    const play = document.createElement('button');
    play.textContent = 'Play private preview fixture';
    play.addEventListener('click', () => { void video.play(); });
    region.append(video, play); document.body.prepend(region);
  }, { privateUrl, posterUrl });
  const region = page.getByRole('region', { name: 'Private preview CORS verification' });
  const video = region.locator('video');
  await expect(video).not.toHaveAttribute('crossorigin');
  await region.getByRole('button', { name: 'Play private preview fixture' }).click();
  await expect.poll(() => video.evaluate(element => (element as HTMLVideoElement).currentTime), { timeout: 15_000 })
    .toBeGreaterThan(0);
  expect(requests.length).toBeGreaterThan(0);
  expect(await video.evaluate(element => (element as HTMLVideoElement).crossOrigin)).toBeNull();
});

test('cart drawer opens from the catalogue and starts the delivery flow', async ({ page }) => {
  const card = page.getByRole('article', { name: 'Product: Rose Charm' });
  await card.getByRole('button', { name: 'Add to cart — Rose Charm' }).click();
  await expect(page.getByRole('button', { name: 'Open cart with 1 item', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Open cart with 1 item', exact: true }).click();
  await expect(page.getByText('Rose Charm — Rose Pink')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue with delivery details' })).toBeVisible();
});

test('collection pages show products, sharing and the go-to-top button', async ({ page }) => {
  await page.goto('/collections/charms/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Handmade Charms', exact: true })).toBeVisible();
  await expect(page.getByRole('article', { name: 'Product: Rose Charm' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Share Charms collection' })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const goToTop = page.getByRole('button', { name: 'Go to top' });
  await expect(goToTop).toBeVisible();
  await goToTop.click({ timeout: 10_000 });
  await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 15_000 }).toBeLessThan(10);
});

test('feedback page keeps its storefront navigation and back-to-top control', async ({ page }) => {
  await page.goto('./?page=feedback', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Share feedback', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to shop' })).toHaveAttribute('href', '/');
  await page.evaluate(() => {
    document.body.style.minHeight = '4000px';
    window.scrollTo(0, 900);
  });
  const goToTop = page.getByRole('button', { name: 'Go to top' });
  await expect(goToTop).toBeVisible();
  await goToTop.click({ timeout: 10_000 });
  await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 15_000 }).toBeLessThan(10);
});

test('admin verification renews only on throttled visible activity and reports failures', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-01-01T12:00:00Z'));
  await installMockSupabase(page);
  let touches = 0;
  await page.route('**/rest/v1/rpc/touch_admin_session', async route => {
    touches += 1;
    if (touches === 3) await route.fulfill({ status: 500, json: { message: 'Activity service unavailable' } });
    else await route.fulfill({ json: true });
  });
  await page.goto('./#admin');
  await page.getByLabel('Email', { exact: true }).fill('admin@luvia.test');
  await page.getByLabel('Password', { exact: true }).fill('test-password');
  const firstTouch = page.waitForResponse('**/rest/v1/rpc/touch_admin_session');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await firstTouch;
  await expect(page.getByRole('heading', { name: 'Manage catalogue' })).toBeVisible();
  await expect.poll(() => touches).toBe(1);
  await page.getByRole('heading', { name: 'Manage catalogue' }).click();
  expect(touches).toBe(1);
  await page.clock.setFixedTime(new Date('2026-01-01T12:01:00Z'));
  const secondTouch = page.waitForResponse('**/rest/v1/rpc/touch_admin_session');
  await page.getByRole('heading', { name: 'Manage catalogue' }).click();
  await secondTouch;
  await expect.poll(() => touches).toBe(2);
  await page.clock.setFixedTime(new Date('2026-01-01T12:02:00Z'));
  await page.evaluate(() => Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' }));
  await page.getByRole('heading', { name: 'Manage catalogue' }).click();
  await page.waitForTimeout(100);
  expect(touches).toBe(2);
  await page.evaluate(() => { Reflect.deleteProperty(document, 'visibilityState'); });
  await page.getByRole('heading', { name: 'Manage catalogue' }).click();
  const activityAlert = page.getByRole('alert').filter({ hasText: 'Unable to extend admin verification' });
  await expect(activityAlert).toContainText('Activity service unavailable');
  await page.getByRole('heading', { name: 'Manage catalogue' }).click();
  await expect.poll(() => touches).toBe(4);
  await expect(activityAlert).toHaveCount(0);
});

test('product labour overrides and optional sale allocations persist independently', async ({ page }) => {
  const state = await installMockSupabase(page);
  let pricing: Record<string, string | number | null> = { profit_margin_percent: null, gst_percent: 5, time_spent: 90, time_unit: 'minutes',
    labour_rate: null, material_cost: 50, shipping_cost: 100, packaging_cost: 10, target_margin_percent: 35 };
  await page.route('**/rest/v1/products?*', async route => {
    if (route.request().method() !== 'GET') { await route.fallback(); return; }
    const url = new URL(route.request().url());
    const id = url.searchParams.get('id')?.replace('eq.', '');
    const products = state.products.filter(product => !id || product.id === id).map(product => ({
      ...product, product_profit_margins: product.id === 'product-1' ? pricing : null,
    }));
    await route.fulfill({ json: route.request().headers().accept?.includes('application/vnd.pgrst.object') ? products[0] : products });
  });

  await page.route('**/rest/v1/product_profit_margins*', async route => {
    pricing = { ...pricing, ...route.request().postDataJSON() };
    await route.fulfill({ json: null });
  });
  const sales: Record<string, unknown>[] = [];
  await page.route('**/rest/v1/seller_sales*', route => route.fulfill({ json: sales }));
  await page.route('**/rest/v1/business_expenses*', route => route.fulfill({ json: [] }));
  const orders: Record<string, unknown>[] = [];
  await page.route('**/rest/v1/rpc/create_seller_order', async route => {
    const body = route.request().postDataJSON();
    orders.push(body);
    sales.push({ ...body.p_items[0], id: 'allocation-sale', created_at: new Date().toISOString() });
    await route.fulfill({ json: 'saved-order' });
  });
  await page.goto('./#admin');
  await page.getByLabel('Email', { exact: true }).fill('admin@luvia.test');
  await page.getByLabel('Password', { exact: true }).fill('test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: /Manage products/ }).click();
  const product = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Rose Charm', exact: true }) });
  await product.getByRole('button', { name: /Price discovery/ }).click();
  await expect(product.getByText(/Labour cost per piece:/)).toHaveText('Labour cost per piece: ₹150');
  await page.getByLabel('Rose Charm labour rate per hour').fill('180');
  await expect(product.getByText(/Labour cost per piece:/)).toHaveText('Labour cost per piece: ₹270');
  await product.getByRole('button', { name: 'Save values for this product' }).click();
  await expect(product.getByText('Price discovery values saved for this product.')).toBeVisible();
  expect(pricing.labour_rate).toBe(180);
  await goToAdminSection(page, 'Sales');
  await expect(page.getByRole('button', { name: /Sales dashboard/ })).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Record sale', exact: true }).click();
  await page.getByLabel('Sale product', { exact: true }).selectOption('product-1');
  await expect(page.getByLabel('Sale labour rate per hour')).toHaveValue('180');
  await expect(page.getByLabel('Labour per piece (₹)', { exact: true })).toHaveValue('270');
  await page.getByLabel('Sale labour rate per hour').fill('200');
  await expect(page.getByLabel('Labour per piece (₹)', { exact: true })).toHaveValue('300');
  await expect(page.getByLabel('Marketing allocation (%)', { exact: true })).toHaveValue('15');
  await expect(page.getByLabel('Returns / damage allocation (%)', { exact: true })).toHaveValue('4');
  await expect(page.getByLabel('Overhead allocation (%)', { exact: true })).toHaveValue('5');
  await page.getByLabel('Marketing allocation (%)', { exact: true }).fill('0');
  await page.getByRole('button', { name: 'Save sale', exact: true }).click();
  await expect(page.getByText('Sale recorded.', { exact: true })).toBeVisible();
  expect(orders[0]).toMatchObject({ p_items: [expect.objectContaining({
    labour_cost: 300, labour_rate: 200, labour_time_spent: 90, labour_time_unit: 'minutes',
    marketing_percent: 0, returns_reserve_percent: 4, overhead_percent: 5,
  })] });
  await expect(page.getByTestId('sale-record-allocation-sale').getByText('Est. profit · margin (after allocations)', { exact: true })).toBeVisible();
  expect(pricing.labour_rate).toBe(180);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('recurring business expenses generate a due entry and can be paused and resumed', async ({ page }) => {
  await installMockSupabase(page);
  const expenses: Record<string, unknown>[] = [];
  const schedules: Record<string, unknown>[] = [];
  const creations: Record<string, unknown>[] = [];
  const toggles: Record<string, unknown>[] = [];
  await page.route('**/rest/v1/seller_sales*', route => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/business_expenses*', route => route.fulfill({ json: expenses }));
  await page.route('**/rest/v1/recurring_business_expenses*', route => route.fulfill({ json: schedules }));
  await page.route('**/rest/v1/rpc/create_recurring_business_expense', async route => {
    const body = route.request().postDataJSON(); creations.push(body);
    const next = new Date(`${body.start_date}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 14);
    schedules.push({ id: body.request_id, description: body.expense_description, category: body.expense_category,
      amount: body.expense_amount, notes: body.expense_notes, starts_on: body.start_date, ends_on: body.end_date,
      frequency_unit: body.repeat_unit, frequency_interval: body.repeat_interval, active: true,
      version: 1, next_due: next.toISOString().slice(0, 10) });
    expenses.push({ id: 'generated-expense', description: body.expense_description, expense_date: body.start_date,
      category: body.expense_category, amount: body.expense_amount, notes: body.expense_notes,
      recurring_expense_id: body.request_id, recurring_date: body.start_date });
    await route.fulfill({ json: body.request_id });
  });
  await page.route('**/rest/v1/rpc/set_recurring_business_expense_active', async route => {
    const body = route.request().postDataJSON(); toggles.push(body);
    expect(body.expected_version).toBe(schedules[0].version);
    schedules[0].active = body.enabled; schedules[0].version = Number(schedules[0].version) + 1;
    await route.fulfill({ json: body.schedule_id });
  });
  await page.goto('./#admin');
  await page.getByLabel('Email', { exact: true }).fill('admin@luvia.test');
  await page.getByLabel('Password', { exact: true }).fill('test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await goToAdminSection(page, 'Sales');
  await expect(page.getByRole('button', { name: /Sales dashboard/ })).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Business expenses', exact: true }).click();
  await page.getByRole('button', { name: 'Add recurring expense', exact: true }).click();
  await page.getByLabel('Recurring expense description').fill('Website hosting');
  await page.getByLabel('Recurring expense amount (INR)').fill('125.50');
  await page.getByLabel('Repeat every', { exact: true }).fill('2');
  await page.getByLabel('Frequency', { exact: true }).selectOption('weeks');
  await page.getByRole('button', { name: 'Save recurring expense', exact: true }).click();
  await expect(page.getByText('Recurring expense saved. Due entries appear in the expense list; future entries are automatic.', { exact: true })).toBeVisible();
  expect(creations).toHaveLength(1);
  expect(creations[0]).toMatchObject({ expense_amount: 125.5, repeat_interval: 2, repeat_unit: 'weeks', end_date: null });
  await expect(page.getByRole('button', { name: 'Edit expense Website hosting', exact: true })).toBeVisible();
  await expect(page.getByText(/Generated by a recurring schedule/)).toBeVisible();
  await page.getByRole('button', { name: 'Pause Website hosting', exact: true }).click();
  await expect(page.getByText('Schedule paused. Existing expenses are unchanged.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Resume Website hosting', exact: true }).click();
  await expect(page.getByText('Schedule resumed. Paused dates were skipped.', { exact: true })).toBeVisible();
  expect(toggles).toMatchObject([{ enabled: false, expected_version: 1 }, { enabled: true, expected_version: 2 }]);
  expect(expenses).toHaveLength(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});
