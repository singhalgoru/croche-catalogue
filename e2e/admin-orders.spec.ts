import { expect, test } from '@playwright/test';
import { installMockSupabase } from './mockSupabase';
import type { CustomerOrder } from '../src/types/customer';
import type { Invoice, InvoiceOrder } from '../src/services/invoices';
import { goToAdminSection } from './adminNavigation';

test('admin collapses online orders and removes only confirmed cancelled entries', async ({ page }) => {
  await installMockSupabase(page);
  const paid: CustomerOrder = {
    id: 'paid-order', reference: 'LUV-PAID', status: 'paid',
    createdAt: '2026-10-10T12:00:00Z', paidAt: '2026-10-10T12:10:00Z',
    customerName: 'Test Buyer', deliveryPincode: '110001',
    subtotal: 500, discount: 0, shipping: 0, total: 500,
    items: [{ id: 'item', productName: 'Rose Charm', variantName: 'Pink', quantity: 1, unitPrice: 500, lineTotal: 500 }],
    fulfilment: { status: 'confirmed', courierName: '', trackingNumber: '', trackingUrl: '', updatedAt: null },
  };
  let orders: CustomerOrder[] = [paid,
    { ...paid, id: 'cancelled-order', reference: 'LUV-CANCELLED', status: 'cancelled', paidAt: null },
    { ...paid, id: 'expired-order', reference: 'LUV-EXPIRED', status: 'expired', paidAt: null }];
  let removals = 0;
  await page.route('**/rest/v1/rpc/get_admin_live_orders', route => route.fulfill({ json: orders }));
  await page.route('**/rest/v1/rpc/update_order_fulfilment', async route => {
    const body = route.request().postDataJSON();
    expect(body.target_order_id).toBe('paid-order');
    expect(body.expected_status).toBe(orders.find(order => order.id === body.target_order_id)!.fulfilment!.status);
    const fulfilment = { status: body.new_status, courierName: body.courier,
      trackingNumber: body.tracking, trackingUrl: body.tracking_link, updatedAt: '2026-10-10T15:00:00Z' };
    orders = orders.map(order => order.id === body.target_order_id ? { ...order, fulfilment } : order);
    await route.fulfill({ json: fulfilment });
  });

  await page.route('**/rest/v1/rpc/hide_cancelled_live_order', async route => {
    const { target_order_id } = route.request().postDataJSON();
    expect(['cancelled-order', 'expired-order']).toContain(target_order_id);
    removals++;
    orders = orders.filter(order => order.id !== target_order_id);
    await route.fulfill({ status: 204 });
  });
  await page.goto('./#admin');
  await page.getByLabel('Email', { exact: true }).fill('admin@luvia.test');
  await page.getByLabel('Password').fill('test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await goToAdminSection(page, 'Orders');
  const panel = page.getByRole('region', { name: 'Online orders', exact: true });
  const toggle = panel.getByRole('button', { name: 'Online orders', exact: true });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(panel).toHaveClass(/bg-white/);
  await toggle.click();
  const paidOrder = panel.getByRole('article', { name: 'Order LUV-PAID' });
  await expect(paidOrder.getByText('Recipient:', { exact: false })).not.toBeVisible();
  await paidOrder.getByRole('button', { name: 'Show details for LUV-PAID' }).click();
  await expect(paidOrder.getByText('Recipient:', { exact: false })).toBeVisible();
  await paidOrder.getByLabel('Order status', { exact: true }).selectOption('shipped');
  await paidOrder.getByLabel('Courier name (optional)').fill('Test courier');
  await paidOrder.getByLabel('Tracking number (optional)').fill('TRACK123');
  await paidOrder.getByLabel('Tracking link (optional, HTTPS)').fill('https://courier.example/track/123');
  await paidOrder.getByRole('button', { name: 'Save order status' }).click();
  await expect(paidOrder.getByText('Order: Shipped', { exact: true })).toBeVisible();
  await expect(panel.getByRole('status')).toContainText('Customer email queued');
  await expect(paidOrder.getByText('Payment received', { exact: true })).toBeVisible();
  await expect(paidOrder.getByRole('link', { name: 'Track shipment' })).toHaveAttribute('href','https://courier.example/track/123');
  await paidOrder.getByRole('button', { name: 'Save order status' }).click();
  await expect(panel.getByRole('status')).toHaveText('LUV-PAID: Order status updated.');
  await paidOrder.getByLabel('Order status', { exact: true }).selectOption('delivered');
  await paidOrder.getByRole('button', { name: 'Save order status' }).click();
  await expect(paidOrder.getByText('Order: Delivered', { exact: true })).toBeVisible();
  await expect(panel.getByRole('status')).toContainText('Customer email queued');
  await expect(paidOrder.getByRole('button', { name: /Remove/ })).toHaveCount(0);
  await paidOrder.getByRole('button', { name: 'Hide details for LUV-PAID' }).click();
  await expect(paidOrder.getByText('Recipient:', { exact: false })).not.toBeVisible();
  await panel.getByRole('button', { name: 'Remove LUV-CANCELLED from list' }).click();
  expect(removals).toBe(0);
  await panel.getByRole('button', { name: 'Keep entry' }).click();
  expect(removals).toBe(0);
  await panel.getByRole('button', { name: 'Remove LUV-CANCELLED from list' }).click();
  await panel.getByRole('button', { name: 'Confirm removal' }).click();
  await expect(panel.getByRole('article', { name: 'Order LUV-CANCELLED' })).toHaveCount(0);
  expect(removals).toBe(1);
  await panel.getByRole('button', { name: 'Remove LUV-EXPIRED from list' }).click();
  await panel.getByRole('button', { name: 'Confirm removal' }).click();
  await expect(panel.getByRole('article', { name: 'Order LUV-EXPIRED' })).toHaveCount(0);
  expect(removals).toBe(2);
  await expect(paidOrder).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
});

test('admin generates and downloads an online invoice inline with consistent Orders panels', async ({ page }, testInfo) => {
  await installMockSupabase(page);
  const paid: CustomerOrder = {
    id: 'paid-order', reference: 'LUV-PAID', status: 'paid',
    createdAt: '2026-12-01T12:00:00Z', paidAt: '2026-12-01T12:10:00Z',
    customerName: 'Test Buyer', deliveryPincode: '110001',
    subtotal: 500, discount: 0, shipping: 0, total: 500,
    deliveryDetails: { name: 'Test Buyer', phone: '9876543210', email: 'buyer@example.test',
      addressLine1: 'Test Street', addressLine2: '', city: 'Delhi', state: 'Delhi', pincode: '110001' },
    items: [{ id: 'item', productName: 'Rose Charm', variantName: 'Pink', quantity: 1, unitPrice: 500, lineTotal: 500 }],
  };
  const seller = { name: 'Test Seller', address: 'Seller Street, Delhi' };
  const invoiceOrders: InvoiceOrder[] = [];
  const invoices: Invoice[] = [];
  let issueCalls = 0;
  await page.route('**/rest/v1/rpc/get_admin_live_orders', route => route.fulfill({ json: [
    paid, { ...paid, id: 'pending', reference: 'LUV-PENDING', status: 'link_created', paidAt: null },
  ] }));
  await page.route('**/rest/v1/invoice_seller_settings?*', route => route.fulfill({ json: seller }));
  await page.route('**/rest/v1/invoice_orders?*', route => route.fulfill({ json: invoiceOrders }));
  await page.route('**/rest/v1/invoices?*', route => route.fulfill({ json: invoices }));
  await page.route('**/rest/v1/rpc/create_invoice_order', async route => {
    const body = route.request().postDataJSON();
    expect(body.p_online_order_id).toBe(paid.id);
    expect(body.p_details.customerName).toBe('Test Buyer');
    expect(body.p_details.items).toEqual([{ description: 'Rose Charm (Pink)', quantity: 1, unitPaise: 50000 }]);
    invoiceOrders.push({ id: body.p_id, online_order_id: body.p_online_order_id, details: body.p_details,
      total_paise: 50000, created_at: '2026-12-01T12:00:00Z' });
    await route.fulfill({ json: body.p_id });
  });
  await page.route('**/rest/v1/rpc/issue_invoice', async route => {
    const body = route.request().postDataJSON();
    expect(body.p_order_id).toBe(invoiceOrders[0].id);
    expect(body.p_kind).toBe('final');
    issueCalls++;
    invoices.push({ id: body.p_id, number: 7, order_id: body.p_order_id, kind: body.p_kind,
      amount_paise: 50000, previous_advance_paise: 0, seller,
      payment: { method: 'Razorpay', reference: 'pay_test', date: '2026-12-01' }, created_at: '2026-12-01T12:00:00Z' });
    await route.fulfill({ json: body.p_id });
  });
  await page.goto('./#admin');
  await page.getByLabel('Email', { exact: true }).fill('admin@luvia.test');
  await page.getByLabel('Password').fill('test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await goToAdminSection(page, 'Orders');
  const panel = page.getByRole('region', { name: 'Online orders', exact: true });
  let toggleX: number | undefined;
  for (const title of ['Online orders', 'Courier shipping', 'Offline invoices', 'Customer cart activity']) {
    const toggle = page.getByRole('button', { name: title, exact: true });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const box = await toggle.boundingBox();
    expect(box).not.toBeNull();
    if (toggleX !== undefined) expect(Math.abs(box!.x - toggleX)).toBeLessThanOrEqual(1);
    toggleX = box!.x;
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
  await panel.locator('..').screenshot({ path: testInfo.outputPath('orders-panels.png') });
  await panel.getByRole('button', { name: 'Online orders', exact: true }).click();
  const paidOrder = panel.getByRole('article', { name: 'Order LUV-PAID' });
  await paidOrder.getByRole('button', { name: 'Show details for LUV-PAID' }).click();
  await paidOrder.getByRole('button', { name: 'Generate invoice', exact: true }).click();
  const invoicePanel = paidOrder.getByRole('region', { name: 'Invoice for LUV-PAID' });
  await expect(invoicePanel.getByLabel('Customer name')).toHaveValue('Test Buyer');
  await expect(invoicePanel.getByLabel('Saved invoice order')).toHaveCount(0);
  await expect(invoicePanel.getByLabel('Advance received (₹)')).toHaveCount(0);
  await invoicePanel.getByLabel('I have checked the document details.').check();
  await invoicePanel.getByRole('button', { name: 'Issue invoice', exact: true }).click();
  await expect(invoicePanel.getByText('LUV-7', { exact: false })).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await invoicePanel.getByRole('button', { name: 'Download PDF' }).click();
  expect((await downloadPromise).suggestedFilename()).toBe('LUV-7.pdf');
  await invoicePanel.screenshot({ path: testInfo.outputPath('inline-invoice.png') });
  await paidOrder.getByRole('button', { name: 'View invoice' }).click();
  await paidOrder.getByRole('button', { name: 'View invoice' }).click();
  await expect(invoicePanel.getByRole('button', { name: 'Download PDF' })).toBeVisible();
  expect(issueCalls).toBe(1);
  await panel.getByRole('button', { name: 'Show details for LUV-PENDING' }).click();
  await expect(panel.getByRole('article', { name: 'Order LUV-PENDING' }).getByRole('button', { name: 'Generate invoice' })).toHaveCount(0);
  const offline = page.getByRole('region', { name: 'Offline invoices', exact: true });
  await offline.getByRole('button', { name: 'Offline invoices', exact: true }).click();
  await expect(offline.getByLabel('Saved invoice order')).toBeVisible();
  await expect(offline.getByLabel('Saved invoice order').getByRole('option')).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});
