import { expect, test } from '@playwright/test';
import { installMockSupabase } from './mockSupabase';
import { buildContentPages } from '../scripts/content-pages.mjs';
import { toProduct } from '../scripts/prerender.mjs';
import storeContent from '../src/content/storeContent.json' with { type: 'json' };
import contentArticles from '../src/content/contentArticles.json' with { type: 'json' };
import styleGuide from '../src/content/styleGuide.json' with { type: 'json' };
import { productCollections } from '../src/utils/productCollections.js';

test('FAQ topic links survive refresh and keep answers accessible', async ({ page }) => {
  await installMockSupabase(page);
  for (const group of storeContent.faqGroups) {
    await page.goto('/faq/');
    await page.locator(`nav[aria-label="FAQ topics"] a[href="#${group.id}"]`).click();
    await expect(page.locator(`#${group.id}`)).toBeInViewport();
    await page.reload();
    await expect(page).toHaveURL(new RegExp(`#${group.id}$`));
    await expect(page.locator(`#${group.id}`)).toBeInViewport();
  }
  await page.goto('/faq/#payment-options');
  await expect(page.locator('#payment-options')).toHaveJSProperty('open', true);
  await expect(page.locator('#payment-options')).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('footer destinations stay correct and the desktop footer is compact', async ({ page }) => {
  await installMockSupabase(page);
  await page.goto('/faq/');
  const footer = page.getByRole('contentinfo');
  await footer.scrollIntoViewIfNeeded();
  if (page.viewportSize()!.width >= 1024) {
    expect((await footer.boundingBox())!.height).toBeLessThanOrEqual(480);
    expect((await page.locator('#collaborate').boundingBox())!.height).toBeLessThanOrEqual(190);
  } else {
    await footer.getByRole('button', { name: 'Help & information' }).click();
  }
  const links = await footer.getByRole('navigation', { name: 'Store information' }).getByRole('link').evaluateAll(nodes =>
    nodes.map(node => ({ href: node.getAttribute('href')!, label: node.textContent!.trim() })));
  const expected: Record<string, string> = {
    '/collections/': 'Explore our handmade collections',
    ...Object.fromEntries(productCollections.map(collection => [collection.path, collection.title])),
    '/style-guide/': 'Crochet Style Guide',
    '/crochet-gift-guide/': storeContent.giftGuide.title,
    '/customer-love/': 'Customer Love', '/about/': `${storeContent.brandStory.title}™`,
    '/faq/': 'Ordering, delivery & care FAQ', '/bulk-orders/': 'Bulk Orders & Corporate Gifting',
    '/international-quote/': 'Request an international quote', '/terms-and-conditions/': 'Terms & Conditions',
    '/privacy-policy/': 'Privacy Policy', '/return-policy/': 'Return and Refund Policy',
  };
  for (const link of links) {
    await page.goto('/faq/');
    await footer.scrollIntoViewIfNeeded();
    const toggle = footer.getByRole('button', { name: 'Help & information' });
    if (await toggle.isVisible()) await toggle.click();
    const destination = new URL(link.href, page.url());
    await footer.getByRole('navigation', { name: 'Store information' }).getByRole('link', { name: link.label, exact: true }).click();
    await expect(page).toHaveURL(destination.href);
    if (destination.hash) await expect(page.locator(destination.hash)).toBeInViewport();
    else {
      expect(expected[destination.pathname], `Unreviewed footer destination ${destination.pathname}`).toBeTruthy();
      await expect(page.locator('main h1')).toHaveText(expected[destination.pathname]);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  }
  await page.goto('/faq/');
  await footer.getByRole('link', { name: 'Share feedback', exact: true }).click();
  await expect(page.getByRole('form', { name: 'Share feedback form' })).toBeVisible();
});

test('policy contents links reach readable sections without changing pages', async ({ page }) => {
  await installMockSupabase(page);
  for (const path of ['/terms-and-conditions/', '/privacy-policy/', '/account-deletion/', '/return-policy/']) {
    await page.goto(path);
    const contents = page.getByRole('navigation', { name: 'On this page' });
    const link = contents.getByRole('link').first();
    const href = await link.getAttribute('href');
    await link.click();
    await expect(page).toHaveURL(new RegExp(`${path}${href}$`));
    await expect(page.locator(href!)).toBeInViewport();
    await page.reload();
    await expect(page.locator(href!)).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  }
});

test('gajra styling guide shows its featured photo and clear sections without mobile overflow', async ({ page }) => {
  const state = await installMockSupabase(page);
  state.products[0].name = 'Rose Gajra';
  state.products[0].public_slug = 'ivory-rose-gajra';
  await page.goto('/style-guide/how-to-style-crochet-gajra/');
  const article = contentArticles.find(item => item.path === '/style-guide/how-to-style-crochet-gajra/')!;
  await expect(page.getByText('Updated December 2026')).toBeVisible();
  await expect(page.getByRole('img', { name: article.heroImage!.alt })).toBeVisible();
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', article.heroImage!.src);
  await expect.poll(async () => page.locator('script[type="application/ld+json"]').first().evaluate(node => JSON.parse(node.textContent!)['@type'])).toBe('Article');
  await expect(page.getByRole('heading', { name: 'Gajra styling questions' })).toBeVisible();
  for (const section of article.sections!) {
    const productLinks = section.links.filter(link => link.href.startsWith('/p/'));
    for (const link of productLinks) {
      const cta = page.locator(`a.product-link[href="${link.href}"]`);
      await expect(cta).toBeVisible();
      await expect(cta).toContainText(link.label);
      await expect(cta).toContainText('Shop');
      await expect(cta).toHaveClass(/product-link/);
      expect(await cta.evaluate(anchor => anchor.closest('.styling-image-column') !== null)).toBe(true);
      const ctaLayout = await cta.evaluate(anchor => {
        const image = anchor.closest('.styling-image-column')!.querySelector('img')!.getBoundingClientRect();
        const button = anchor.getBoundingClientRect();
        return {
          imageBottom: image.bottom,
          buttonTop: button.top,
          imageWidth: image.width,
          buttonWidth: button.width,
          buttonHeight: button.height,
        };
      });
      expect(ctaLayout.buttonTop).toBeGreaterThan(ctaLayout.imageBottom);
      expect(ctaLayout.buttonHeight).toBeGreaterThanOrEqual(44);
      expect(ctaLayout.buttonWidth).toBeGreaterThanOrEqual(ctaLayout.imageWidth * (productLinks.length > 1 ? 0.45 : 0.95));
    }
  }
  for (const section of article.sections!) {
    await expect(page.getByRole('heading', { name: section.title, exact: true })).toBeVisible();
    for (const link of section.links) {
      const sectionLink = link.href.startsWith('/p/')
        ? page.locator(`a.product-link[href="${link.href}"]`)
        : page.getByRole('link', { name: link.label, exact: true });
      await expect(sectionLink).toHaveAttribute('href', link.href);
    }
  }
  if ((page.viewportSize()?.width ?? 0) >= 1024) {
    const layout = await page.locator('main article section').filter({ hasText: article.sections![0].title }).first().evaluate(section => {
      const text = section.querySelector('.styling-text')!.getBoundingClientRect();
      const image = section.querySelector('figure')!.getBoundingClientRect();
      return { textRight: text.right, imageLeft: image.left };
    });
    expect(layout.imageLeft).toBeGreaterThan(layout.textRight);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('style hub links to finished guides with no empty destinations or horizontal overflow', async ({ page }) => {
  const state = await installMockSupabase(page);
  state.products[0].name = 'Mogra Gajra';
  state.products[0].public_slug = 'og-mogra-gajra';
  await page.goto('/style-guide/');
  await expect(page.getByRole('heading', { level: 1, name: 'Crochet Style Guide' })).toBeVisible();
  await expect(page).toHaveTitle('Crochet Style Guide: How to Wear Handmade Pieces | Luvia');
  await expect.poll(async () => page.locator('script[type="application/ld+json"]').first().evaluate(node => JSON.parse(node.textContent!)['@type'])).toBe('CollectionPage');
  const guides = page.getByRole('navigation', { name: 'Explore guides' });
  await expect(guides.getByRole('link')).toHaveCount(styleGuide.tiles.length);
  await expect(guides.getByRole('img', { name: 'Crochet gajra worn in a bun' })).toBeVisible();
  await expect(guides.getByRole('link', { name: /Gift guide: by budget and occasion/ })).toHaveAttribute('href', '/crochet-gift-guide/');
  await expect(page.getByRole('navigation', { name: 'Explore by occasion' }).getByRole('link')).toHaveCount(4);
  const collections = page.getByRole('navigation', { name: 'Shop style guide collections' });
  await expect(collections.getByRole('link')).toHaveCount(styleGuide.collections.length);
  await expect(collections.getByRole('link', { name: 'Crochet Scrunchies' })).toHaveAttribute('href', '/collections/crochet-scrunchies/');
  await expect(guides.getByRole('img', { name: 'Crochet watermelon keychain, a handmade gift idea' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await guides.getByRole('link', { name: /How to style a crochet gajra/ }).click();
  await expect(page).toHaveURL(/\/style-guide\/how-to-style-crochet-gajra\/$/);
  await expect(page.getByRole('heading', { name: 'Mogra around a bun' })).toBeVisible();
});

test('style hub stays useful without JavaScript or catalogue photos', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL, viewport: { width: 320, height: 640 } });
  try {
    const page = await context.newPage();
    await page.route('**/style-guide/', route => route.fulfill({
      contentType: 'text/html', body: buildContentPages([], '919205907350').get('/style-guide/')!,
    }));
    await page.goto('/style-guide/');
    const guides = page.getByRole('navigation', { name: 'Explore guides' });
    await expect(guides.getByRole('link')).toHaveCount(styleGuide.tiles.length);
    await expect(guides.getByRole('link', { name: /How to style a crochet gajra/ })).toHaveAttribute('href', '/style-guide/how-to-style-crochet-gajra/');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  } finally {
    await context.close();
  }
});

test('all additional style guides render for mobile and desktop without horizontal overflow', async ({ page }) => {
  await installMockSupabase(page);
  const guides = contentArticles.filter(article =>
    article.path.startsWith('/style-guide/') && article.path !== '/style-guide/how-to-style-crochet-gajra/');
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const article of guides) {
      await page.goto(article.path);
      await expect(page.getByRole('heading', { level: 1, name: article.title })).toBeVisible();
      await expect(page.getByRole('heading', { name: article.faqHeading! })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    }
  }
});

test('prerendered gajra photo fits its column without JavaScript', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL, viewport: { width: 320, height: 640 } });
  try {
    const page = await context.newPage();
    const rose = toProduct({
      id: 'rose', public_slug: 'ivory-rose-gajra', name: 'Rose Gajra', category: 'Hair Accessories',
      description: 'Crochet rose gajra.', price: 449, in_stock: true,
      image_url: 'https://images.luviacreations.com/products/admin/rose.webp', product_variants: [],
    });
    await page.route('**/style-guide/how-to-style-crochet-gajra/', route => route.fulfill({
      contentType: 'text/html', body: buildContentPages([rose], '919205907350').get('/style-guide/how-to-style-crochet-gajra/')!,
    }));
    await page.goto('/style-guide/how-to-style-crochet-gajra/');
    const article = contentArticles.find(item => item.path === '/style-guide/how-to-style-crochet-gajra/')!;
    const image = await page.getByRole('img', { name: article.heroImage!.alt }).boundingBox();
    expect(image).not.toBeNull();
    expect(image!.height).toBeCloseTo(image!.width, 0);
    expect(image!.height).toBeLessThan(320);
    const header = page.getByRole('banner');
    await expect(header.locator('a[href="/style-guide/"]')).toHaveCount(1);
    await expect(header.locator('a[href="/privacy-policy/"]')).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('gift guide is readable in initial HTML without JavaScript', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL, viewport: { width: 320, height: 640 } });
  try {
    const page = await context.newPage();
    const guide = storeContent.giftGuide;
    const muffler = toProduct({
      id: 'muffler', public_slug: 'handmade-maroon-crochet-muffler', name: 'Crochet Muffler',
      category: 'Wearables', price: 1199, in_stock: true,
      image_url: 'https://images.luviacreations.com/products/admin/muffler.webp', product_variants: [],
    });
    await page.route('**/crochet-gift-guide/', route => route.fulfill({
      contentType: 'text/html', body: buildContentPages([muffler], '919205907350').get(guide.path)!,
    }));
    await page.goto(guide.path);
    await expect(page.getByRole('heading', { level: 1, name: guide.title })).toBeVisible();
    for (const section of guide.sections) await expect(page.getByText(section.text, { exact: true })).toBeVisible();
    const winter = page.getByRole('heading', { name: 'Christmas and winter gifts' }).locator('..');
    const pick = winter.getByRole('link', { name: /Crochet Muffler/ });
    await expect(pick).toHaveAttribute('href', '/p/handmade-maroon-crochet-muffler/');
    await expect(pick.locator('img')).toHaveAttribute('src', /muffler-w160\.webp$/);
    expect((await pick.locator('img').boundingBox())?.width).toBe(64);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `https://luviacreations.com${guide.path}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  } finally {
    await context.close();
  }
});

test('gift picks show compact linked thumbnails without overflow', async ({ page }) => {
  const state = await installMockSupabase(page);
  Object.assign(state.products[0], {
    public_slug: 'handmade-maroon-crochet-muffler',
    name: 'Crochet Muffler',
    price: 1199,
  });
  await page.goto('/crochet-gift-guide/');
  const winter = page.getByRole('heading', { name: 'Christmas and winter gifts' }).locator('..');
  const pick = winter.getByRole('link', { name: /Crochet Muffler/ });
  await expect(pick).toBeVisible();
  await expect(pick).toHaveAttribute('href', /\/p\/handmade-maroon-crochet-muffler\/$/);
  await expect(pick).toContainText('₹1,199');
  const image = pick.locator('img');
  await expect(image).toBeVisible();
  await expect(image).toHaveAttribute('loading', 'lazy');
  const bounds = await image.boundingBox();
  expect(bounds?.width).toBe(64);
  expect(bounds?.height).toBe(64);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await pick.click();
  await expect(page).toHaveURL(/\/p\/handmade-maroon-crochet-muffler\/$/);
});

test('gift pairings show linked thumbnails without overflow', async ({ page }) => {
  const state = await installMockSupabase(page);
  const original = state.products[0];
  Object.assign(original, { public_slug: 'ivory-rose-gajra', name: 'Rose Gajra', price: 449 });
  state.products.push({
    ...original, id: 'rose-pin', name: 'Rose Pin', price: 249,
    product_variants: original.product_variants.map(variant => ({ ...variant, id: `${variant.id}-pin`, product_id: 'rose-pin' })),
    ...{ public_slug: 'red-rose-bun-pin' },
  });
  await page.goto('/handmade-gifts-by-budget/');
  const pairing = page.getByRole('heading', { name: 'Rose gajra and bun pin' }).locator('..');
  const pick = pairing.getByRole('link', { name: /Rose Gajra/ });
  await expect(pairing.locator('img')).toHaveCount(2);
  await expect(pick).toHaveAttribute('href', /\/p\/ivory-rose-gajra\/$/);
  await expect(pick.locator('img')).toHaveAttribute('loading', 'lazy');
  expect((await pick.locator('img').boundingBox())?.width).toBe(64);
  await expect(pairing).toContainText('when bought separately');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await pick.click();
  await expect(page).toHaveURL(/\/p\/ivory-rose-gajra\/$/);
});

test('focused collections show only matching products and useful answers', async ({ page }) => {
  const state = await installMockSupabase(page);
  state.categories.push('Hair Accessories');
  state.categorySettings['Hair Accessories'] = { priority: 1, subcollections: [{
    id: 'gajra', slug: 'crochet-gajra', title: 'Crochet Gajra', description: 'Find gajras.', visible: true,
    productIds: [state.products[0].id], metaTitle: 'Crochet Gajra for Hair | Luvia', coverImage: '',
    questions: [['How do I style a crochet gajra?', 'Arrange it around a bun with pins.']],
  }] };
  Object.assign(state.products[0], {
    public_slug: 'ivory-rose-gajra', name: 'Rose Gajra', category: 'Hair Accessories',
  });
  state.products.push({
    ...state.products[0], id: 'scrunchie', name: 'Scrunchie',
    product_variants: state.products[0].product_variants.map(variant => ({ ...variant, id: `${variant.id}-scrunchie`, product_id: 'scrunchie' })),
    ...{ public_slug: 'lilac-ruffle-scrunchie' },
  });
  state.products.push({
    ...state.products[0], id: 'other-gajra', name: 'Mogra Gajra',
    image_url: 'https://images.luviacreations.com/products/admin/mogra.webp',
    product_variants: state.products[0].product_variants.map(variant => ({ ...variant, id: `${variant.id}-gajra`, product_id: 'other-gajra',
      image_url: 'https://images.luviacreations.com/products/admin/mogra.webp' })),
    ...{ public_slug: 'mogra-gajra' },
  });
  state.categorySettings['Hair Accessories'].subcollections![0].productIds.push('other-gajra');
  await page.goto('/collections/hair-accessories/');
  const tile = page.getByRole('region', { name: 'Shop Hair Accessories by type' }).getByRole('link', { name: /Crochet Gajra/ });
  await expect(tile).toBeVisible();
  await expect(tile.locator('img')).toHaveCount(2);
  const collage = await tile.locator('img').first().locator('..').boundingBox();
  expect(collage?.width).toBeCloseTo(collage!.height, 0);
  await tile.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Crochet Gajra' })).toBeVisible();
  await expect(page).toHaveTitle('Crochet Gajra for Hair | Luvia');
  await expect(page.getByText('Rose Gajra', { exact: true })).toBeVisible();
  await expect(page.getByText('Scrunchie', { exact: true })).toHaveCount(0);
  await page.getByText('How do I style a crochet gajra?').click();
  await expect(page.getByText(/Arrange it around a bun/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('budget gifts keep navigation, expansion and variant-aware cart actions usable', async ({ page }) => {
  const state = await installMockSupabase(page);
  const original = state.products[0];
  state.products.push(...Array.from({ length: 6 }, (_, index) => ({
    ...original, id: `budget-${index}`, name: `Budget gift ${index}`,
    product_variants: original.product_variants.map(variant =>
      ({ ...variant, id: `${variant.id}-budget-${index}`, product_id: `budget-${index}` })),
  })));
  await page.goto('/handmade-gifts-by-budget/');
  const first = page.locator('#budget-500');
  await expect(first.locator('li:visible')).toHaveCount(6);
  const details = first.locator('details');
  await details.locator('summary').click();
  await expect(first.locator('li:visible')).toHaveCount(7);
  await details.locator('summary').click();
  for (const maximum of [1000, 2000, 500]) {
    await page.locator(`nav[aria-label="Choose a gift budget"] a[href="#budget-${maximum}"]`).click();
    await expect(page).toHaveURL(new RegExp(`#budget-${maximum}$`));
    await expect(page.locator(`#budget-${maximum}`)).toBeInViewport();
    await page.reload();
    await expect(page.locator(`#budget-${maximum}`)).toBeInViewport();
    await expect(page).toHaveURL(new RegExp(`#budget-${maximum}$`));
  }
  await first.getByRole('button', { name: 'Add to cart — Rose Charm', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Rose Charm', exact: true });
  await expect(dialog.getByRole('heading', { name: 'Choose a variant' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Add to cart — Rose Charm', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Added! — Rose Charm', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close product details' }).click();
  await expect(page.getByRole('button', { name: 'Open cart with 1 item', exact: true })).toBeVisible();
  await expect(first.getByRole('button', { name: 'Add to cart — Rose Charm (1 in cart)', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('budget gifts have compact cards and working navigation without JavaScript', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL, viewport: { width: 320, height: 640 } });
  try {
    const page = await context.newPage();
    const gifts = Array.from({ length: 7 }, (_, index) => ({
      id: `gift-${index}`, name: `Gift ${index}`, category: 'Gifts', price: 100 + index, variants: [],
      image: '/images/luvia-logo-160.webp', inStock: true,
    }));
    const path = '/handmade-gifts-by-budget/';
    await page.route('**/handmade-gifts-by-budget/', route => route.fulfill({
      contentType: 'text/html', body: buildContentPages(gifts, '919205907350').get(path)!,
    }));
    await page.goto(path);
    const first = page.locator('#budget-500');
    await expect(first.locator('li:visible')).toHaveCount(6);
    await first.locator('summary').click();
    await expect(first.locator('li:visible')).toHaveCount(7);
    await expect(first.getByRole('link', { name: 'Choose options for Gift 0' })).toHaveAttribute('href', '/p/gift-0/');
    await page.locator('nav[aria-label="Choose a gift budget"] a[href="#budget-2000"]').click();
    await expect(page.locator('#budget-2000')).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  } finally {
    await context.close();
  }
});

test('gift guide is reachable from navigation and links to current gift collections', async ({ page }) => {
  await installMockSupabase(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Guides' }).click();
  await expect(page).toHaveURL(/\/style-guide\/$/);
  await page.getByRole('navigation', { name: 'Explore guides' }).getByRole('link', { name: /Gift guide: by budget and occasion/ }).click();
  await expect(page).toHaveURL(/\/crochet-gift-guide\/$/);
  await expect(page.getByRole('heading', { level: 1, name: storeContent.giftGuide.title })).toBeVisible();
  await expect(page).toHaveTitle(storeContent.giftGuide.metaTitle);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', storeContent.giftGuide.description);
  const main = page.getByRole('main');
  await expect(main.getByRole('link', { name: 'Enquire about bulk orders and corporate gifting' })).toHaveAttribute('href', '/bulk-orders/');
  await expect(main.getByRole('link', { name: 'Read customer stories' })).toHaveAttribute('href', '/customer-love/');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await main.getByRole('link', { name: 'Explore current collections' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Explore our handmade collections' })).toBeVisible();
});

for (const guide of [
  { name: 'gift guide', path: storeContent.giftGuide.path, links: 17 },
  { name: 'gajra styling guide', path: '/style-guide/how-to-style-crochet-gajra/', links: 14 },
]) test(`every ${guide.name} content link reaches its page or specific section`, async ({ page }) => {
  const state = await installMockSupabase(page);
  if (guide.name === 'gajra styling guide') {
    const gajra = state.products[0];
    gajra.name = 'OG Mogra Gajra';
    gajra.public_slug = 'og-mogra-gajra';
    gajra.category = 'Hair Accessories';
    state.categories.push('Hair Accessories');
    state.categorySettings['Hair Accessories'] = { priority: 40 };
    const rose = { ...gajra, id: 'rose-gajra', name: 'Rose Gajra', public_slug: 'ivory-rose-gajra',
      product_variants: gajra.product_variants.map(variant =>
        ({ ...variant, id: `${variant.id}-rose`, product_id: 'rose-gajra' })) };
    state.products.push(rose);
    for (const [slug, name, category] of [
      ['lilac-ruffle-scrunchie', 'Ruffle Scrunchie', 'Hair Accessories'],
      ['red-rose-bun-pin', 'Red Rose Bun Pin', 'Hair Accessories'],
      ['rose-tassel-hair-clip', 'Rose Tassel Hair Clip', 'Hair Accessories'],
      ['bell-anklet', 'Bell Anklet', 'Anklets'],
    ]) state.products.push({ ...gajra, id: slug, name, category, public_slug: slug,
      product_variants: gajra.product_variants.map(variant => ({ ...variant, id: `${variant.id}-${slug}`, product_id: slug })) });
    state.categories.push('Anklets');
    state.categorySettings.Anklets = { priority: 50 };
  }
  await page.goto(guide.path);
  await expect(page.locator('main article a')).toHaveCount(guide.links);
  const links = await page.locator('main article a').evaluateAll(nodes =>
    nodes.map(node => ({ label: node.getAttribute('aria-label') ?? node.textContent!.trim(), href: node.getAttribute('href')! })));
  for (const [index, link] of links.entries()) {
    await page.goto(guide.path);
    const destination = new URL(link.href, page.url());
    await expect(page.locator('main article a')).toHaveCount(guide.links);
    await page.locator('main article a').nth(index).click();
    await expect(page).toHaveURL(destination.href);
    await expect(page.locator('main h1')).toBeVisible();
    if (destination.pathname === '/p/og-mogra-gajra/') await expect(page.locator('main h1')).toHaveText('OG Mogra Gajra');
    if (destination.pathname === '/p/ivory-rose-gajra/') await expect(page.locator('main h1')).toHaveText('Rose Gajra');
    if (destination.hash) {
      const target = page.locator(destination.hash);
      await expect(target).toBeInViewport();
      if (destination.pathname === '/faq/') await expect(target).toHaveJSProperty('open', true);
      if (destination.hash === '#materials-sizing-care') {
        await expect(page.locator('#product-care')).toHaveJSProperty('open', true);
      }
      await page.reload();
      await expect(target).toBeInViewport();
      if (destination.pathname === '/faq/') await expect(target).toHaveJSProperty('open', true);
    }
    await expect(page).toHaveURL(destination.href);
  }
});

test('initial Collections HTML keeps compact branding and fixed mobile navigation before JavaScript', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const html = buildContentPages([], '919205907350').get('/collections/')!;
  await page.route('**/collections/', route => route.fulfill({ contentType: 'text/html', body: html }));
  await page.goto('/collections/');
  await expect(page.locator('header .brand')).toHaveText('Luvia Creations');
  expect((await page.locator('header img').boundingBox())!.width).toBe(48);
  await expect(page.getByRole('navigation', { name: 'Main navigation', exact: true })).toBeHidden();
  const navigation = page.getByRole('navigation', { name: 'Mobile navigation', exact: true });
  await expect(navigation).toBeInViewport({ ratio: 1 });
  await expect(navigation.getByRole('link', { name: 'Collections' })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('contentinfo').scrollIntoViewIfNeeded();
  await expect(navigation).toBeInViewport({ ratio: 1 });
  expect(await navigation.evaluate(element => getComputedStyle(element).position)).toBe('fixed');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('founder portrait loads in the homepage introduction and full About story', async ({ page }) => {
  await installMockSupabase(page);
  for (const path of ['/', '/about/']) {
    await page.goto(path);
    const portrait = page.getByRole('img', { name: 'Tanushree Mithal, founder of Luvia Creations', exact: true });
    await expect(portrait).toBeVisible();
    await expect.poll(() => portrait.evaluate(image => image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0)).toBe(true);
    await expect(portrait).toHaveAttribute('src', path === '/' ? '/tanushree-mithal-small.webp' : '/tanushree-mithal.webp');
    await expect(portrait).toHaveAttribute('draggable', 'false');
    expect(await portrait.evaluate(image => {
      const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      image.dispatchEvent(event);
      return event.defaultPrevented;
    })).toBe(true);
    expect(await portrait.evaluate(image => getComputedStyle(image).userSelect)).toBe('none');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()!.width);
  }
});

test('FAQ explains AI imagery and offers actual product photo clarification', async ({ page }) => {
  await installMockSupabase(page);
  await page.goto('/faq/');
  const question = page.getByText('Are your product images generated using AI?', { exact: true });
  await question.click();
  await expect(page.getByText(/Some lifestyle and styled images/)).toBeVisible();
  await expect(page.getByText(/Some lifestyle and styled images/)).toContainText('actual product photograph');
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
});

test('footer displays Gurugram and payment network logos without mobile overflow', async ({ page }) => {
  await installMockSupabase(page);
  await page.goto('/');
  const footer = page.getByRole('contentinfo');
  await footer.scrollIntoViewIfNeeded();
  if (page.viewportSize()!.width < 768) {
    await expect(footer.getByText('Gurugram, Haryana, India', { exact: true })).toBeHidden();
  } else {
    await expect(footer.getByText('Gurugram, Haryana, India', { exact: true })).toBeVisible();
  }
  const payments = footer.getByRole('region', { name: 'Payment methods' });
  for (const name of ['UPI', 'Visa', 'Mastercard', 'RuPay']) {
    const image = payments.getByRole('img', { name, exact: true });
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate(node => {
      const element = node as HTMLImageElement;
      return element.complete && element.naturalWidth > 0;
    })).toBe(true);
  }
  await expect(payments).toContainText('Available payment methods are shown at checkout.');
  if (page.viewportSize()!.width >= 768) await expect(payments.getByText('Wallet', { exact: true })).toBeVisible();
  else {
    await expect(payments.getByText('Wallet', { exact: true })).toBeHidden();
    const logos = await payments.getByRole('img').all();
    const boxes = await Promise.all(logos.map(logo => logo.boundingBox()));
    expect(new Set(boxes.map(box => Math.round(box!.y + box!.height / 2))).size).toBe(1);
    await page.setViewportSize({ width: 320, height: 640 });
    expect((await footer.boundingBox())!.height).toBeLessThan(320);
  }
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('hamburger menu reaches collaboration contact on home and information pages', async ({ page }) => {
  await installMockSupabase(page);
  for (const path of ['/', '/about/']) {
    await page.goto(path);
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await page.getByRole('navigation', { name: 'Main navigation' })
      .getByRole('link', { name: 'Collaborate with us' }).click();
    await expect(page.getByRole('navigation', { name: 'Main navigation' })).toHaveCount(0);
    const section = page.getByRole('region', { name: 'Create with Luvia' });
    await expect(section).toBeInViewport();
    await expect(section).toContainText('not an announcement of open jobs');
    for (const name of ['Makers', 'Creators', 'Partners']) {
      await expect(section.getByRole('heading', { name, exact: true })).toBeVisible();
    }
    await expect(page.getByRole('link', { name: 'Work with Luvia', includeHidden: true })).toHaveAttribute('href', '#collaborate');
    const link = section.getByRole('link', { name: 'Introduce yourself' });
    const url = new URL(await link.getAttribute('href') ?? '');
    expect(url.origin).toBe('https://wa.me');
    expect(url.searchParams.get('text')).toContain('maker, content creator or partner');
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  }
});

test('trademark appears on the footer logo and prominent brand headings', async ({ page }) => {
  await installMockSupabase(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Create with Luvia', exact: true })).toHaveText('Create with Luvia™');
  await expect(page.getByRole('heading', { name: storeContent.brandStory.teaser.title, exact: true })).toHaveText(`${storeContent.brandStory.teaser.title}™`);
  await page.setViewportSize({ width: 1280, height: 800 });
  const logo = page.getByRole('contentinfo').getByRole('link', { name: 'Luvia Creations home' });
  const mark = logo.locator('[aria-hidden="true"]');
  await expect(mark).toBeVisible();
  await expect(mark).toHaveText('™');
  const imageBox = await logo.locator('img').boundingBox();
  const markBox = await mark.boundingBox();
  expect(Math.abs(markBox!.x + markBox!.width / 2 - (imageBox!.x + imageBox!.width))).toBeLessThan(2);
  expect(markBox!.y).toBeLessThan(imageBox!.y + imageBox!.height / 2);
  await page.goto('/about/');
  await expect(page.getByRole('heading', { name: storeContent.brandStory.title, exact: true })).toHaveText(`${storeContent.brandStory.title}™`);
});

test('store pages reflect added, renamed and removed admin categories without hardcoded links', async ({ page }) => {
  const state = await installMockSupabase(page);
  await page.goto('/collections/');
  const collections = page.getByRole('navigation', { name: 'Explore collections' });
  await expect(collections.getByRole('link', { name: 'Charms', exact: true })).toBeVisible();
  state.categories.push('Gift Sets');
  state.categorySettings['Gift Sets'] = { priority: 1 };
  await expect(page.getByRole('button', { name: 'Refresh catalogue' })).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForLoadState('networkidle');
  await expect(collections.getByRole('link', { name: 'Gift Sets', exact: true })).toHaveCount(0);
  state.products[0].category = 'Gift Sets';
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(collections.getByRole('link', { name: 'Gift Sets', exact: true })).toHaveAttribute('href', '/collections/gift-sets/');
  await collections.getByRole('link', { name: 'Gift Sets', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Handmade Gift Sets', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Rose Charm', exact: true })).toBeVisible();
  state.categories = state.categories.map(category => category === 'Gift Sets' ? 'Gift Bundles' : category);
  delete state.categorySettings['Gift Sets'];
  state.categorySettings['Gift Bundles'] = { priority: 1 };
  state.products[0].category = 'Gift Bundles';
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByRole('alert')).toContainText('no longer available');
  await page.getByRole('navigation', { name: 'Explore collections' }).getByRole('link', { name: 'Gift Bundles', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Handmade Gift Bundles', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Rose Charm', exact: true })).toBeVisible();
  state.categories = state.categories.filter(category => category !== 'Gift Bundles');
  delete state.categorySettings['Gift Bundles'];
  state.products[0].category = 'Charms';
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByRole('alert')).toContainText('no longer available');
  await expect(page.getByRole('heading', { name: 'Rose Charm', exact: true })).toHaveCount(0);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex,follow');
  state.categories.push('Handmade Gifts');
  state.categorySettings['Handmade Gifts'] = { priority: 1 };
  state.products[0].category = 'Handmade Gifts';
  await page.goto('/?collectionPage=handmade-gifts');
  await expect(page.getByRole('heading', { name: 'Handmade Handmade Gifts', exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/collections\/handmade-gifts\/$/);
});

test('about and ordering FAQ retain accessible content and current category navigation', async ({ page }) => {
  await installMockSupabase(page);
  await page.goto('/about/');
  await expect(page.getByRole('heading', { name: 'The Story Behind Luvia', exact: true })).toBeVisible();
  await expect(page.getByText(/does not take payment or confirm an order/)).toBeVisible();
  await expect(page.getByText(/Prices are in Indian rupees/)).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Explore collections' }).getByRole('link', { name: 'Charms', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Read the ordering FAQ', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Ordering, delivery & care FAQ', exact: true })).toBeVisible();
  await page.getByText('How do I place an order?', { exact: true }).click();
  await expect(page.getByText(/Adding items or sending a message does not confirm an order/)).toBeVisible();
  await expect(page.getByText('Does this website take payment or complete checkout?', { exact: true })).toHaveCount(0);
  await page.getByText('Are shipping charges included in the displayed price?', { exact: true }).click();
  await expect(page.getByText(/Any shipping charge is shown in your checkout total before payment/)).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
});

test('About page uses the desktop width and preserves stacked mobile content', async ({ page }) => {
  await installMockSupabase(page);
  for (const width of [390, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/about/');
    const story = page.getByRole('article', { name: "Luvia's founder story" });
    const storyBox = (await story.boundingBox())!;
    const detailsBox = (await story.locator('xpath=following-sibling::div').boundingBox())!;
    if (width >= 1024) {
      expect(detailsBox.x).toBeGreaterThan(storyBox.x + storyBox.width);
      expect(Math.abs(detailsBox.y - storyBox.y)).toBeLessThan(1);
      const mainBox = (await page.getByRole('main').boundingBox())!;
      expect(mainBox.x + mainBox.width - detailsBox.x - detailsBox.width).toBeLessThan(20);
    } else expect(detailsBox.y).toBeGreaterThanOrEqual(storyBox.y + storyBox.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  }
});

test('mobile About page links to ordering help without repeating it and evenly sizes collection buttons', async ({ page }) => {
  const state = await installMockSupabase(page);
  state.products[0].category = 'Charms & Keychains';
  state.categories.push('Charms & Keychains');
  state.categorySettings['Charms & Keychains'] = { priority: 1 };
  for (const width of [320, 360, 414]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/about/');
    const faq = await page.getByRole('link', { name: 'Read our FAQ', exact: true }).boundingBox();
    expect(faq).not.toBeNull();
    expect(faq!.height).toBeGreaterThanOrEqual(44);
    await expect(page.getByRole('heading', { name: 'Ordering across India', exact: true })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Before you order', exact: true })).toHaveCount(0);
    const collections = page.getByRole('navigation', { name: 'Explore collections' });
    const boxes = await collections.getByRole('link').evaluateAll(links =>
      links.map(link => { const box = link.getBoundingClientRect(); return { width: box.width, height: box.height }; }));
    expect(boxes.length).toBeGreaterThan(1);
    expect(Math.max(...boxes.map(box => box.width)) - Math.min(...boxes.map(box => box.width))).toBeLessThan(1);
    expect(boxes.every(box => box.height >= 44)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    await expect(page.getByText(/Never share your card PIN/)).toHaveCount(0);
  }
});

test('photo-led collections hub and homepage links lead directly to published collections', async ({ page }) => {
  const state = await installMockSupabase(page);
  await page.goto('/collections/');
  const nav = page.getByRole('navigation', { name: 'Explore collections' });
  const charms = nav.getByRole('link', { name: 'Charms', exact: true });
  await expect(charms).toBeVisible();
  await expect(charms.locator('img:not([aria-hidden])')).toHaveCount(1);
  const count = state.products.filter(product => product.published && product.category === 'Charms').length;
  await expect(charms).toContainText(`${count} products`);
  await expect(page.getByRole('heading', { name: 'Explore collections', exact: true })).toHaveCount(0);
  await charms.click();
  await expect(page.getByRole('heading', { name: 'Handmade Charms', exact: true })).toBeVisible();
  await page.goto('/');
  const homepageCollections = page.getByRole('navigation', { name: 'Explore collections' });
  await expect(homepageCollections.getByRole('link', { name: 'Charms', exact: true })).toHaveAttribute('href', '/collections/charms/');
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
});

test('store headers use responsive branding and product details offer a contextual customisation enquiry', async ({ page }) => {
  await installMockSupabase(page);
  for (const path of ['/collections/', '/collections/charms/', '/bestsellers/', '/featured/', '/about/', '/faq/']) {
    await page.goto(path);
    const logo = page.getByRole('link', { name: 'Luvia Creations — home' });
    await expect(logo).toContainText('Luvia™ Creations');
    const menu = page.getByRole('button', { name: 'Open navigation' });
    const logoBox = await logo.boundingBox();
    const menuBox = await menu.boundingBox();
    expect(logoBox).not.toBeNull();
    expect(menuBox).not.toBeNull();
    if (page.viewportSize()!.width < 640) {
      expect(logoBox!.x).toBe(16);
      expect((await logo.getByRole('img').boundingBox())!.width).toBe(48);
      expect(logoBox!.y + logoBox!.height).toBeLessThan(menuBox!.y);
    } else {
      expect(logoBox!.x + logoBox!.width).toBeLessThan(menuBox!.x);
      expect(logoBox!.x).toBeLessThan(150);
      expect((await logo.getByRole('img').boundingBox())!.width).toBe(menuBox!.width);
      expect(Math.abs(logoBox!.y - menuBox!.y)).toBeLessThan(2);
    }
  }
  await page.goto('/collections/charms/');
  await page.getByRole('button', { name: 'View Rose Charm', exact: true }).click();
  const request = page.getByRole('link', { name: 'Request a different colour or customisation' });
  await expect(request).toBeVisible();
  const text = new URL((await request.getAttribute('href'))!).searchParams.get('text');
  expect(text).toContain('Rose Charm');
  expect(text).toContain('My preferred colour or change:');
  expect(text).toContain('dispatch estimate before I order');
  expect(text).toContain('?variant=');
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  await page.goto('/');
  const logo = page.getByRole('link', { name: 'Luvia Creations — home' });
  const cart = page.getByRole('button', { name: /Open cart with/ });
  const logoBox = await logo.boundingBox();
  const cartBox = await cart.boundingBox();
  if (page.viewportSize()!.width < 640) {
    expect(logoBox!.width).toBe(80);
    expect(logoBox!.y + logoBox!.height).toBeLessThan(cartBox!.y);
    await expect(page.getByRole('navigation', { name: 'Mobile navigation', exact: true })).toBeInViewport({ ratio: 1 });
  }
});

test('mobile footer is compact with complete contact links and usable tap targets', async ({ page }) => {
  await installMockSupabase(page);
  await page.goto('/faq/');
  const footer = page.getByRole('contentinfo');
  await footer.scrollIntoViewIfNeeded();
  const mobile = page.viewportSize()!.width < 768;
  if (mobile) {
    expect((await footer.boundingBox())!.height).toBeLessThan(320);
    for (const name of ['Contact us', 'Share feedback']) {
      const link = footer.getByRole('link', { name, exact: true });
      await expect(link).toBeVisible();
      expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    const toggle = footer.getByRole('button', { name: 'Help & information' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect((await toggle.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  }
  for (const name of ['Explore collections', 'About & contact', 'Ordering FAQ', 'Return and refund policy',
    'Contact on WhatsApp', 'Contact on Instagram', 'orders@luviacreations.com', 'hello@luviacreations.com']) {
    const link = footer.getByRole('link', { name, exact: true });
    await expect(link).toBeVisible();
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  if (mobile) {
    const whatsapp = await footer.getByRole('link', { name: 'Contact on WhatsApp' }).boundingBox();
    const instagram = await footer.getByRole('link', { name: 'Contact on Instagram' }).boundingBox();
    expect(whatsapp!.y).toBe(instagram!.y);
    await footer.getByRole('button', { name: 'Help & information' }).click();
    await expect(footer.getByRole('link', { name: 'Return and refund policy' })).toHaveCount(0);
    expect((await footer.boundingBox())!.height).toBeLessThan(320);
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(footer.getByRole('link', { name: 'Return and refund policy' })).toBeVisible();
    await expect(footer.getByRole('region', { name: 'Payment methods' })).toBeVisible();
    await expect(footer.getByRole('button', { name: 'Help & information' })).toBeHidden();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
});
