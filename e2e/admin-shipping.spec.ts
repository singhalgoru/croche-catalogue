import { expect, test } from '@playwright/test';
import { installMockSupabase } from './mockSupabase';
import { goToAdminSection } from './adminNavigation';
import type { CustomerOrder } from '../src/types/customer';
import type { ShippingState } from '../src/services/orderShipping';

test('admin saves a Shadowfax pickup address and uses it for a standalone draft',async ({ page }) => {
  await installMockSupabase(page);
  let savedOrigin: Record<string, unknown> | null = null;
  await page.route('**/functions/v1/order-shipping',async route => {
    const body = route.request().postDataJSON();
    if (body.action === 'standalone-list') return route.fulfill({ json: { shipments: [] } });
    if (body.action === 'courier-origins-list') return route.fulfill({ json: { origins: [] } });
    if (body.action === 'courier-registrations-list') return route.fulfill({ json: { registrations: [] } });
    if (body.action === 'shadowfax-origins-list') return route.fulfill({ json: { origins: savedOrigin ? [savedOrigin] : [] } });
    if (body.action === 'shadowfax-origins-create') {
      savedOrigin = { id: body.originId,...body.origin };
      return route.fulfill({ json: { origin: savedOrigin } });
    }
    if (body.action === 'standalone-create') {
      expect(body.shadowfaxOriginId).toBe(savedOrigin?.id);
      expect(body.originPincode).toBe('122001');
      return route.fulfill({ json: { id: body.shipmentId,reference: 'LUV-S-TEST',address: body.address,
        originPincode: body.originPincode,shadowfaxPickup: { ...body.origin,pincode: 122001,
          name: 'Seller',contact: '9876543210',address_line_1: 'Test Road',city: 'Delhi' },
        provider: 'shadowfax',dtdcMode: null,commodityId: null,parcel: body.parcel,subtotal: 125,
        items: [{ product_name: 'Toy',variant_id: 'TOY-1',quantity: 1,unit_price_paise: 12500,line_total_paise: 12500,
          seller_sales: [{ quantity: 1,gst_percent: 5 }] }],quotes: [],quotedAt: null,courierName: null,
        shipmentId: null,providerOrderId: null,awb: null,labelUrl: null,busy: false,reviewRequired: false,
        lastError: null,createdAt: new Date().toISOString() } });
    }
    throw new Error(`Unexpected shipping action: ${body.action}`);
  });
  await page.goto('./#admin');
  await page.getByLabel('Email',{ exact: true }).fill('admin@luvia.test');
  await page.getByLabel('Password').fill('test-password');
  await page.getByRole('button',{ name: 'Sign in',exact: true }).click();
  await goToAdminSection(page,'Orders');
  await page.getByRole('button',{ name: 'Courier shipping',exact: true }).click();
  await page.getByRole('region',{ name: 'Courier shipping' }).getByRole('button',{ name: 'Manage standalone prepaid shipments' }).click();
  const dialog = page.getByRole('dialog',{ name: 'Standalone prepaid shipments' });
  await dialog.getByRole('button',{ name: 'New standalone shipment' }).click();
  await dialog.getByLabel('Shipping partner').selectOption('shadowfax');
  await dialog.getByRole('button',{ name: 'Add Shadowfax pickup address' }).click();
  for (const [label,value] of [['Pickup nickname','Workshop'],['Pickup contact name','Seller'],['Pickup phone','9876543210'],
    ['Pickup address','Test Road'],['Pickup city','Delhi'],['Pickup pincode','122001']]) await dialog.getByLabel(label,{ exact: true }).fill(value);
  await dialog.getByRole('button',{ name: 'Save pickup address' }).click();
  await expect(dialog.getByLabel('Origin pincode')).toHaveValue('122001');
  for (const [label,value] of [['Recipient name','Buyer'],['Recipient phone','9876543210'],['Recipient email','buyer@example.test'],
    ['Address line 1','12 Test Street'],['City','Delhi'],['State','Delhi'],['Delivery pincode','110001'],
    ['Packed weight (kg)','0.5'],['Length (cm)','20'],['Width (cm)','15'],['Height (cm)','10'],
    ['Product name for item 1','Toy'],['SKU for item 1','TOY-1'],['Unit price (₹) for item 1','125'],['GST (%) for item 1','5']]) {
    await dialog.getByLabel(label,{ exact: true }).fill(value);
  }
  await dialog.getByRole('button',{ name: 'Save draft' }).click();
  await expect(dialog.getByText(/Pickup and return: Seller/)).toBeVisible();
});

