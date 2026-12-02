import { expect, test } from '@playwright/test';
import { installMockSupabase } from './mockSupabase';

test('loads only the selected enabled gateway and confirms a verified Cashfree payment', async ({ page }) => {
  const state = await installMockSupabase(page);
  let paid = false;
  const scripts: string[] = [];
  await page.route('**/rest/v1/checkout_settings*', route => route.fulfill({
    json: { id: true, live_enabled: true, cashfree_live_enabled: true },
  }));
  await page.route('**/rest/v1/rpc/get_live_checkout_recovery', route => route.fulfill({ json: null }));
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
    return route.fulfill({ json: body.action === 'create'
      ? { paymentSessionId: 'session_fixture', reference: 'LUV-CF', amount: 44900, testMode: false }
      : { status: paid ? 'paid' : 'link_created', reference: 'LUV-CF', testMode: false } });
  });
  await page.route('https://checkout.razorpay.com/v1/checkout.js', route => {
    scripts.push('razorpay');
    return route.abort();
  });
  await page.route('https://sdk.cashfree.com/js/v3/cashfree.js', route => {
    scripts.push('cashfree');
    paid = true;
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
  await page.getByRole('radio', { name: 'Cashfree' }).check();
  expect(scripts).toEqual([]);
  await page.getByRole('button', { name: 'Proceed to payment' }).click();
  await expect(page.getByRole('heading', { name: 'Thank you! Your order is confirmed.' })).toBeVisible({ timeout: 15000 });
  expect(scripts).toEqual(['cashfree']);
});
