import { expect, test } from '@playwright/test';
import { installMockSupabase } from './mockSupabase';

test('redirects to Easebuzz and confirms only a verified payment', async ({ page }) => {
  const state = await installMockSupabase(page);
  let requestKey = '';
  let paid = false;
  let creates = 0;
  await page.route('**/rest/v1/checkout_settings*', route => route.fulfill({
    json: { id: true, live_enabled: false, cashfree_live_enabled: false, easebuzz_live_enabled: true,
      gateway_live_availability: { razorpay: false, cashfree: false, easebuzz: true, payu: false, ccavenue: false, phonepe: false } },
  }));
  await page.route('**/rest/v1/rpc/get_live_checkout_recovery', route => route.fulfill({ json: requestKey
    ? { requestKey, status: 'link_created', reference: 'LUV-EB', provider: 'easebuzz', cartMatches: true } : null }));
  await page.route('**/rest/v1/rpc/get_live_checkout_status', route => route.fulfill({
    json: { status: 'link_created', reference: 'LUV-EB', provider: 'easebuzz' },
  }));
  await page.route('**/rest/v1/rpc/save_cart_delivery_details', async route => {
    const body = route.request().postDataJSON();
    const cart = state.carts.find(item => item.id === body.target_cart_id);
    if (!cart) throw new Error('Missing test cart');
    Object.assign(cart, { cart_delivery_details: { details: body.delivery, welcome_coupons: null } });
    await route.fulfill({ json: body.delivery });
  });

  await page.route('**/functions/v1/easebuzz-live-checkout', route => {
    const body = route.request().postDataJSON();
    if (body.action === 'create') {
      requestKey = body.requestKey;
      creates += 1;
      return route.fulfill({ json: { accessKey: 'fixture', reference: 'LUV-EB', amount: 44900, testMode: false } });
    }
    return route.fulfill({ json: { status: paid ? 'paid' : 'link_created', reference: 'LUV-EB', testMode: false } });
  });
  await page.route('https://pay.easebuzz.in/pay/fixture', route =>
    route.fulfill({ contentType: 'text/html', body: '<title>Gateway fixture</title>' }));

  await page.goto('./');
  await page.getByRole('button', { name: 'View Rose Charm', exact: true }).click();
  await page.getByRole('button', { name: 'Add to cart — Rose Charm', exact: true }).click();
  await page.getByRole('button', { name: 'Open cart with 1 item', exact: true }).click();
  await page.getByRole('button', { name: 'Continue with delivery details' }).click();
  await page.getByLabel('Recipient name').fill('Live Buyer');
  await page.getByLabel('Mobile number', { exact: true }).fill('9876543210');
  await page.getByLabel('Contact email').fill('buyer@example.test');
  await page.getByRole('button', { name: 'Continue to address' }).click();
  await page.getByLabel('House / building and street').fill('12 Live Street');
  await page.getByLabel('City', { exact: true }).fill('Delhi');
  await page.getByLabel('State', { exact: true }).fill('Delhi');
  await page.getByRole('region', { name: 'Order details' }).getByLabel('Pincode', { exact: true }).fill('110001');
  await page.getByRole('button', { name: 'Save and review' }).click();
  await page.getByRole('button', { name: 'Proceed to payment' }).click();
  await expect(page).toHaveURL('https://pay.easebuzz.in/pay/fixture');
  expect(creates).toBe(1);
  await page.goto(`http://127.0.0.1:4187/?checkout=confirmation&checkoutRequest=${requestKey}`);
  await expect(page.getByText(/Payment is not confirmed/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Proceed to payment' })).toHaveCount(0);
  paid = true;
  await expect(page.getByRole('heading', { name: 'Thank you! Your order is confirmed.' })).toBeVisible({ timeout: 15000 });
  expect(creates).toBe(1);
});

test('starts a new session only after a cancelled checkout is verified', async ({ page }) => {
  const state = await installMockSupabase(page);
  const requests: { requestKey: string; previousRequestKey?: string }[] = [];
  let cancelled = false;
  await page.route('**/rest/v1/checkout_settings*', route => route.fulfill({
    json: { id: true, live_enabled: false, cashfree_live_enabled: false, easebuzz_live_enabled: true,
      gateway_live_availability: { razorpay: false, cashfree: false, easebuzz: true, payu: false, ccavenue: false, phonepe: false } },
  }));
  await page.route('**/rest/v1/rpc/get_live_checkout_recovery', route => route.fulfill({ json: requests.length
    ? { requestKey: requests[0].requestKey, status: 'link_created', reference: 'LUV-EB', provider: 'easebuzz', cartMatches: true } : null }));
  await page.route('**/rest/v1/rpc/get_live_checkout_status', route => route.fulfill({
    json: { status: 'link_created', reference: 'LUV-EB', provider: 'easebuzz' },
  }));
  await page.route('**/rest/v1/rpc/save_cart_delivery_details', async route => {
    const body = route.request().postDataJSON();
    const cart = state.carts.find(item => item.id === body.target_cart_id);
    if (!cart) throw new Error('Missing test cart');
    Object.assign(cart, { cart_delivery_details: { details: body.delivery, welcome_coupons: null } });
    await route.fulfill({ json: body.delivery });
  });
  await page.route('**/functions/v1/easebuzz-live-checkout', route => {
    const body = route.request().postDataJSON();
    if (body.action === 'create') {
      requests.push(body);
      return route.fulfill({ json: { accessKey: `fixture${requests.length}`, reference: 'LUV-EB', amount: 44900, testMode: false } });
    }
    return route.fulfill({ json: { status: 'link_created', reference: 'LUV-EB', resumable: cancelled, testMode: false } });
  });
  await page.route('https://pay.easebuzz.in/pay/fixture*', route =>
    route.fulfill({ contentType: 'text/html', body: '<title>Gateway fixture</title>' }));
  await page.goto('./');
  await page.getByRole('button', { name: 'View Rose Charm', exact: true }).click();
  await page.getByRole('button', { name: 'Add to cart — Rose Charm', exact: true }).click();
  await page.getByRole('button', { name: 'Open cart with 1 item', exact: true }).click();
  await page.getByRole('button', { name: 'Continue with delivery details' }).click();
  await page.getByLabel('Recipient name').fill('Live Buyer');
  await page.getByLabel('Mobile number', { exact: true }).fill('9876543210');
  await page.getByLabel('Contact email').fill('buyer@example.test');
  await page.getByRole('button', { name: 'Continue to address' }).click();
  await page.getByLabel('House / building and street').fill('12 Live Street');
  await page.getByLabel('City', { exact: true }).fill('Delhi');
  await page.getByLabel('State', { exact: true }).fill('Delhi');
  await page.getByRole('region', { name: 'Order details' }).getByLabel('Pincode', { exact: true }).fill('110001');
  await page.getByRole('button', { name: 'Save and review' }).click();
  await page.getByRole('button', { name: 'Proceed to payment' }).click();
  await expect(page).toHaveURL('https://pay.easebuzz.in/pay/fixture1');
  cancelled = true;
  await page.goto(`http://127.0.0.1:4187/?checkout=confirmation&checkoutRequest=${requests[0].requestKey}`);
  await page.getByRole('button', { name: 'Resume secure payment' }).click();
  await expect(page).toHaveURL('https://pay.easebuzz.in/pay/fixture2');
  expect(requests).toHaveLength(2);
  expect(requests[1].previousRequestKey).toBe(requests[0].requestKey);
  expect(requests[1].requestKey).not.toBe(requests[0].requestKey);
});