for (const provider of ['shiprocket','delhivery'] as const) {
  test(`admin registers a ${provider} pickup and uses it in a standalone draft`,async ({ page }) => {
    await installMockSupabase(page);
    let origin: Record<string, unknown> | null = null;
    await page.route('**/functions/v1/order-shipping',async route => {
      const body = route.request().postDataJSON();
      if (body.action === 'standalone-list') return route.fulfill({ json: { shipments: [] } });
      if (body.action === 'courier-registrations-list') return route.fulfill({ json: { registrations: [] } });
      if (body.action === 'courier-origins-list') return route.fulfill({ json: { origins: origin && body.provider === provider ? [origin] : [] } });
      if (body.action === 'courier-register') {
        expect(body.registration).toMatchObject({ provider,nickname: 'Workshop',pincode: '122001',
          address_line_1: 'Test Road',city: 'Gurgaon' });
        origin = { id: provider === 'shiprocket' ? '501' : body.registration.id,provider,nickname: 'Workshop',
          pincode: '122001',details: provider === 'shiprocket' ? { warehouse: 'Workshop',name: 'Seller',
            phone: '9876543210',address_line_1: 'Test Road',address_line_2: '',city: 'Gurgaon',state: 'Haryana' }
            : { warehouse: 'Workshop' } };
        return route.fulfill({ json: { registered: true } });
      }
      if (body.action === 'standalone-create') {
        expect(body).toMatchObject({ provider,originPincode: '122001',courierOriginId: origin?.id });
        return route.fulfill({ json: { id: body.shipmentId,reference: 'LUV-S-TEST',address: body.address,
          originPincode: body.originPincode,courierPickup: origin,provider,dtdcMode: null,commodityId: null,
          parcel: body.parcel,subtotal: 125,items: [{ product_name: 'Toy',variant_id: 'TOY-1',quantity: 1,
            unit_price_paise: 12500,line_total_paise: 12500,seller_sales: [] }],
          quotes: [],quotedAt: null,courierName: null,shipmentId: null,providerOrderId: null,awb: null,
          labelUrl: null,busy: false,reviewRequired: false,lastError: null,createdAt: new Date().toISOString() } });
      }
      throw new Error(`Unexpected shipping action: ${body.action}`);
    });
    await page.goto('./#admin');
    await page.getByLabel('Email',{ exact: true }).fill('admin@luvia.test');
    await page.getByLabel('Password').fill('test-password');
    await page.getByRole('button',{ name: 'Sign in',exact: true }).click();
    await goToAdminSection(page,'Orders');
    await page.getByRole('button',{ name: 'Courier shipping',exact: true }).click();
    await page.getByRole('region',{ name: 'Courier shipping' }).getByRole('button',{ name: 'Manage standalone prepaid shipments' }).click();
    const dialog = page.getByRole('dialog',{ name: 'Standalone prepaid shipments' });
    await dialog.getByRole('button',{ name: 'New standalone shipment' }).click();
    await dialog.getByLabel('Shipping partner').selectOption(provider);
    await dialog.getByRole('button',{ name: 'Add pickup address' }).click();
    const labels = [[provider === 'delhivery' ? 'Warehouse name' : 'Pickup nickname','Workshop'],
      ['Pickup pincode','122001'],['Pickup contact name','Seller'],['Pickup phone','9876543210'],
      ['Pickup email','seller@example.test'],['Pickup address','Test Road'],['Pickup city','Gurgaon'],['Pickup state','Haryana']];
    for (const [label,value] of labels) await dialog.getByLabel(label,{ exact: true }).and(dialog.locator('input')).fill(value);
    await dialog.getByRole('button',{ name: 'Register pickup address' }).click();
    await expect(dialog.getByLabel('Origin pincode')).toHaveValue('122001');
    for (const [label,value] of [['Recipient name','Buyer'],['Recipient phone','9876543210'],['Recipient email','buyer@example.test'],
      ['Address line 1','12 Test Street'],['City','Delhi'],['State','Delhi'],['Delivery pincode','110001'],
      ['Packed weight (kg)','0.5'],['Length (cm)','20'],['Width (cm)','15'],['Height (cm)','10'],
      ['Product name for item 1','Toy'],['SKU for item 1','TOY-1'],['Unit price (₹) for item 1','125']]) {
      await dialog.getByLabel(label,{ exact: true }).fill(value);
    }
    await dialog.getByRole('button',{ name: 'Save draft' }).click();
    await expect(dialog.getByText(provider === 'shiprocket'
      ? 'Pickup: Workshop · 122001 · Test Road' : 'Pickup: Workshop · 122001')).toBeVisible();
  });
}

