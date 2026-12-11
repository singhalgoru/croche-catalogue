import { expect, test } from '@playwright/test';
import { installMockSupabase } from './mockSupabase';

test('resumes a returned Cashfree checkout and confirms only a verified payment', async ({ page }) => {
  const state = await installMockSupabase(page);
  let paid = false;
  let savedRequest = '';
  let createCount = 0;
  let waitForBank = false;
  const scripts: string[] = [];
  await page.route('**/rest/v1/checkout_settings*', route => route.fulfill({
    json: { id: true, live_enabled: true, cashfree_live_enabled: true, easebuzz_live_enabled: true },
  }));
  await page.route('**/rest/v1/rpc/get_live_checkout_recovery', route => route.fulfill({ json: savedRequest
    ? { requestKey: savedRequest, status: 'link_created', reference: 'LUV-CF', provider: 'cashfree', cartMatches: true } : null }));
  await page.route('**/rest/v1/rpc/get_live_checkout_status', route => route.fulfill({
    json: { status: paid ? 'paid' : 'link_created', reference: 'LUV-CF', provider: 'cashfree' },
  }));
  await page.route('**/rest/v1/rpc/save_cart_delivery_details', async route => {
    const body = route.request().postDataJSON();
    const cart = state.carts.find(item => item.id === body.target_cart_id);
    if (!cart) throw new Error('Missing test cart');
    Object.assign(cart, { cart_delivery_details: { details: body.delivery, welcome_coupons: null } });
    await route.fulfill({ json: body.delivery });
  });
  await page.route('**/functions/v1/cashfree-live-checkout', route => {
    const body = route.request().postDataJSON();
    if (body.action === 'create') {
      savedRequest = body.requestKey;
      createCount += 1;
      if (createCount === 2) paid = true;
    }
    if (body.action !== 'create' && waitForBank && !paid) {
      waitForBank = false;
      return route.fulfill({ json: { status: 'link_created', reference: 'LUV-CF', resumable: false,
        resumeAfter: new Date(Date.now() + 5000).toISOString(), testMode: false } });
    }
    return route.fulfill({ json: body.action === 'create'
      ? { paymentSessionId: 'session_fixture', reference: 'LUV-CF', amount: 44900, testMode: false }
      : { status: paid ? 'paid' : 'link_created', reference: 'LUV-CF', resumable: !paid, testMode: false } });
  });
  await page.route('https://checkout.razorpay.com/v1/checkout.js', route => {
    scripts.push('razorpay');
    return route.abort();
  });
  await page.route('https://sdk.cashfree.com/js/v3/cashfree.js', route => {
    scripts.push('cashfree');
    return route.fulfill({ contentType: 'application/javascript',
      body: 'window.Cashfree = () => ({ checkout: async () => undefined });' });
  });

  await page.goto('./');
  await page.getByRole('button', { name: 'View Rose Charm', exact: true }).click();
  await page.getByRole('button', { name: 'Add to cart — Rose Charm', exact: true }).click();
  await page.getByRole('button', { name: 'Open cart with 1 item', exact: true }).click();
  await page.getByRole('button', { name: 'Continue with delivery details' }).click();
  await page.getByLabel('Recipient name').fill('Live Buyer');
  await page.getByLabel('Mobile number', { exact: true }).fill('9876543210');
  await page.getByLabel('Contact email', { exact: true }).fill('buyer@example.test');
  await page.getByRole('button', { name: 'Continue to address' }).click();
  await page.getByLabel('House / building and street').fill('12 Live Street');
  await page.getByLabel('City', { exact: true }).fill('Delhi');
  await page.getByLabel('State', { exact: true }).fill('Delhi');
  await page.getByRole('region', { name: 'Order details' }).getByLabel('Pincode', { exact: true }).fill('110001');
  await page.getByRole('button', { name: 'Save and review' }).click();
  await expect(page.getByRole('region', { name: 'Choose how to pay' })).toBeVisible();
  const gatewayNames = ['Razorpay', 'Cashfree'];
  if (process.env.VITE_ENABLE_EASEBUZZ_LIVE_CHECKOUT === 'true') gatewayNames.push('Easebuzz');
  for (const name of gatewayNames) {
    const logo = page.getByRole('img', { name, exact: true });
    await expect(logo).toBeVisible();
    await expect.poll(() => logo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
    const box = await logo.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x + box!.width).toBeLessThanOrEqual((await page.viewportSize())!.width);
  }
  await page.getByRole('radio', { name: 'Cashfree' }).check();
  expect(scripts).toEqual([]);
  const action = page.getByRole('button', { name: 'Proceed to payment' });
  if ((await page.viewportSize())!.width < 768) {
    await expect(action.locator('..')).toHaveCSS('position', 'fixed');
  }
  await expect(page.getByRole('link', { name: /payment help on WhatsApp|Need help\? Contact Luvia on WhatsApp/i })).toHaveCount(0);
  await action.click();
  await expect.poll(() => createCount).toBe(1);
  await expect.poll(() => scripts.length).toBe(1);
  waitForBank = true;
  await page.goto(`./?checkout=confirmation&checkoutRequest=${savedRequest}`);
  await expect(page.getByText(/Waiting for bank confirmation of the earlier attempt/)).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /^Resume payment after \d/ })).toBeVisible();
  const resume = page.getByRole('button', { name: 'Resume secure payment' });
  await expect(resume).toBeVisible({ timeout: 10000 });
  await expect(page.getByText(/Waiting for bank confirmation/)).toHaveCount(0);
  await expect(resume).toBeEnabled();
  if ((await page.viewportSize())!.width < 640) {
    await expect(resume.locator('..')).toHaveCSS('position', 'fixed');
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(resume).toBeInViewport({ ratio: 1 });
    const actionBox = await resume.boundingBox();
    const navigation = page.locator('.mobile-navigation');
    const navigationBox = await navigation.count() ? await navigation.boundingBox() : null;
    expect(actionBox).not.toBeNull();
    if (navigationBox && actionBox) expect(actionBox.y + actionBox.height).toBeLessThanOrEqual(navigationBox.y);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(resume).toBeInViewport({ ratio: 1 });
  } else {
    await expect(resume.locator('..')).not.toHaveCSS('position', 'fixed');
  }
  await expect(page.getByRole('link', { name: /payment help on WhatsApp|Need help\? Contact Luvia on WhatsApp/i })).toHaveCount(0);
  await resume.click();
  await expect(page.getByRole('heading', { name: 'Thank you! Your order is confirmed.' })).toBeVisible({ timeout: 15000 });
  await expect(resume).toHaveCount(0);
  expect(scripts).toEqual(['cashfree', 'cashfree']);
  expect(createCount).toBe(2);
});