test('admin books a standalone prepaid parcel and downloads its waybill',async ({ page }) => {
  await installMockSupabase(page);
  const actions: string[] = [];
  let shipment: Record<string, unknown> | null = null;
  let origin: Record<string, unknown> | null = null;
  await page.route('**/functions/v1/order-shipping',async route => {
    const body = route.request().postDataJSON();
    actions.push(body.action);
    if (body.action === 'standalone-list') return route.fulfill({ json: { shipments: [] } });
    if (body.action === 'courier-origins-list') return route.fulfill({ json: { origins: origin && body.provider === 'dtdc' ? [origin] : [] } });
    if (body.action === 'courier-registrations-list') return route.fulfill({ json: { registrations: [] } });
    if (body.action === 'courier-origins-create') { origin = body.origin; return route.fulfill({ json: { origin } }); }
    if (body.action === 'standalone-create') {
      expect(body.provider).toBe('dtdc');
      expect(body.originPincode).toBe('122001');
      expect(body.courierOriginId).toBe(origin?.id);
      expect(body.items).toEqual([{ name: 'Toy',sku: 'TOY-1',quantity: 2,unitPrice: 125.25,gstPercent: 5 }]);
      shipment = { id: body.shipmentId,reference: 'LUV-S-TEST',address: body.address,originPincode: body.originPincode,provider: 'dtdc',
        dtdcMode: 'AIR',commodityId: '37',parcel: body.parcel,subtotal: 250.5,
        items: [{ product_name: 'Toy',variant_id: 'TOY-1',quantity: 2,unit_price_paise: 12525,line_total_paise: 25050,
          seller_sales: [{ quantity: 2,gst_percent: 5 }] }],quotes: [],quotedAt: null,courierName: null,
        shipmentId: null,providerOrderId: null,awb: null,labelUrl: null,busy: false,reviewRequired: false,
        lastError: null,createdAt: new Date().toISOString() };
    } else if (body.action === 'standalone-quote') {
      shipment = { ...shipment,quotedAt: new Date().toISOString(),
        quotes: [{ id: 1,name: 'SMART EXPRESS',charge: 166.38,days: null,recommended: false }] };
    } else if (body.action === 'standalone-book') {
      expect(body).toMatchObject({ courierId: 1,readyToShip: true,quotedAt: shipment?.quotedAt });
      shipment = { ...shipment,awb: 'AWB123',courierName: 'SMART EXPRESS' };
    } else if (body.action === 'standalone-label') {
      shipment = { ...shipment,labelPdf: Buffer.from('%PDF-test').toString('base64') };
    } else throw new Error(`Unexpected shipping action: ${body.action}`);
    return route.fulfill({ json: shipment });
  });
  await page.goto('./#admin');
  await page.getByLabel('Email',{ exact: true }).fill('admin@luvia.test');
  await page.getByLabel('Password').fill('test-password');
  await page.getByRole('button',{ name: 'Sign in',exact: true }).click();
  await goToAdminSection(page,'Orders');
  const panel = page.getByRole('region',{ name: 'Courier shipping',exact: true });
  await panel.getByRole('button',{ name: 'Courier shipping',exact: true }).click();
  await panel.getByRole('button',{ name: 'Manage standalone prepaid shipments' }).click();
  const dialog = page.getByRole('dialog',{ name: 'Standalone prepaid shipments' });
  await dialog.getByRole('button',{ name: 'New standalone shipment' }).click();
  await dialog.getByLabel('Shipping partner').selectOption('dtdc');
  await dialog.getByRole('button',{ name: 'Add pickup address' }).click();
  for (const [label,value] of [['Pickup nickname','Workshop'],['Pickup pincode','122001'],['Pickup contact name','Seller'],
    ['Pickup phone','9876543210'],['Pickup address','Test Road'],['Pickup city','Gurgaon'],['Pickup state','Haryana']]) {
    await dialog.getByLabel(label,{ exact: true }).and(dialog.locator('input')).fill(value);
  }
  await dialog.getByRole('button',{ name: 'Save pickup address' }).click();
  await expect(dialog.getByLabel('Origin pincode')).toHaveValue('122001');
  await dialog.getByLabel('Shipment commodity').selectOption('37');
  for (const [label,value] of [
    ['Recipient name','Buyer'],['Recipient phone','9876543210'],['Recipient email','buyer@example.test'],
    ['Address line 1','12 Test Street'],['City','Delhi'],['State','Delhi'],['Delivery pincode','110001'],
    ['Packed weight (kg)','0.5'],['Length (cm)','20'],['Width (cm)','15'],['Height (cm)','10'],
    ['Product name for item 1','Toy'],['SKU for item 1','TOY-1'],['Quantity for item 1','2'],
    ['Unit price (₹) for item 1','125.25'],['GST (%) for item 1','5'],
  ]) await dialog.getByLabel(label,{ exact: true }).fill(value);
  await expect(dialog.getByText('Declared invoice value: ₹250.50')).toBeVisible();
  await dialog.getByRole('button',{ name: 'Save draft' }).click();
  await expect(dialog.getByText(/LUV-S-TEST/)).toBeVisible();
  await dialog.getByRole('button',{ name: 'Check available couriers' }).click();
  await dialog.getByLabel('Approve courier').selectOption('1');
  const book = dialog.getByRole('button',{ name: /Book SMART EXPRESS · ₹166\.38/ });
  await expect(book).toBeDisabled();
  await dialog.getByRole('checkbox',{ name: /I approve this courier/ }).check();
  await book.click();
  await expect(dialog.getByText(/AWB: AWB123/)).toBeVisible();
  await dialog.getByRole('button',{ name: 'Generate waybill' }).click();
  const downloadPromise = page.waitForEvent('download');
  await dialog.getByRole('button',{ name: 'Download waybill PDF' }).click();
  expect((await downloadPromise).suggestedFilename()).toBe('AWB123-label.pdf');
  expect(actions.filter(action => action === 'standalone-book')).toHaveLength(1);
});

test('admin approves a packed parcel before booking, then generates a label, requests pickup and syncs tracking',async ({ page }) => {
  await installMockSupabase(page);
  const fulfilment = { status: 'confirmed' as const,courierName: '',trackingNumber: '',trackingUrl: '',updatedAt: null };
  const order: CustomerOrder = {
    id: '10000000-0000-4000-8000-000000000001',reference: 'LUV-SHIPPING',status: 'paid',
    createdAt: '2026-10-20T12:00:00Z',paidAt: '2026-10-20T12:10:00Z',customerName: 'Test Buyer',deliveryPincode: '110001',
    subtotal: 500,discount: 0,shipping: 0,total: 500,fulfilment,
    items: [{ id: 'item',productName: 'Rose Charm',variantName: 'Pink',quantity: 1,unitPrice: 500,lineTotal: 500 }],
  };
  let shipping: ShippingState = {
    parcel: null,quotes: [],quotedAt: null,shipmentId: null,awb: null,courierName: null,
    labelUrl: null,pickupRequested: false,reviewRequired: false,busy: false,lastError: null,
    trackingStatus: null,syncedAt: null,fulfilment,
  };
  const actions: string[] = [];
  await page.route('**/rest/v1/rpc/get_admin_live_orders',route => route.fulfill({ json: [order] }));
  await page.route('**/functions/v1/order-shipping',async route => {
    const body = route.request().postDataJSON();
    expect(body.orderId).toBe(order.id);
    actions.push(body.action);
    if (body.action === 'quote') {
      expect(body.parcel).toEqual({ weight: 0.75,length: 20,breadth: 15,height: 10 });
      shipping = { ...shipping,parcel: body.parcel,quotedAt: new Date().toISOString(),
        quotes: [{ id: 10,name: 'Test courier',charge: 85,days: 3,recommended: true }] };
    } else if (body.action === 'book') {
      expect(body).toMatchObject({ courierId: 10,readyToShip: true,quotedAt: shipping.quotedAt });
      shipping = { ...shipping,shipmentId: 123,awb: 'AWB123',courierName: 'Test courier',
        fulfilment: { ...fulfilment,deliveryEstimate: {
          courierName: 'Test courier',transitDays: 3,expectedDate: null,updatedAt: new Date().toISOString(),
        } } };
    } else if (body.action === 'label') {
      shipping = { ...shipping,labelUrl: 'https://labels.example/shipping.pdf' };
    } else if (body.action === 'pickup') {
      shipping = { ...shipping,pickupRequested: true };
    } else if (body.action === 'sync') {
      shipping = { ...shipping,trackingStatus: 'IN TRANSIT',syncedAt: new Date().toISOString(),fulfilment: {
        status: 'shipped',courierName: 'Test courier',trackingNumber: 'AWB123',
        trackingUrl: 'https://shiprocket.co/tracking/AWB123',updatedAt: new Date().toISOString(),
        deliveryEstimate: { courierName: 'Test courier',transitDays: 3,expectedDate: '2026-10-25',
          updatedAt: new Date().toISOString() },
      } };
    } else expect(body.action).toBe('status');
    await route.fulfill({ json: shipping });
  });

  await page.goto('./#admin');
  await page.getByLabel('Email',{ exact: true }).fill('admin@luvia.test');
  await page.getByLabel('Password').fill('test-password');
  await page.getByRole('button',{ name: 'Sign in',exact: true }).click();
  await goToAdminSection(page,'Orders');
  const panel = page.getByRole('region',{ name: 'Online orders',exact: true });
  await panel.getByRole('button',{ name: 'Online orders',exact: true }).click();
  const article = panel.getByRole('article',{ name: 'Order LUV-SHIPPING' });
  await article.getByRole('button',{ name: 'Show details for LUV-SHIPPING' }).click();
  expect(actions).toEqual([]);
  await article.getByRole('button',{ name: 'Manage courier shipping' }).click();
  const shippingPanel = article.getByRole('region',{ name: 'Courier shipping' });
  await shippingPanel.getByLabel('Packed weight (kg)').fill('0.75');
  await shippingPanel.getByLabel('Length (cm)').fill('20');
  await shippingPanel.getByLabel('Width (cm)').fill('15');
  await shippingPanel.getByLabel('Height (cm)').fill('10');
  await shippingPanel.getByRole('button',{ name: 'Check available couriers' }).click();
  await shippingPanel.getByLabel('Approve courier').selectOption('10');
  const booking = shippingPanel.getByRole('button',{ name: /Book Test courier/ });
  await expect(booking).toBeDisabled();
  await shippingPanel.getByRole('checkbox').check();
  await expect(booking).toBeEnabled();
  await booking.click();
  await expect(shippingPanel.getByText(/AWB: AWB123/)).toBeVisible();
  await expect(article.getByText('Order: Confirmed',{ exact: true })).toBeVisible();
  await expect(article.getByText('Estimated transit: about 3 days after courier pickup.')).toBeVisible();
  await expect(booking).toHaveCount(0);
  await shippingPanel.getByRole('button',{ name: 'Generate label' }).click();
  await expect(shippingPanel.getByRole('link',{ name: 'Open shipping label' })).toHaveAttribute('href','https://labels.example/shipping.pdf');
  await shippingPanel.getByRole('button',{ name: 'Request pickup' }).click();
  await expect(shippingPanel.getByRole('button',{ name: 'Pickup requested' })).toBeDisabled();
  await shippingPanel.getByRole('button',{ name: 'Sync courier tracking' }).click();
  await expect(article.getByText('Order: Shipped',{ exact: true })).toBeVisible();
  await expect(article.getByText("Courier's expected delivery: 25 Oct 2026")).toBeVisible();
  await expect(article.getByRole('link',{ name: 'Track shipment' })).toHaveAttribute('href','https://shiprocket.co/tracking/AWB123');
  expect(actions).toEqual(['status','quote','book','label','pickup','sync']);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('admin can approve Delhivery and schedule a warehouse pickup',async ({ page }) => {
  await installMockSupabase(page);
  const fulfilment = { status: 'confirmed' as const,courierName: '',trackingNumber: '',trackingUrl: '',updatedAt: null };
  const order: CustomerOrder = {
    id: '10000000-0000-4000-8000-000000000001',reference: 'LUV-DELHIVERY',status: 'paid',
    createdAt: '2026-10-20T12:00:00Z',paidAt: '2026-10-20T12:10:00Z',customerName: 'Test Buyer',deliveryPincode: '110001',
    subtotal: 500,discount: 0,shipping: 0,total: 500,fulfilment,
    items: [{ id: 'item',productName: 'Rose Charm',variantName: 'Pink',quantity: 1,unitPrice: 500,lineTotal: 500 }],
  };
  let shipping: ShippingState = {
    provider: 'shiprocket',parcel: null,quotes: [],quotedAt: null,shipmentId: null,awb: null,courierName: null,
    labelUrl: null,pickupRequested: false,reviewRequired: false,busy: false,lastError: null,
    trackingStatus: null,syncedAt: null,fulfilment,
  };
  const actions: string[] = [];
  await page.route('**/rest/v1/rpc/get_admin_live_orders',route => route.fulfill({ json: [order] }));
  await page.route('**/functions/v1/order-shipping',async route => {
    const body = route.request().postDataJSON();
    actions.push(body.action);
    if (body.action === 'quote') {
      expect(body.provider).toBe('delhivery');
      shipping = { ...shipping,provider: 'delhivery',parcel: body.parcel,quotedAt: new Date().toISOString(),
        quotes: [{ id: 1,name: 'Delhivery Surface',charge: 90,days: null,recommended: false }] };
    } else if (body.action === 'book') {
      expect(body).toMatchObject({ courierId: 1,readyToShip: true,quotedAt: shipping.quotedAt });
      shipping = { ...shipping,awb: '1234567890',courierName: 'Delhivery Surface' };
    } else if (body.action === 'label') {
      shipping = { ...shipping,labelUrl: 'https://labels.example/delhivery.pdf' };
    } else if (body.action === 'pickup') {
      expect(body).toMatchObject({ pickupDate: '2099-12-01',pickupTime: '12:30',packageCount: 2,confirmed: true });
      shipping = { ...shipping,warehousePickup: { id: 'pickup',date: body.pickupDate,time: '12:30:00',
        count: 2,state: 'confirmed',pickupId: 'PUR123',createdAt: new Date().toISOString(),lastError: null } };
    } else if (body.action === 'sync') {
      shipping = { ...shipping,trackingStatus: 'IN TRANSIT',syncedAt: new Date().toISOString(),fulfilment: {
        ...fulfilment,status: 'shipped',courierName: 'Delhivery Surface',trackingNumber: '1234567890',
        trackingUrl: 'https://www.delhivery.com/tracking',updatedAt: new Date().toISOString(),
      } };
    } else expect(body.action).toBe('status');
    await route.fulfill({ json: shipping });
  });
  await page.goto('./#admin');
  await page.getByLabel('Email',{ exact: true }).fill('admin@luvia.test');
  await page.getByLabel('Password').fill('test-password');
  await page.getByRole('button',{ name: 'Sign in',exact: true }).click();
  await goToAdminSection(page,'Orders');
  const panel = page.getByRole('region',{ name: 'Online orders',exact: true });
  await panel.getByRole('button',{ name: 'Online orders',exact: true }).click();
  const article = panel.getByRole('article',{ name: 'Order LUV-DELHIVERY' });
  await article.getByRole('button',{ name: 'Show details for LUV-DELHIVERY' }).click();
  await article.getByRole('button',{ name: 'Manage courier shipping' }).click();
  const shippingPanel = article.getByRole('region',{ name: 'Courier shipping' });
  await shippingPanel.getByLabel('Shipping partner').selectOption('delhivery');
  await shippingPanel.getByLabel('Packed weight (kg)').fill('0.5');
  await shippingPanel.getByLabel('Length (cm)').fill('20');
  await shippingPanel.getByLabel('Width (cm)').fill('15');
  await shippingPanel.getByLabel('Height (cm)').fill('10');
  await shippingPanel.getByRole('button',{ name: 'Check available couriers' }).click();
  await shippingPanel.getByLabel('Approve courier').selectOption('1');
  const book = shippingPanel.getByRole('button',{ name: /Book Delhivery Surface/ });
  await expect(book).toBeDisabled();
  await shippingPanel.getByRole('checkbox').check();
  await book.click();
  await expect(shippingPanel.getByText(/AWB: 1234567890/)).toBeVisible();
  await expect(shippingPanel.getByText(/pickup covers the entire warehouse/)).toBeVisible();
  await shippingPanel.getByLabel('Pickup date').fill('2099-12-01');
  await shippingPanel.getByLabel('Pickup time (IST)').fill('12:30');
  await shippingPanel.getByLabel('Expected parcels').fill('2');
  await shippingPanel.getByRole('checkbox').check();
  await shippingPanel.getByRole('button',{ name: 'Request pickup' }).click();
  await expect(shippingPanel.getByText(/ID PUR123/)).toBeVisible();
  await shippingPanel.getByRole('button',{ name: 'Generate label' }).click();
  await expect(shippingPanel.getByRole('link',{ name: 'Open shipping label' }))
    .toHaveAttribute('href','https://labels.example/delhivery.pdf');
  await shippingPanel.getByRole('button',{ name: 'Sync courier tracking' }).click();
  await expect(article.getByRole('link',{ name: 'Track shipment' })).toHaveAttribute('href','https://www.delhivery.com/tracking');
  expect(actions).toEqual(['status','quote','book','pickup','label','sync']);
});

test('admin compares a sample parcel without creating an order',async ({ page }) => {
  const catalogue = await installMockSupabase(page);
  catalogue.products[0].name = 'Bunny Toy';
  await page.route('**/rest/v1/rpc/get_admin_live_orders',route => route.fulfill({ json: [] }));
  await page.route('**/functions/v1/order-shipping',async route => {
    if (route.request().postDataJSON().action === 'standalone-list') return route.fulfill({ json: { shipments: [] } });
    if (route.request().postDataJSON().action === 'courier-origins-list') return route.fulfill({ json: { origins: [] } });
    if (route.request().postDataJSON().action === 'courier-registrations-list') return route.fulfill({ json: { registrations: [] } });
    expect(route.request().postDataJSON()).toEqual({ action: 'sample-rates',pincode: '110001',includeShadowfax: true,
      originPincode: '110001',invoiceValue: 349,dtdcMode: 'AIR',
      parcel: { weight: 1,length: 27,breadth: 20,height: 14 } });
    await route.fulfill({ json: { providers: [
      { provider: 'shiprocket',quotes: [
        { id: 1,name: 'Courier A',charge: 80,days: 3,recommended: true },
        { id: 2,name: 'Courier B',charge: 100,days: 4,recommended: false },
      ],error: null },
      { provider: 'delhivery',quotes: [{ id: 1,name: 'Delhivery Surface',charge: 90,days: 5,recommended: false }],error: null },
      { provider: 'shadowfax',quotes: [{ id: 1,name: 'Shadowfax',charge: 81.42,days: null,recommended: false }],error: null },
      { provider: 'dtdc',quotes: [],error: null },
    ] } });
  });
  await page.goto('./#admin');
  await page.getByLabel('Email',{ exact: true }).fill('admin@luvia.test');
  await page.getByLabel('Password').fill('test-password');
  await page.getByRole('button',{ name: 'Sign in',exact: true }).click();
  await goToAdminSection(page,'Orders');
  const panel = page.getByRole('region',{ name: 'Courier shipping',exact: true });
  await panel.getByRole('button',{ name: 'Courier shipping',exact: true }).click();
  await panel.getByText('Compare sample shipping rates').click();
  await panel.getByLabel('Sample product').selectOption({ label: 'Bunny Toy' });
  await panel.getByRole('button',{ name: 'Add product' }).click();
  await expect(panel.getByLabel('Declared invoice value (₹)')).toHaveValue('349');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await expect(panel.getByLabel('Length (cm)')).toHaveValue('27');
  await expect(panel.getByLabel('Width (cm)')).toHaveValue('20');
  await expect(panel.getByLabel('Height (cm)')).toHaveValue('14');
  await expect(panel.getByRole('button',{ name: 'Compare rates' })).toBeDisabled();
  await panel.getByLabel('Origin pincode').fill('110001');
  await panel.getByLabel('Delivery pincode').fill('110001');
  await panel.getByLabel('Packed weight (kg)').fill('1');
  await panel.getByRole('button',{ name: 'Compare rates' }).click();
  await expect(panel.getByText(/Courier A: ₹80/)).toBeVisible();
  await expect(panel.getByText(/Courier B: ₹100/)).toBeVisible();
  await expect(panel.getByText(/Delhivery Surface: ₹90.*5 days/)).toBeVisible();
  await expect(panel.getByText(/Shadowfax: ₹81/)).toBeVisible();
  await panel.getByRole('button',{ name: 'Book Courier A via shiprocket' }).click();
  const dialog = page.getByRole('dialog',{ name: 'Standalone prepaid shipments' });
  await expect(dialog.getByText(/Selected courier: Courier A/)).toBeVisible();
  await expect(dialog.getByLabel('Origin pincode')).toHaveValue('110001');
  await expect(dialog.getByLabel('Delivery pincode')).toHaveValue('110001');
  await expect(dialog.getByLabel('Length (cm)')).toHaveValue('27');
  await expect(dialog.getByLabel('Product name for item 1')).toHaveValue('Bunny Toy (Rose Pink)');
  await expect(dialog.getByLabel('Unit price (₹) for item 1')).toHaveValue('349');
});
