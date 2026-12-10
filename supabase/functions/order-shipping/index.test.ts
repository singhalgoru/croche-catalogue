// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { DtdcBookingRejectedError } from './dtdc';
const { getUser,permission,rpc,from,api,delhiveryApi,shadowfaxApi,shadowfaxClient,
  dtdcRatesRequest,dtdcBook,dtdcLabel,dtdcTrack } = vi.hoisted(() => ({
  getUser: vi.fn(),permission: vi.fn(),rpc: vi.fn(),from: vi.fn(),api: vi.fn(),delhiveryApi: vi.fn(),shadowfaxApi: vi.fn(),
  shadowfaxClient: vi.fn(),dtdcRatesRequest: vi.fn(),dtdcBook: vi.fn(),dtdcLabel: vi.fn(),dtdcTrack: vi.fn(),
}));
vi.mock('https://esm.sh/@supabase/supabase-js@2',() => ({
  createClient: (_url: string,_key: string,options?: { global?: unknown }) => options?.global
    ? { auth: { getUser },rpc: permission } : { rpc,from },
}));
vi.mock('./shiprocket.ts',async importOriginal => ({
  ...await importOriginal<typeof import('./shiprocket')>(),createShiprocketClient: () => api,
}));
vi.mock('./delhivery.ts',async importOriginal => ({
  ...await importOriginal<typeof import('./delhivery')>(),createDelhiveryClient: () => delhiveryApi,
}));
vi.mock('./shadowfax.ts',async importOriginal => ({
  ...await importOriginal<typeof import('./shadowfax')>(),createShadowfaxClient: shadowfaxClient,
}));
vi.mock('./dtdc.ts',async importOriginal => ({
  ...await importOriginal<typeof import('./dtdc')>(),
  createDtdcClient: () => ({ book: dtdcBook,label: dtdcLabel,track: dtdcTrack }),
  requestDtdcRates: dtdcRatesRequest,
}));
const id = '10000000-0000-4000-8000-000000000001';
const actor = '20000000-0000-4000-8000-000000000002';
const parcel = { weight: 0.5,length: 20,breadth: 15,height: 10 };
const quotedAt = '2026-10-20T14:00:00Z';
const order = { id,status: 'paid',is_live_checkout: true,is_test_checkout: false,
  reference: 'LUV-123',created_at: quotedAt,subtotal_paise: 50000,total_paise: 50000,discount_paise: 0,shipping_paise: 0,
  fulfilment_status: 'confirmed',courier_name: '',tracking_number: '',tracking_url: '',fulfilment_updated_at: null,
  delivery_details: { name: 'Buyer',phone: '9876543210',email: 'buyer@example.test',
    addressLine1: '12 Test Street',city: 'Delhi',state: 'Delhi',pincode: '110001' } };
type Result = { data: unknown; error: { message: string } | null };
let shipping: Record<string, unknown> | null;
let warehousePickup: Record<string, unknown> | null;
let currentOrder: typeof order;
let standalone: Record<string, unknown> | null;
let pickupOrigin: Record<string, unknown> | null;
let courierOrigin: Record<string, unknown> | null;
let registration: Record<string, unknown> | null;
let updates: Record<string, unknown>[];
let failSave: boolean;
let claimError: boolean;
let jobs: { order_id: string; shipment_id: number }[];
let environment: Record<string,string>;
class Query {
  private many = false;
  private upserting = false;
  constructor(private table: string,private changes?: Record<string, unknown>) {}
  select() { return this; } eq() { return this; } is() { return this; } not() { return this; } neq() { return this; }
  in() { return this; }
  gt() { return this; } or() { return this; } order() { return this; }
  limit() { this.many=true; return this; }
  range() { this.many=true; return this; }
  update(changes: Record<string, unknown>) { this.changes=changes; return this; }
  upsert(changes: Record<string, unknown>) { this.changes=changes; this.upserting=true; return this; }
  async result(): Promise<Result> {
    if (this.changes) {
      if (this.table === 'shadowfax_pickup_origins' && this.upserting) {
        pickupOrigin ??= this.changes;
        return { data: null,error: null };
      }
      if (this.table === 'courier_pickup_origins' && this.upserting) {
        courierOrigin ??= this.changes;
        return { data: null,error: null };
      }
      updates.push(this.changes);
      if (failSave) return { data: null,error: { message: 'Database offline' } };
      if (this.table === 'delhivery_warehouse_pickups') {
        warehousePickup = { ...warehousePickup,...this.changes };
        return { data: { id: warehousePickup.id },error: null };
      }
      if (this.table === 'standalone_shipments') {
        standalone = { ...standalone,...this.changes };
        return { data: { id },error: null };
      }
      shipping = { ...shipping,...this.changes };
      return { data: { order_id: id },error: null };
    }
    return { data: this.table === 'courier_pickup_origins' ? (this.many ? courierOrigin ? [courierOrigin] : [] : courierOrigin)
      : this.table === 'courier_pickup_registrations' ? (this.many ? registration ? [registration] : [] : registration)
      : this.table === 'shadowfax_pickup_origins' ? (this.many ? pickupOrigin ? [pickupOrigin] : [] : pickupOrigin)
      : this.table === 'standalone_shipments' ? (this.many ? standalone ? [standalone] : [] : standalone)
      : this.table === 'payment_orders' ? currentOrder
      : this.table === 'seller_orders' ? { packaging_cost: 10 }
      : this.table === 'payment_order_items' ? [{ product_name: 'Rose',variant_name: 'Pink',variant_id: 'variant',quantity: 1,unit_price_paise: 50000,
        line_total_paise: 50000,seller_sales: [{ quantity: 1,gst_percent: 5,material_cost: 100,labour_cost: 50,
          packaging_cost: 10,gateway_fee_percent: 2,gateway_fee_gst_percent: 18 }] }]
      : this.table === 'delhivery_warehouse_pickups' ? warehousePickup
      : this.many ? jobs : shipping,error: null };
  }
  single() { return this.result(); } maybeSingle() { return this.result(); }
  then(resolve: (value: Result) => unknown,reject: (reason: unknown) => unknown) { return this.result().then(resolve,reject); }
}
let handle: (request: Request) => Promise<Response>;
beforeAll(async () => {
  vi.stubGlobal('Deno',{ env: { get: (key: string) => environment[key] },serve: (handler: typeof handle) => { handle=handler; } });
  await import('./index');
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  vi.clearAllMocks(); currentOrder={ ...order }; updates=[]; failSave=false; claimError=false; jobs=[];
  warehousePickup=null; standalone=null; pickupOrigin=null; courierOrigin=null; registration=null;
  environment = { SUPABASE_URL: 'https://example.test',SUPABASE_ANON_KEY: 'anon',SUPABASE_SERVICE_ROLE_KEY: 'service',
    DTDC_RATE_API_ENABLED: 'true',
    SHIPROCKET_EMAIL: 'api@example.test',SHIPROCKET_PASSWORD: 'fixture',SHIPROCKET_PICKUP_PINCODE: '110001',
    SHIPROCKET_PICKUP_LOCATION: 'Primary',CUSTOMER_WELCOME_WORKER_SECRET: 'worker-fixture',
    DELHIVERY_LIVE_TOKEN: 'fixture',DELHIVERY_PICKUP_PINCODE: '110001',DELHIVERY_PICKUP_LOCATION: 'Warehouse',
    DELHIVERY_VOLUMETRIC_DIVISOR: '5000' };
  shipping = { order_id: id,package: parcel,quotes: [{ id: 10,name: 'Courier',charge: 85,days: 3,recommended: true }],
    quoted_at: quotedAt,courier_id: 10,courier_name: 'Courier',approved_charge: 85 };
  getUser.mockResolvedValue({ data: { user: { id: actor,email_confirmed_at: quotedAt,is_anonymous: false } },error: null });
  permission.mockResolvedValue({ data: true,error: null });
  from.mockImplementation((table: string) => new Query(table));
  shadowfaxClient.mockReturnValue(shadowfaxApi);
  rpc.mockImplementation(async (name: string,args: Record<string, unknown>) => {
    if (name === 'claim_courier_pickup_registration') {
      if (registration) return { data: false,error: null };
      registration = { id: args.p_id,provider: args.p_provider,origin: args.p_origin,status: 'pending',created_by: args.p_actor };
      return { data: true,error: null };
    }
    if (name === 'finish_courier_pickup_registration' && registration) {
      registration = { ...registration,status: args.p_status };
      if (args.p_status === 'confirmed' && registration.provider === 'delhivery') {
        courierOrigin = { ...(registration.origin as Record<string, unknown>),created_by: actor };
      }
    }
    if (name === 'create_standalone_shipping') {
      standalone = { id: args.p_id,reference: 'LUV-S-TEST',created_at: quotedAt,delivery_details: args.p_address,
        items: args.p_items,subtotal_paise: args.p_subtotal,package: args.p_package,provider: args.p_provider,
        dtdc_mode: args.p_mode,commodity_id: args.p_commodity,quotes: [],quoted_at: null };
    }
    if (name === 'save_standalone_shipping_quote' && standalone) {
      standalone = { ...standalone,quotes: args.p_quotes,quoted_at: quotedAt };
    }
    if (name === 'claim_standalone_shipping') {
      if (!standalone || standalone.operation || standalone.review_required || standalone.awb || standalone.shipment_id) {
        return { data: null,error: { message: 'Shipment already exists or needs reconciliation.' } };
      }
      const quote = (standalone.quotes as { id: number; name: string; charge: number }[]).find(q => q.id === args.p_courier_id);
      if (!quote || args.p_quoted_at !== standalone.quoted_at) return { data: null,error: { message: 'Invalid quote.' } };
      standalone = { ...standalone,operation: args.p_operation,courier_id: quote.id,courier_name: quote.name,approved_charge: quote.charge };
      return { data: standalone,error: null };
    }
    if (name === 'claim_delhivery_pickup') {
      if (warehousePickup) return { data: null,error: { message: 'This warehouse already has an open pickup request.' } };
      warehousePickup = { id: args.p_id,pickup_date: args.p_date,pickup_time: args.p_time,package_count: args.p_count,
        state: 'pending',pickup_id: null,created_at: new Date().toISOString(),last_error: null };
    }
    if (name === 'resolve_delhivery_pickup') warehousePickup = null;
    return name === 'claim_order_shipping' && claimError
      ? { data: null,error: { message: 'Shipment already exists or needs reconciliation.' } }
      : { data: name === 'claim_order_shipping' ? shipping : true,error: null };
  });
  api.mockImplementation(async (path: string) => {
    if (path.startsWith('/courier/serviceability')) return { data: {
      recommended_courier_company_id: 10,available_courier_companies: [
        { courier_company_id: 10,courier_name: 'Courier',rate: 85,estimated_delivery_days: '3' },
      ],
    } };
    if (path === '/orders/create/adhoc') return { order_id: 111,shipment_id: 222 };
    if (path === '/courier/assign/awb') return { awb_assign_status: 1,response: {
      data: { shipment_id: 222,courier_company_id: 10,awb_code: 'AWB123' },
    } };
    if (path === '/courier/generate/pickup') return { pickup_status: 1 };
    if (path === '/courier/generate/label') return { label_created: 1,label_url: 'https://labels.example/label.pdf' };
    if (path.startsWith('/courier/track/shipment')) return { tracking_data: {
      track_status: 1,shipment_track: [{ current_status: 'IN TRANSIT' }],
    } };
    throw new Error('Unexpected API endpoint');
  });
  dtdcRatesRequest.mockResolvedValue({ status: true,serviceCode: [
    { serviceCode: 'D71',serviceName: 'B2C SMART EXPRESS',totalAmount: '85',tat: '2' },
    { serviceCode: 'P7X',serviceName: 'B2C PRIORITY',totalAmount: '95',tat: '3' },
  ] });
  dtdcBook.mockResolvedValue('DT123456');
  dtdcLabel.mockResolvedValue(new TextEncoder().encode('%PDF-test'));
  dtdcTrack.mockResolvedValue('IN TRANSIT');
});
const request = (body: unknown,authorization: string | null='Bearer admin') => new Request('https://example.test/shipping',{
  method: 'POST',headers: { 'Content-Type': 'application/json',...(authorization ? { Authorization: authorization } : {}) },
  body: JSON.stringify(body),
});
const book = () => request({ action: 'book',orderId: id,courierId: 10,quotedAt,readyToShip: true });
const configureDtdc = () => Object.assign(environment,{
  DTDC_RATE_API_ENABLED: 'true',DTDC_RATE_API_TOKEN: 'rate-token-fixture',DTDC_RATE_CUSTOMER_CODE: 'GL25225',DTDC_PICKUP_PINCODE: '110001',
  DTDC_BOOKING_API_KEY: 'booking-key-fixture',DTDC_TRACKING_TOKEN: 'tracking-token-fixture',
  DTDC_PICKUP_NAME: 'Luvia',DTDC_PICKUP_PHONE: '9876543210',DTDC_PICKUP_ADDRESS_LINE_1: 'Pickup Road',
  DTDC_PICKUP_ADDRESS_LINE_2: 'Shop 1',DTDC_PICKUP_CITY: 'Delhi',DTDC_PICKUP_STATE: 'Delhi',
  DTDC_COMMODITY_ID: '7',
});
it('requires verified admin MFA and rejects unauthorized worker calls',async () => {
  expect((await handle(request({ action: 'status',orderId: id },null))).status).toBe(401);
  permission.mockResolvedValueOnce({ data: false,error: null });
  expect((await handle(book())).status).toBe(403);
  expect((await handle(request({ action: 'sync-due' }))).status).toBe(401);
  expect(api).not.toHaveBeenCalled(); expect(from).not.toHaveBeenCalled();
});
const standaloneCreate = () => request({ action: 'standalone-create',shipmentId: id,provider: 'shiprocket',
  originPincode: '110001',address: order.delivery_details,parcel,items: [{ name: 'Rose',sku: 'ROSE-1',quantity: 2,unitPrice: 250,gstPercent: 5 }] });
it('rejects a mismatched origin before creating or booking a shipment',async () => {
  const invalid = await handle(request({ action: 'standalone-create',shipmentId: id,provider: 'shiprocket',originPincode: '122001',
    address: order.delivery_details,parcel,items: [{ name: 'Rose',sku: 'ROSE-1',quantity: 1,unitPrice: 250,gstPercent: null }] }));
  expect(invalid.status).toBe(400);
  expect((await invalid.json()).error).toMatch(/registered pickup location/);
  expect(rpc).not.toHaveBeenCalledWith('create_standalone_shipping',expect.anything());
  expect((await handle(standaloneCreate())).status).toBe(200);
  expect((await handle(request({ action: 'standalone-quote',shipmentId: id }))).status).toBe(200);
  environment.SHIPROCKET_PICKUP_PINCODE = '122001';
  const booking = await handle(request({ action: 'standalone-book',shipmentId: id,courierId: 10,quotedAt,readyToShip: true }));
  expect(booking.status).toBe(400);
  expect((await booking.json()).error).toMatch(/registered pickup location/);
  expect(api.mock.calls.some(([path]) => path === '/orders/create/adhoc')).toBe(false);
});
it('compares rates using the requested origin instead of the configured origin',async () => {
  configureDtdc();
  delhiveryApi.mockImplementation(async (path: string) => path.startsWith('/c/api/pin-codes')
    ? { delivery_codes: [{ postal_code: { pin: 110001,pre_paid: 'Y' } }] }
    : path.startsWith('/api/dc/expected_tat') ? { success: true,data: { tat: 3 } } : [{ total_amount: 90 }]);
  const response = await handle(request({ action: 'sample-rates',originPincode: '122001',pincode: '110001',
    parcel,invoiceValue: 500,dtdcMode: 'AIR' }));
  expect(response.status).toBe(200);
  const result = await response.json();
  expect(result.providers[0].error).toBeNull();
  expect(api.mock.calls.find(([path]) => path.startsWith('/courier/serviceability'))?.[0]).toContain('pickup_postcode=122001');
  expect(delhiveryApi.mock.calls.find(([path]) => path.startsWith('/api/kinko'))?.[0]).toContain('o_pin=122001');
  expect(dtdcRatesRequest).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({ originPincode: '122001' }));
});
it('lists Shiprocket pickup locations and uses the selected snapshot for quote and booking',async () => {
  const original = api.getMockImplementation()!;
  const pickup = { id: 501,pickup_location: 'Workshop',pin_code: '122001',name: 'Seller',
    phone: '9876543210',address: 'Test Road',address_2: '',city: 'Gurgaon',state: 'Haryana' };
  api.mockImplementation(async (path: string,body?: unknown) => path === '/settings/company/pickup'
    ? { data: { shipping_address: [pickup] } } : original(path,body));
  const listed = await handle(request({ action: 'courier-origins-list',provider: 'shiprocket' }));
  expect(await listed.json()).toMatchObject({ origins: [{ id: '501',nickname: 'Workshop',pincode: '122001' }] });
  const draft = { action: 'standalone-create',shipmentId: id,provider: 'shiprocket',courierOriginId: '501',
    originPincode: '122001',address: order.delivery_details,parcel,
    items: [{ name: 'Rose',sku: 'ROSE-1',quantity: 1,unitPrice: 500,gstPercent: null }] };
  expect((await handle(request({ ...draft,originPincode: '110001' }))).status).toBe(400);
  expect((await handle(request(draft))).status).toBe(200);
  expect((await handle(request({ action: 'standalone-quote',shipmentId: id }))).status).toBe(200);
  expect((await handle(request({ action: 'standalone-book',shipmentId: id,courierId: 10,quotedAt,readyToShip: true }))).status).toBe(200);
  expect(api.mock.calls.find(([path]) => path.startsWith('/courier/serviceability'))?.[0]).toContain('pickup_postcode=122001');
  expect(api).toHaveBeenCalledWith('/orders/create/adhoc',expect.objectContaining({ pickup_location: 'Workshop' }));
});
it('blocks booking if a Shiprocket pickup address changes after the draft is saved',async () => {
  const original = api.getMockImplementation()!;
  const pickup = { id: 501,pickup_location: 'Workshop',pin_code: '122001',name: 'Seller',
    phone: '9876543210',address: 'Test Road',address_2: '',city: 'Gurgaon',state: 'Haryana' };
  api.mockImplementation(async (path: string,body?: unknown) => path === '/settings/company/pickup'
    ? { data: { shipping_address: [pickup] } } : original(path,body));
  const draft = { action: 'standalone-create',shipmentId: id,provider: 'shiprocket',courierOriginId: '501',
    originPincode: '122001',address: order.delivery_details,parcel,
    items: [{ name: 'Rose',sku: 'ROSE-1',quantity: 1,unitPrice: 500,gstPercent: null }] };
  expect((await handle(request(draft))).status).toBe(200);
  expect((await handle(request({ action: 'standalone-quote',shipmentId: id }))).status).toBe(200);
  pickup.address = 'Changed Road';
  const response = await handle(request({ action: 'standalone-book',shipmentId: id,courierId: 10,quotedAt,readyToShip: true }));
  expect(response.status).toBe(400);
  expect((await response.json()).error).toMatch(/pickup details changed/i);
  expect(api.mock.calls.some(([path]) => path === '/orders/create/adhoc')).toBe(false);
});
it('uses a saved DTDC address for the fresh rate and booking payload',async () => {
  configureDtdc(); environment.DTDC_BOOKING_ENABLED = 'true';
  const originId = '30000000-0000-4000-8000-000000000003';
  const origin = { id: originId,provider: 'dtdc',nickname: 'Workshop',pincode: '122001',details: {
    name: 'Seller',phone: '9876543210',address_line_1: 'Test Road',address_line_2: '',city: 'Gurgaon',state: 'Haryana' } };
  expect((await handle(request({ action: 'courier-origins-create',origin }))).status).toBe(200);
  expect((await handle(request({ action: 'courier-origins-create',origin }))).status).toBe(200);
  expect((await handle(request({ action: 'courier-origins-create',origin: { ...origin,pincode: '110001' } }))).status).toBe(400);
  const draft = { action: 'standalone-create',shipmentId: id,provider: 'dtdc',courierOriginId: originId,
    originPincode: '122001',dtdcMode: 'AIR',commodityId: '37',address: order.delivery_details,parcel,
    items: [{ name: 'Toy',sku: 'TOY-1',quantity: 1,unitPrice: 500,gstPercent: null }] };
  expect((await handle(request(draft))).status).toBe(200);
  expect((await handle(request({ action: 'standalone-quote',shipmentId: id }))).status).toBe(200);
  expect((await handle(request({ action: 'standalone-book',shipmentId: id,courierId: 1,quotedAt,readyToShip: true }))).status).toBe(200);
  expect(dtdcRatesRequest).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({ originPincode: '122001' }));
  expect(dtdcBook).toHaveBeenCalledWith(expect.objectContaining({ consignments: [expect.objectContaining({
    origin_details: expect.objectContaining({ address_line_1: 'Test Road',pincode: '122001' }),
  })] }));
});
it('registers a Delhivery warehouse and uses its name and pincode for booking',async () => {
  delhiveryApi.mockImplementation(async (path: string) => {
    if (path === '/api/backend/clientwarehouse/create/') return { success: true,data: { name: 'Workshop',pincode: 122001 } };
    if (path.startsWith('/c/api/pin-codes')) return { delivery_codes: [{ postal_code: { pin: 110001,pre_paid: 'Y' } }] };
    if (path.startsWith('/api/kinko')) return [{ total_amount: 85 }];
    if (path.startsWith('/api/dc/expected_tat')) return { success: true,data: { tat: 4 } };
    if (path === '/api/cmu/create.json') return { success: true,packages: [
      { waybill: '1234567890',status: 'Success',serviceable: true,refnum: 'LUV-S-TEST' },
    ] };
    throw new Error('Unexpected Delhivery endpoint');
  });
  const originId = '30000000-0000-4000-8000-000000000003';
  const details = { id: originId,provider: 'delhivery',nickname: 'Workshop',pincode: '122001',name: 'Seller',
    phone: '9876543210',email: 'seller@example.test',address_line_1: 'Test Road',address_line_2: '',
    city: 'Gurgaon',state: 'Haryana' };
  expect((await handle(request({ action: 'courier-register',registration: details }))).status).toBe(200);
  const draft = { action: 'standalone-create',shipmentId: id,provider: 'delhivery',courierOriginId: originId,
    originPincode: '122001',address: order.delivery_details,parcel,
    items: [{ name: 'Rose',sku: 'ROSE-1',quantity: 1,unitPrice: 500,gstPercent: null }] };
  expect((await handle(request(draft))).status).toBe(200);
  expect((await handle(request({ action: 'standalone-quote',shipmentId: id }))).status).toBe(200);
  expect((await handle(request({ action: 'standalone-book',shipmentId: id,courierId: 1,quotedAt,readyToShip: true }))).status).toBe(200);
  expect(delhiveryApi.mock.calls.find(([path]) => path.startsWith('/api/kinko'))?.[0]).toContain('o_pin=122001');
  const body = delhiveryApi.mock.calls.find(([path]) => path === '/api/cmu/create.json')?.[1];
  expect(JSON.parse(String(body).replace(/^format=json&data=/,''))).toMatchObject({ pickup_location: { name: 'Workshop' } });
});
it('does not repeat a courier registration after an ambiguous provider failure',async () => {
  delhiveryApi.mockRejectedValue(new Error('Provider timeout'));
  const details = { id: '30000000-0000-4000-8000-000000000003',provider: 'delhivery',nickname: 'Workshop',
    pincode: '122001',name: 'Seller',phone: '9876543210',email: 'seller@example.test',
    address_line_1: 'Test Road',address_line_2: '',city: 'Gurgaon',state: 'Haryana' };
  const input = { action: 'courier-register',registration: details };
  expect((await handle(request(input))).status).toBe(400);
  expect((await handle(request(input))).status).toBe(400);
  expect(delhiveryApi).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledWith('finish_courier_pickup_registration',expect.objectContaining({ p_status: 'review' }));
});
it('registers a Shiprocket pickup and verifies it in the provider address list',async () => {
  const pickup = { id: 501,pickup_location: 'Workshop',pin_code: '122001',name: 'Seller',
    phone: '9876543210',address: 'Test Road',address_2: '',city: 'Gurgaon',state: 'Haryana' };
  api.mockImplementation(async (path: string) => path === '/settings/company/addpickup'
    ? { success: true,pickup_id: 501 } : { data: { shipping_address: [pickup] } });
  const details = { id: '30000000-0000-4000-8000-000000000003',provider: 'shiprocket',nickname: 'Workshop',
    pincode: '122001',name: 'Seller',phone: '9876543210',email: 'seller@example.test',
    address_line_1: 'Test Road',address_line_2: '',city: 'Gurgaon',state: 'Haryana' };
  expect((await handle(request({ action: 'courier-register',registration: details }))).status).toBe(200);
  expect(api).toHaveBeenCalledWith('/settings/company/addpickup',expect.objectContaining({
    pickup_location: 'Workshop',address: 'Test Road',pin_code: '122001',
  }));
  expect(rpc).toHaveBeenCalledWith('finish_courier_pickup_registration',expect.objectContaining({ p_status: 'confirmed' }));
});
it('requires admin MFA before accessing or registering courier pickup addresses',async () => {
  permission.mockResolvedValue({ data: false,error: null });
  for (const action of ['courier-origins-list','courier-origins-create','courier-register','courier-registration-resolve']) {
    expect((await handle(request({ action }))).status).toBe(403);
  }
  expect(api).not.toHaveBeenCalled(); expect(delhiveryApi).not.toHaveBeenCalled(); expect(rpc).not.toHaveBeenCalled();
});
it('creates, requotes and books a separate prepaid shipment without accessing payment orders',async () => {
  expect((await handle(standaloneCreate())).status).toBe(200);
  expect((await handle(request({ action: 'standalone-quote',shipmentId: id }))).status).toBe(200);
  const response = await handle(request({ action: 'standalone-book',shipmentId: id,courierId: 10,quotedAt,readyToShip: true }));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ reference: 'LUV-S-TEST',awb: 'AWB123',subtotal: 500 });
  expect(from.mock.calls.some(([table]) => table === 'payment_orders')).toBe(false);
  expect(api).toHaveBeenCalledWith('/orders/create/adhoc',expect.objectContaining({
    order_id: 'LUV-S-TEST',payment_method: 'Prepaid',sub_total: 500,
    order_items: [expect.objectContaining({ sku: 'ROSE-1',units: 2,selling_price: 250 })],
  }));
  expect((await handle(request({ action: 'standalone-book',shipmentId: id,courierId: 10,quotedAt,readyToShip: true }))).status).toBe(400);
  expect(api.mock.calls.filter(([path]) => path === '/orders/create/adhoc')).toHaveLength(1);
});
it('does not book a standalone shipment when the approved rate rises',async () => {
  await handle(standaloneCreate());
  await handle(request({ action: 'standalone-quote',shipmentId: id }));
  api.mockResolvedValueOnce({ data: { recommended_courier_company_id: 10,available_courier_companies: [
    { courier_company_id: 10,courier_name: 'Courier',rate: 100,estimated_delivery_days: '3' },
  ] } });
  const response = await handle(request({ action: 'standalone-book',shipmentId: id,courierId: 10,quotedAt,readyToShip: true }));
  expect(response.status).toBe(400);
  expect((await response.json()).error).toMatch(/price changed/);
  expect(api.mock.calls.some(([path]) => path === '/orders/create/adhoc')).toBe(false);
});
it('blocks repeat standalone booking after ambiguous provider creation',async () => {
  await handle(standaloneCreate());
  await handle(request({ action: 'standalone-quote',shipmentId: id }));
  api.mockImplementation(async (path: string) => {
    if (path.startsWith('/courier/serviceability')) return { data: { available_courier_companies: [
      { courier_company_id: 10,courier_name: 'Courier',rate: 85,estimated_delivery_days: '3' },
    ] } };
    if (path === '/orders/create/adhoc') return { order_id: 111,shipment_id: 222 };
    throw new Error('Provider timed out');
  });
  const body = { action: 'standalone-book',shipmentId: id,courierId: 10,quotedAt,readyToShip: true };
  const response = await handle(request(body));
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ reviewRequired: true });
  expect(standalone).toMatchObject({ provider_order_id: 111,shipment_id: 222,review_required: true });
  expect((await handle(request(body))).status).toBe(400);
  expect(api.mock.calls.filter(([path]) => path === '/orders/create/adhoc')).toHaveLength(1);
});
it('books DTDC standalone shipments with the selected commodity and returns a PDF waybill',async () => {
  configureDtdc();
  environment.DTDC_BOOKING_ENABLED = 'true';
  const create = { action: 'standalone-create',shipmentId: id,provider: 'dtdc',dtdcMode: 'SURFACE',commodityId: '37',
    address: order.delivery_details,parcel,items: [{ name: 'Toy',sku: 'TOY-1',quantity: 2,unitPrice: 125.25,gstPercent: null }] };
  expect((await handle(request(create))).status).toBe(200);
  expect((await handle(request({ action: 'standalone-quote',shipmentId: id }))).status).toBe(200);
  const response = await handle(request({ action: 'standalone-book',shipmentId: id,courierId: 1,quotedAt,readyToShip: true }));
  expect(response.status).toBe(200);
  expect(dtdcBook).toHaveBeenCalledWith({ consignments: [expect.objectContaining({
    customer_reference_number: 'LUV-S-TEST',commodity_id: '37',service_type_id: 'B2C SMART EXPRESS',
    declared_value: '250.5',cod_amount: '0',
  })] });
  const label = await handle(request({ action: 'standalone-label',shipmentId: id }));
  expect(label.status).toBe(200);
  expect(await label.json()).toMatchObject({ awb: 'DT123456',labelPdf: btoa('%PDF-test') });
});
it('books a standalone Delhivery shipment and generates its waybill link',async () => {
  delhiveryApi.mockImplementation(async (path: string) => {
    if (path.startsWith('/c/api/pin-codes')) return { delivery_codes: [{ postal_code: { pin: 110001,pre_paid: 'Y' } }] };
    if (path.startsWith('/api/kinko')) return [{ total_amount: 85 }];
    if (path.startsWith('/api/dc/expected_tat')) return { success: true,data: { tat: 4 } };
    if (path === '/api/cmu/create.json') return { success: true,packages: [
      { status: 'Success',serviceable: true,refnum: 'LUV-S-TEST',waybill: '1234567890' },
    ] };
    if (path.startsWith('/api/p/packing_slip')) return { packages: [{ wbn: '1234567890',pdf_download_link: 'https://labels.example/waybill.pdf' }] };
    throw new Error('Unexpected Delhivery endpoint');
  });
  const create = { action: 'standalone-create',shipmentId: id,provider: 'delhivery',address: order.delivery_details,
    parcel,items: [{ name: 'Toy',sku: 'TOY-1',quantity: 1,unitPrice: 500,gstPercent: null }] };
  await handle(request(create));
  expect((await handle(request({ action: 'standalone-quote',shipmentId: id }))).status).toBe(200);
  expect((await handle(request({ action: 'standalone-book',shipmentId: id,courierId: 1,quotedAt,readyToShip: true }))).status).toBe(200);
  const label = await handle(request({ action: 'standalone-label',shipmentId: id }));
  expect(await label.json()).toMatchObject({ awb: '1234567890',labelUrl: 'https://labels.example/waybill.pdf' });
});
it('uses actual standalone item GST and SKU for a Shadowfax prepaid booking',async () => {
  Object.assign(environment,{ SHADOWFAX_API_TOKEN: 'fixture',SHADOWFAX_PICKUP_PINCODE: '110001',
    SHADOWFAX_SUPPLY_CHAIN: 'regular',SHADOWFAX_ENVIRONMENT: 'production',SHADOWFAX_BOOKING_ENABLED: 'true',
    SHADOWFAX_PICKUP_NAME: 'Shop',SHADOWFAX_PICKUP_PHONE: '9876543210',SHADOWFAX_PICKUP_ADDRESS: 'Pickup Road',
    SHADOWFAX_PICKUP_CITY: 'Delhi' });
  shadowfaxApi.mockImplementation(async (path: string) => {
    if (path.includes('service=seller_pickup')) return [{ code: 110001,services: ['Marketplace'] }];
    if (path.includes('service=seller_delivery')) return [{ code: 110001,services: ['RTS'] }];
    if (path.includes('service=customer_delivery')) return [{ code: 110001,services: ['Regular'] }];
    if (path.includes('rate_calculator')) return { message: 'Success',zone: 'A',shipping_rate: '70.00',gst: '12.60' };
    if (path === '/v3/clients/orders/') return { message: 'Success',data: { client_order_id: 'LUV-S-TEST',awb_number: 'SF123' } };
    throw new Error('Unexpected Shadowfax endpoint');
  });
  const create = { action: 'standalone-create',shipmentId: id,provider: 'shadowfax',address: order.delivery_details,
    parcel,items: [{ name: 'Toy',sku: 'TOY-1',quantity: 2,unitPrice: 105,gstPercent: 5 }] };
  await handle(request(create));
  expect((await handle(request({ action: 'standalone-quote',shipmentId: id }))).status).toBe(200);
  expect((await handle(request({ action: 'standalone-book',shipmentId: id,courierId: 1,quotedAt,readyToShip: true }))).status).toBe(200);
  expect(shadowfaxApi).toHaveBeenCalledWith('/v3/clients/orders/',expect.objectContaining({
    order_details: expect.objectContaining({ client_order_id: 'LUV-S-TEST',product_value: 200,payment_mode: 'prepaid',cod_amount: 0 }),
    product_details: [expect.objectContaining({ sku_id: 'TOY-1',price: 105,additional_details: { quantity: 2 } })],
  }));
});
it('saves a named Shadowfax origin and uses its snapshot for rates, pickup and returns',async () => {
    Object.assign(environment,{ SHADOWFAX_API_TOKEN: 'fixture',SHADOWFAX_PICKUP_PINCODE: '110001',
      SHADOWFAX_SUPPLY_CHAIN: 'regular',SHADOWFAX_ENVIRONMENT: 'production',SHADOWFAX_BOOKING_ENABLED: 'true',
      SHADOWFAX_PICKUP_NAME: 'Shop',SHADOWFAX_PICKUP_PHONE: '9876543210',SHADOWFAX_PICKUP_ADDRESS: 'Default Road',
      SHADOWFAX_PICKUP_CITY: 'Delhi' });
    const originId = '30000000-0000-4000-8000-000000000003';
    const origin = { nickname: 'Workshop',name: 'Seller',contact: '9876543210',address_line_1: 'Test Road',city: 'Delhi',pincode: '122001' };
    const createOrigin = { action: 'shadowfax-origins-create',originId,origin };
    expect((await handle(request(createOrigin))).status).toBe(200);
    expect((await handle(request(createOrigin))).status).toBe(200);
    expect((await handle(request({ ...createOrigin,origin: { ...origin,city: 'Other' } }))).status).toBe(400);
    const listed = await handle(request({ action: 'shadowfax-origins-list' }));
    expect(await listed.json()).toMatchObject({ origins: [expect.objectContaining({ id: originId,...origin })] });
    shadowfaxApi.mockImplementation(async (path: string,body?: Record<string, unknown>) => {
      if (path.startsWith('/v1/clients/serviceability/')) {
        const code = new URLSearchParams(path.split('?')[1]).get('pincodes');
        return [{ code,services: ['Marketplace','RTS','Regular'] }];
      }
      if (path === '/v1/clients/rate_calculator/') {
        expect(body?.origin_pincode).toBe(122001);
        return { message: 'Success',zone: 'A',shipping_rate: '80',gst: '5' };
      }
      if (path === '/v3/clients/orders/') return { message: 'Success',data: { client_order_id: 'LUV-S-TEST',awb_number: 'SF123' } };
      throw new Error('Unexpected Shadowfax endpoint');
    });
    const draft = { action: 'standalone-create',shipmentId: id,provider: 'shadowfax',originPincode: '122001',
      shadowfaxOriginId: originId,address: order.delivery_details,parcel,
      items: [{ name: 'Toy',sku: 'TOY-1',quantity: 1,unitPrice: 500,gstPercent: 5 }] };
    expect((await handle(request({ ...draft,originPincode: '110001' }))).status).toBe(400);
    expect((await handle(request(draft))).status).toBe(200);
    expect((await handle(request({ action: 'standalone-quote',shipmentId: id }))).status).toBe(200);
    expect((await handle(request({ action: 'standalone-book',shipmentId: id,courierId: 1,quotedAt,readyToShip: true }))).status).toBe(200);
    expect(shadowfaxApi).toHaveBeenCalledWith('/v3/clients/orders/',expect.objectContaining({
      pickup_details: expect.objectContaining({ name: 'Seller',address_line_1: 'Test Road',pincode: 122001 }),
      return_details: expect.objectContaining({ name: 'Seller',address_line_1: 'Test Road',pincode: 122001 }),
    }));
});
it('requires admin MFA before accessing standalone shipments',async () => {
  permission.mockResolvedValueOnce({ data: false,error: null });
  expect((await handle(standaloneCreate())).status).toBe(403);
  expect(rpc).not.toHaveBeenCalled();
  expect(from).not.toHaveBeenCalled();
});
it('requires admin MFA before listing or saving Shadowfax pickup addresses',async () => {
  permission.mockResolvedValue({ data: false,error: null });
  expect((await handle(request({ action: 'shadowfax-origins-list' }))).status).toBe(403);
  expect((await handle(request({ action: 'shadowfax-origins-create' }))).status).toBe(403);
  expect(from).not.toHaveBeenCalled();
});
it('rejects malformed and unsupported requests',async () => {
  expect((await handle(request({ action: 'book',orderId: 'bad' }))).status).toBe(400);
  expect((await handle(request({ action: 'delete',orderId: id }))).status).toBe(400);
  expect(api).not.toHaveBeenCalled();
});
it('loads status without requiring provider configuration or calling Shiprocket',async () => {
  delete environment.SHIPROCKET_EMAIL;
  const response=await handle(request({ action: 'status',orderId: id }));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ parcel,quotes: shipping?.quotes,awb: null,fulfilment: { status: 'confirmed' } });
  expect(api).not.toHaveBeenCalled();
});
it('returns admin-only saved cost basis without creating a provider shipment',async () => {
  const response = await handle(request({ action: 'status',orderId: id }));
  const data = await response.json();
  expect(data).toMatchObject({ marginBasis: {
    revenue: 500,gst: 500 * 5 / 105,productCosts: 160,
  } });
  expect(data.marginBasis.gatewayFee).toBeCloseTo(11.8);
  expect(api).not.toHaveBeenCalled();
});
it('rejects unpaid, test and non-live orders before provider calls',async () => {
  for (const change of [{ status: 'link_created' },{ is_test_checkout: true },{ is_live_checkout: false }]) {
    currentOrder={ ...order,...change };
    expect((await handle(book())).status).toBe(400);
  }
  expect(api).not.toHaveBeenCalled();
});
it('reports missing pickup configuration and does not claim or book an order',async () => {
  delete environment.SHIPROCKET_PICKUP_LOCATION;
  expect((await handle(book())).status).toBe(503);
  expect(rpc).not.toHaveBeenCalled(); expect(api).not.toHaveBeenCalled();
});
it('quotes the measured package with dimensions and persists server-owned courier options',async () => {
  const response=await handle(request({ action: 'quote',orderId: id,parcel }));
  expect(response.status).toBe(200);
  expect(api.mock.calls[0][0]).toContain('weight=0.5&length=20&breadth=15&height=10&cod=0');
  expect(rpc).toHaveBeenCalledWith('save_order_shipping_quote',{
    p_order_id: id,p_package: parcel,p_actor: actor,p_quotes: [{ id: 10,name: 'Courier',charge: 85,days: 3,recommended: true }],
  });
  expect(api).not.toHaveBeenCalledWith('/orders/create/adhoc',expect.anything());
});
it('quotes DTDC with the account customer code, declared value, prepaid COD zero and selected mode',async () => {
  configureDtdc();
  const response = await handle(request({ action: 'quote',orderId: id,provider: 'dtdc',dtdcMode: 'SURFACE',commodityId: '37',parcel }));
  expect(response.status).toBe(200);
  expect(dtdcRatesRequest).toHaveBeenCalledWith('rate-token-fixture',expect.objectContaining({
    originPincode: '110001',destPincode: '110001',weight: 0.5,invoiceValue: 500,mode: 'SURFACE',
    codAmount: '0',customerCode: 'GL25225',
  }));
  expect(dtdcRatesRequest.mock.calls[0][1].expectedBookingDate).toMatch(/^\d{4}-\d{2}-\d{1,2}$/);
  expect(rpc).toHaveBeenCalledWith('save_dtdc_shipping_quote',expect.objectContaining({
    p_quotes: expect.arrayContaining([expect.objectContaining({ serviceCode: 'D71',mode: 'SURFACE',commodityId: '37' })]),
  }));
});
it('blocks DTDC rate calls when its production rate feature flag is disabled',async () => {
  configureDtdc();
  environment.DTDC_RATE_API_ENABLED = 'false';
  const response = await handle(request({ action: 'quote',orderId: id,provider: 'dtdc',commodityId: '7',parcel }));
  expect(response.status).toBe(400);
  expect(dtdcRatesRequest).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});
it('blocks DTDC booking unless explicitly enabled and configuration is complete',async () => {
  shipping = { ...shipping,provider: 'dtdc',courier_id: 1,approved_charge: 85,
    quotes: [{ id: 1,name: 'B2C SMART EXPRESS',charge: 85,days: 2,recommended: false,serviceCode: 'D71',mode: 'AIR',commodityId: '7' }] };
  configureDtdc();
  const response = await handle(request({ action: 'book',orderId: id,courierId: 1,quotedAt,readyToShip: true }));
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: expect.stringContaining('booking is disabled') });
  expect(rpc).not.toHaveBeenCalled(); expect(dtdcBook).not.toHaveBeenCalled();
});
it('rechecks the selected DTDC service and persists the AWB after explicit admin approval',async () => {
  configureDtdc();
  environment.DTDC_BOOKING_ENABLED = 'true';
  shipping = { ...shipping,provider: 'dtdc',courier_id: 1,approved_charge: 85,
    quotes: [{ id: 1,name: 'B2C SMART EXPRESS',charge: 85,days: 2,recommended: false,serviceCode: 'D71',mode: 'AIR',commodityId: '7' }] };
  const response = await handle(request({ action: 'book',orderId: id,courierId: 1,quotedAt,readyToShip: true }));
  expect(response.status).toBe(200);
  expect(dtdcRatesRequest).toHaveBeenCalledTimes(1);
  expect(dtdcBook).toHaveBeenCalledWith(expect.objectContaining({ consignments: [expect.objectContaining({
    service_type_id: 'B2C SMART EXPRESS',customer_code: 'GL25225',commodity_id: '7',
    cod_amount: '0',declared_value: '500',customer_reference_number: 'LUV-123',
  })] }));
  expect(updates).toContainEqual(expect.objectContaining({ awb: 'DT123456',shipment_id: null,operation: null }));
  expect(await response.json()).toMatchObject({ provider: 'dtdc',awb: 'DT123456',shipmentId: null });
});
it('distinguishes definitive DTDC rejection from an ambiguous booking outcome',async () => {
  configureDtdc();
  environment.DTDC_BOOKING_ENABLED = 'true';
  shipping = { ...shipping,provider: 'dtdc',courier_id: 1,approved_charge: 85,
    quotes: [{ id: 1,name: 'B2C SMART EXPRESS',charge: 85,days: 2,recommended: false,serviceCode: 'D71',mode: 'AIR',commodityId: '7' }] };
  dtdcBook.mockRejectedValueOnce(new DtdcBookingRejectedError('Insufficient Amount'));
  const rejected = await handle(request({ action: 'book',orderId: id,courierId: 1,quotedAt,readyToShip: true }));
  expect(rejected.status).toBe(400);
  expect(await rejected.json()).toMatchObject({ error: 'Insufficient Amount',reviewRequired: false });
  expect(updates).toContainEqual(expect.objectContaining({ review_required: false,operation: null }));
  updates = [];
  dtdcBook.mockRejectedValueOnce(new Error('Network timeout'));
  const ambiguous = await handle(request({ action: 'book',orderId: id,courierId: 1,quotedAt,readyToShip: true }));
  expect(ambiguous.status).toBe(400);
  expect(await ambiguous.json()).toMatchObject({ reviewRequired: true });
  expect(updates).toContainEqual(expect.objectContaining({ review_required: true,operation: null }));
  expect(dtdcBook).toHaveBeenCalledTimes(2);
});
it('returns DTDC labels as bounded PDF data, tracks the AWB and never fakes pickup',async () => {
  configureDtdc();
  shipping = { ...shipping,provider: 'dtdc',awb: 'DT123456' };
  const label = await handle(request({ action: 'label',orderId: id }));
  expect(label.status).toBe(200);
  expect(await label.json()).toMatchObject({ provider: 'dtdc',labelPdf: btoa('%PDF-test') });
  expect(shipping?.label_url).toBeUndefined();
  expect((await handle(request({ action: 'pickup',orderId: id }))).status).toBe(400);
  expect(await (await handle(request({ action: 'pickup',orderId: id }))).json())
    .toMatchObject({ error: expect.stringContaining('manually with the account team') });
  expect(dtdcBook).not.toHaveBeenCalled();
  const tracking = await handle(request({ action: 'sync',orderId: id }));
  expect(tracking.status).toBe(200);
  expect(dtdcTrack).toHaveBeenCalledWith('DT123456');
  expect(rpc).toHaveBeenCalledWith('sync_order_shipping',{ p_order_id: id,p_status: 'IN TRANSIT' });
});
it('books only after approval and persists provider IDs before assigning AWB',async () => {
  const response=await handle(book());
  expect(response.status).toBe(200);
  expect(rpc).toHaveBeenCalledWith('claim_order_shipping',expect.objectContaining({
    p_action: 'book',p_actor: actor,p_courier_id: 10,p_quoted_at: quotedAt,
  }));
  expect(updates[0]).toMatchObject({ provider_order_id: 111,shipment_id: 222 });
  expect(updates[1]).toMatchObject({ awb: 'AWB123',operation: null });
  expect(api).toHaveBeenCalledWith('/courier/assign/awb',{ shipment_id: 222,courier_id: 10 });
  expect(rpc).not.toHaveBeenCalledWith('sync_order_shipping',expect.anything());
});
it('requires explicit ready-to-ship approval and the quoted version',async () => {
  const response=await handle(request({ action: 'book',orderId: id,courierId: 10 }));
  expect(response.status).toBe(400);
  expect(rpc).not.toHaveBeenCalled(); expect(api).not.toHaveBeenCalled();
});
it('stops duplicate and concurrent booking attempts before provider side effects',async () => {
  claimError=true;
  expect((await handle(book())).status).toBe(400);
  expect(api).not.toHaveBeenCalled();
});
it('requires fresh approval if the courier rate increases',async () => {
  if (shipping) shipping.approved_charge=80;
  expect((await handle(book())).status).toBe(400);
  expect(updates).toContainEqual(expect.objectContaining({ operation: null,review_required: false }));
  expect(api).not.toHaveBeenCalledWith('/orders/create/adhoc',expect.anything());
});
it('marks ambiguous order creation for reconciliation without retrying',async () => {
  api.mockImplementationOnce(async () => ({ data: { available_courier_companies: [
    { courier_company_id: 10,courier_name: 'Courier',rate: 85 },
  ] } })).mockRejectedValueOnce(new Error('Provider timeout'));
  const response=await handle(book());
  expect(response.status).toBe(400);
  expect(updates).toContainEqual(expect.objectContaining({ review_required: true,operation: null }));
  expect(api.mock.calls.filter(([path]) => path === '/orders/create/adhoc')).toHaveLength(1);
  expect((await response.json()).error).toContain('reconciles');
});
it('retains known provider identifiers if AWB assignment fails',async () => {
  api.mockImplementation(async (path: string) => path.startsWith('/courier/serviceability')
    ? { data: { available_courier_companies: [{ courier_company_id: 10,courier_name: 'Courier',rate: 85 }] } }
    : path === '/orders/create/adhoc' ? { order_id: 111,shipment_id: 222 } : { awb_assign_status: 0 });
  expect((await handle(book())).status).toBe(400);
  expect(shipping).toMatchObject({ provider_order_id: 111,shipment_id: 222,review_required: true });
});
it('does not assign an AWB if provider identifiers cannot be persisted',async () => {
  failSave=true;
  expect((await handle(book())).status).toBe(400);
  expect(api).not.toHaveBeenCalledWith('/courier/assign/awb',expect.anything());
});
it('requests pickup for a known shipment and persists success separately from fulfilment',async () => {
  shipping={ ...shipping,shipment_id: 222,awb: 'AWB123' };
  const response=await handle(request({ action: 'pickup',orderId: id }));
  expect(response.status).toBe(200);
  expect(api).toHaveBeenCalledWith('/courier/generate/pickup',{ shipment_id: [222] });
  expect(shipping?.pickup_requested).toBe(true);
  expect(rpc).not.toHaveBeenCalledWith('sync_order_shipping',expect.anything());
});
it('generates labels and syncs tracking through the authoritative database transition',async () => {
  shipping={ ...shipping,shipment_id: 222,awb: 'AWB123' };
  expect((await handle(request({ action: 'label',orderId: id }))).status).toBe(200);
  expect(shipping?.label_url).toBe('https://labels.example/label.pdf');
  expect((await handle(request({ action: 'sync',orderId: id }))).status).toBe(200);
  expect(rpc).toHaveBeenCalledWith('sync_order_shipping',{ p_order_id: id,p_status: 'IN TRANSIT' });
});
it('returns the booked courier transit estimate and updates its tracking ETA',async () => {
  shipping={ ...shipping,shipment_id: 222,awb: 'AWB123',updated_at: quotedAt };
  const response=await handle(request({ action: 'status',orderId: id }));
  expect(await response.json()).toMatchObject({ fulfilment: { deliveryEstimate: {
    courierName: 'Courier',transitDays: 3,expectedDate: null,updatedAt: quotedAt,
  } } });
  api.mockResolvedValueOnce({ tracking_data: { track_status: 1,etd: '2026-10-25 18:00:00',
    shipment_track: [{ current_status: 'IN TRANSIT' }] } });
  expect((await handle(request({ action: 'sync',orderId: id }))).status).toBe(200);
  expect(updates).toContainEqual({ estimated_delivery_date: '2026-10-25' });
});
it('polls due shipments with the private worker secret without granting booking access',async () => {
  jobs=[{ order_id: id,shipment_id: 222 }];
  const response=await handle(request({ action: 'sync-due' },'Bearer worker-fixture'));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ synced: 1,failed: 0 });
  expect(getUser).not.toHaveBeenCalled();
  expect(rpc).toHaveBeenCalledWith('sync_order_shipping',{ p_order_id: id,p_status: 'IN TRANSIT' });
  expect(api).not.toHaveBeenCalledWith('/orders/create/adhoc',expect.anything());
});
it('checks provider authentication and serviceability without creating a shipment',async () => {
  expect((await handle(request({ action: 'check-connection' }))).status).toBe(401);
  const response=await handle(request({ action: 'check-connection' },'Bearer worker-fixture'));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ connected: true,availableCouriers: 1,shipmentCreated: false });
  expect(api).toHaveBeenCalledTimes(1);
  expect(api.mock.calls[0][0]).toContain('/courier/serviceability/?');
  expect(rpc).not.toHaveBeenCalled();
  expect(from).not.toHaveBeenCalled();
});
it('uses the separate token only for the authenticated Shadowfax staging check',async () => {
  Object.assign(environment,{ SHADOWFAX_API_TOKEN: 'primary-fixture',SHADOWFAX_STAGING_API_TOKEN: 'staging-fixture',
    SHADOWFAX_ENVIRONMENT: 'production',SHADOWFAX_PICKUP_PINCODE: '110001',SHADOWFAX_SUPPLY_CHAIN: 'regular' });
  shadowfaxApi.mockResolvedValue([{ code: 110001,services: ['Marketplace'] }]);
  const check = { action: 'check-connection',provider: 'shadowfax',checkStaging: true };
  expect((await handle(request(check))).status).toBe(401);
  expect(shadowfaxClient).not.toHaveBeenCalled();
  const staging = await handle(request(check,'Bearer worker-fixture'));
  expect(staging.status).toBe(200);
  expect(await staging.json()).toEqual({ connected: true,serviceable: true,environment: 'staging',shipmentCreated: false });
  expect(shadowfaxClient).toHaveBeenNthCalledWith(1,'staging-fixture','staging');
  const production = await handle(request({ ...check,checkStaging: false },'Bearer worker-fixture'));
  expect(await production.json()).toMatchObject({ connected: true,environment: 'production',shipmentCreated: false });
  expect(shadowfaxClient).toHaveBeenNthCalledWith(2,'primary-fixture','production');
  expect(shadowfaxApi.mock.calls).toEqual(Array(2).fill(['/v1/clients/serviceability/?service=seller_pickup&pincodes=110001']));
  expect(from).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});
it('never falls back to the production token when the staging secret is missing',async () => {
  environment.SHADOWFAX_API_TOKEN = 'primary-fixture';
  const response = await handle(request({ action: 'check-connection',provider: 'shadowfax',checkStaging: true },'Bearer worker-fixture'));
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: expect.stringContaining('SHADOWFAX_STAGING_API_TOKEN') });
  expect(shadowfaxClient).not.toHaveBeenCalled();
});
it('allows a validated pickup pincode override only for a Shadowfax staging check',async () => {
  Object.assign(environment,{ SHADOWFAX_STAGING_API_TOKEN: 'staging-fixture',
    SHADOWFAX_PICKUP_PINCODE: '110001',SHADOWFAX_SUPPLY_CHAIN: 'regular' });
  const check = { action: 'check-connection',provider: 'shadowfax',checkStaging: true,stagingPickupPincode: '122001' };
  const authenticatedCheck = (body: unknown) => handle(request(body,'Bearer worker-fixture'));
  expect((await authenticatedCheck({ ...check,checkStaging: false })).status).toBe(400);
  expect((await authenticatedCheck({ ...check,stagingPickupPincode: '122001,110001' })).status).toBe(400);
  expect(shadowfaxClient).not.toHaveBeenCalled();
  shadowfaxApi.mockResolvedValue([{ code: 122001,services: ['Marketplace'] }]);
  const result = await authenticatedCheck(check);
  expect(result.status).toBe(200);
  expect(await result.json()).toMatchObject({ serviceable: true,environment: 'staging',pickupPincode: '122001' });
  expect(shadowfaxClient).toHaveBeenCalledWith('staging-fixture','staging');
  expect(shadowfaxApi).toHaveBeenCalledExactlyOnceWith('/v1/clients/serviceability/?service=seller_pickup&pincodes=122001');
});
it('records failed tracking checks for backoff and reports scheduled failures explicitly',async () => {
  jobs=[{ order_id: id,shipment_id: 222 }];
  api.mockRejectedValueOnce(new Error('Tracking unavailable.'));
  const response=await handle(request({ action: 'sync-due' },'Bearer worker-fixture'));
  expect(response.status).toBe(502);
  expect(await response.json()).toEqual({ synced: 0,failed: 1 });
  expect(updates).toContainEqual(expect.objectContaining({
    tracking_error: 'Tracking unavailable.',tracking_checked_at: expect.any(String),
  }));
});

it('quotes and books Delhivery only after approval, using the persisted provider',async () => {
  shipping = { ...shipping,provider: 'delhivery',courier_id: 1,approved_charge: 85,
    quotes: [{ id: 1,name: 'Delhivery Surface',charge: 85,days: null,recommended: false }] };
  delhiveryApi.mockImplementation(async (path: string) => {
    if (path.startsWith('/c/api/pin-codes')) return { delivery_codes: [{ postal_code: { pin: 110001,pre_paid: 'Y',remarks: '' } }] };
    if (path.startsWith('/api/kinko')) return [{ total_amount: 85 }];
    if (path.startsWith('/api/dc/expected_tat')) return { success: true,data: { tat: 4 } };
    if (path === '/api/cmu/create.json') return { success: true,packages: [
      { status: 'Success',serviceable: true,refnum: 'LUV-123',waybill: '1234567890' },
    ] };
    throw new Error('Unexpected Delhivery endpoint');
  });
  const quote = await handle(request({ action: 'quote',orderId: id,provider: 'delhivery',parcel }));
  expect(quote.status).toBe(200);
  expect(rpc).toHaveBeenCalledWith('save_delhivery_shipping_quote',expect.objectContaining({
    p_quotes: [{ id: 1,name: 'Delhivery Surface',charge: 85,days: 4,recommended: false }],
  }));
  expect(delhiveryApi.mock.calls.find(([path]) => path.startsWith('/api/kinko'))?.[0]).toContain('cgm=600');
  expect(delhiveryApi.mock.calls.find(([path]) => path.startsWith('/api/dc/expected_tat'))?.[0])
    .toContain('origin_pin=110001&destination_pin=110001&mot=S');
  expect(delhiveryApi).not.toHaveBeenCalledWith('/api/cmu/create.json',expect.anything());
  const response = await handle(request({ action: 'book',orderId: id,courierId: 1,quotedAt,readyToShip: true }));
  expect(response.status).toBe(200);
  expect(shipping).toMatchObject({ awb: '1234567890',operation: null });
  const body = delhiveryApi.mock.calls.find(([path]) => path === '/api/cmu/create.json')?.[1];
  expect(body).toMatch(/^format=json&data=/);
  expect(JSON.parse(body.slice('format=json&data='.length))).toMatchObject({
    pickup_location: { name: 'Warehouse' },shipments: [{ order: 'LUV-123',weight: 500 }],
  });
  expect(api).not.toHaveBeenCalled();
});

it('checks Delhivery connectivity without a warehouse or provider mutation',async () => {
  delete environment.DELHIVERY_PICKUP_LOCATION;
  delhiveryApi.mockResolvedValueOnce({ delivery_codes: [{ postal_code: { pin: 110001,pre_paid: 'Y' } }] });
  const response = await handle(request({ action: 'check-connection',provider: 'delhivery' },'Bearer worker-fixture'));
  expect(await response.json()).toEqual({ connected: true,serviceable: true,shipmentCreated: false });
  expect(delhiveryApi).toHaveBeenCalledTimes(1);
  expect(delhiveryApi.mock.calls[0][0]).toContain('/c/api/pin-codes/json/');
});

it('optionally verifies the configured Delhivery rate API without booking',async () => {
  delhiveryApi.mockResolvedValueOnce({ delivery_codes: [{ postal_code: { pin: 110001,pre_paid: 'Y' } }] })
    .mockResolvedValueOnce([{ total_amount: 85 }]);
  const response = await handle(request({ action: 'check-connection',provider: 'delhivery',checkRates: true },'Bearer worker-fixture'));
  expect(await response.json()).toEqual({ connected: true,serviceable: true,rateAvailable: true,shipmentCreated: false });
  expect(delhiveryApi.mock.calls[1][0]).toContain('/api/kinko/v1/invoice/charges/');
  expect(delhiveryApi).toHaveBeenCalledTimes(2);
});

it('blocks repeat booking on an ambiguous Delhivery response and never retries a mutation',async () => {
  shipping = { ...shipping,provider: 'delhivery',courier_id: 1,approved_charge: 85 };
  delhiveryApi.mockImplementation(async (path: string) => {
    if (path.startsWith('/c/api/pin-codes')) return { delivery_codes: [{ postal_code: { pin: 110001,pre_paid: 'Y' } }] };
    if (path.startsWith('/api/kinko')) return [{ total_amount: 85 }];
    throw new Error('Provider timeout');
  });
  const response = await handle(request({ action: 'book',orderId: id,courierId: 1,quotedAt,readyToShip: true }));
  expect(response.status).toBe(400);
  expect(updates).toContainEqual(expect.objectContaining({ review_required: true,operation: null }));
  expect(delhiveryApi.mock.calls.filter(([path]) => path === '/api/cmu/create.json')).toHaveLength(1);
});

it('does not manifest if Delhivery raises the price or rejects the destination',async () => {
  shipping = { ...shipping,provider: 'delhivery',courier_id: 1,approved_charge: 85 };
  delhiveryApi.mockImplementation(async (path: string) => path.startsWith('/c/api/pin-codes')
    ? { delivery_codes: [{ postal_code: { pin: 110001,pre_paid: 'Y' } }] } : [{ total_amount: 90 }]);
  expect((await handle(request({ action: 'book',orderId: id,courierId: 1,quotedAt,readyToShip: true }))).status).toBe(400);
  expect(updates).toContainEqual(expect.objectContaining({ review_required: false,operation: null }));
  expect(delhiveryApi).not.toHaveBeenCalledWith('/api/cmu/create.json',expect.anything());
  delhiveryApi.mockResolvedValueOnce({ delivery_codes: [] });
  expect((await handle(request({ action: 'book',orderId: id,courierId: 1,quotedAt,readyToShip: true }))).status).toBe(400);
  expect(delhiveryApi).not.toHaveBeenCalledWith('/api/cmu/create.json',expect.anything());
});

it('reports missing pickup configuration while preserving return tracking',async () => {
  shipping = { ...shipping,provider: 'delhivery',shipment_id: null,awb: '1234567890' };
  delete environment.DELHIVERY_PICKUP_LOCATION;
  expect((await handle(request({ action: 'pickup',orderId: id }))).status).toBe(503);
  expect(delhiveryApi).not.toHaveBeenCalled();
  delhiveryApi.mockResolvedValueOnce({ ShipmentData: [{ Shipment: { Waybill: '1234567890',
    Status: { StatusType: 'RT',Status: 'Delivered' } } }] });
  expect((await handle(request({ action: 'sync',orderId: id }))).status).toBe(200);
  expect(rpc).toHaveBeenCalledWith('sync_order_shipping',{ p_order_id: id,p_status: 'RTO DELIVERED' });
});

it('compares sample prepaid rates without reading or creating an order',async () => {
  delhiveryApi.mockImplementation(async (path: string) => path.startsWith('/c/api/pin-codes')
    ? { delivery_codes: [{ postal_code: { pin: 110001,pre_paid: 'Y' } }] }
    : path.startsWith('/api/dc/expected_tat') ? { success: true,data: { tat: 3 } } : [{ total_amount: 90 }]);
  const response = await handle(request({ action: 'sample-rates',pincode: '110001',parcel,invoiceValue: 500,dtdcMode: 'AIR',includeShadowfax: true }));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ providers: [
    { provider: 'shiprocket',quotes: [{ name: 'Courier',charge: 85 }],error: null },
    { provider: 'delhivery',quotes: [{ name: 'Delhivery Surface',charge: 90,days: 3 }],error: null },
    { provider: 'shadowfax',quotes: [],error: expect.stringContaining('not configured') },
    { provider: 'dtdc',quotes: [],error: expect.stringContaining('not configured') },
  ] });
  expect(from).not.toHaveBeenCalled(); expect(rpc).not.toHaveBeenCalled();
  expect(delhiveryApi.mock.calls.every(([path]) => path.startsWith('/c/api/pin-codes')
    || path.startsWith('/api/kinko') || path.startsWith('/api/dc/expected_tat'))).toBe(true);
});

it('keeps Delhivery rates when its transit estimate fails',async () => {
  delhiveryApi.mockImplementation(async (path: string) => {
    if (path.startsWith('/c/api/pin-codes')) return { delivery_codes: [{ postal_code: { pin: 110001,pre_paid: 'Y' } }] };
    if (path.startsWith('/api/kinko')) return [{ total_amount: 90 }];
    throw new Error('TAT unavailable');
  });
  const log = vi.spyOn(console,'error').mockImplementation(() => {});
  const response = await handle(request({ action: 'sample-rates',pincode: '110001',parcel,invoiceValue: 500,dtdcMode: 'AIR',includeShadowfax: true }));
  expect(await response.json()).toMatchObject({ providers: [
    { provider: 'shiprocket',error: null },
    { provider: 'delhivery',quotes: [{ charge: 90,days: null }],error: null },
    { provider: 'shadowfax',quotes: [],error: expect.stringContaining('not configured') },
    { provider: 'dtdc',quotes: [],error: expect.stringContaining('not configured') },
  ] });
  expect(log).toHaveBeenCalledWith('Delhivery transit estimate unavailable:','TAT unavailable');
  log.mockRestore();
});

it('reports one provider failure without hiding the other sample rate',async () => {
  delhiveryApi.mockRejectedValue(new Error('Rate API unavailable'));
  const response = await handle(request({ action: 'sample-rates',pincode: '110001',parcel,invoiceValue: 500,dtdcMode: 'AIR',includeShadowfax: true }));
  expect(await response.json()).toMatchObject({ providers: [
    { provider: 'shiprocket',quotes: [{ charge: 85 }],error: null },
    { provider: 'delhivery',quotes: [],error: 'Rate API unavailable' },
    { provider: 'shadowfax',quotes: [],error: expect.stringContaining('not configured') },
    { provider: 'dtdc',quotes: [],error: expect.stringContaining('not configured') },
  ] });
  expect((await handle(request({ action: 'sample-rates',pincode: 'bad',parcel,invoiceValue: 500,dtdcMode: 'AIR' }))).status).toBe(400);
});

it('returns a result slot for every provider in sample comparisons',async () => {
  delhiveryApi.mockRejectedValue(new Error('Unavailable'));
  const response = await handle(request({ action: 'sample-rates',pincode: '110001',parcel,invoiceValue: 500,dtdcMode: 'AIR' }));
  const result = await response.json();
  expect(result.providers.map((provider: { provider: string }) => provider.provider)).toEqual(['shiprocket','delhivery','shadowfax','dtdc']);
  expect(shadowfaxApi).not.toHaveBeenCalled();
});

it('blocks Shadowfax booking before activation and prevents staging live-order quotes',async () => {
  Object.assign(environment,{ SHADOWFAX_API_TOKEN: 'fixture',SHADOWFAX_PICKUP_PINCODE: '110001',
    SHADOWFAX_SUPPLY_CHAIN: 'regular',SHADOWFAX_ENVIRONMENT: 'staging' });
  shipping = { ...shipping,provider: 'shadowfax',courier_id: 1,approved_charge: 90 };
  expect((await handle(request({ action: 'book',orderId: id,courierId: 1,quotedAt,readyToShip: true }))).status).toBe(400);
  expect(rpc).not.toHaveBeenCalled();
  expect((await handle(request({ action: 'quote',orderId: id,provider: 'shadowfax',parcel }))).status).toBe(400);
  expect(shadowfaxApi).not.toHaveBeenCalled();
});

it('does not use staging for labels or tracking on live shipments',async () => {
  Object.assign(environment,{ SHADOWFAX_API_TOKEN: 'fixture',SHADOWFAX_PICKUP_PINCODE: '110001',
    SHADOWFAX_SUPPLY_CHAIN: 'regular',SHADOWFAX_ENVIRONMENT: 'staging' });
  shipping = { ...shipping,provider: 'shadowfax',awb: 'SF123' };
  expect((await handle(request({ action: 'label',orderId: id }))).status).toBe(400);
  expect((await handle(request({ action: 'sync',orderId: id }))).status).toBe(400);
  expect(shadowfaxApi).not.toHaveBeenCalled();
});

it('rejects a higher Shadowfax rate without creating a shipment',async () => {
  Object.assign(environment,{ SHADOWFAX_API_TOKEN: 'fixture',SHADOWFAX_PICKUP_PINCODE: '110001',
    SHADOWFAX_SUPPLY_CHAIN: 'regular',SHADOWFAX_ENVIRONMENT: 'production',SHADOWFAX_BOOKING_ENABLED: 'true' });
  shipping = { ...shipping,provider: 'shadowfax',courier_id: 1,approved_charge: 80 };
  shadowfaxApi.mockImplementation(async (path: string) => {
    if (path.includes('service=seller_pickup')) return [{ code: 110001,services: ['Marketplace'] }];
    if (path.includes('service=seller_delivery')) return [{ code: 110001,services: ['RTS'] }];
    if (path.includes('service=customer_delivery')) return [{ code: 110001,services: ['Regular'] }];
    if (path.includes('rate_calculator')) return { message: 'Success',zone: 'A',shipping_rate: '70.00',gst: '12.60' };
    throw new Error('Unexpected Shadowfax endpoint');
  });
  const response = await handle(request({ action: 'book',orderId: id,courierId: 1,quotedAt,readyToShip: true }));
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: expect.stringContaining('price changed') });
  expect(shadowfaxApi.mock.calls.some(([path]) => path === '/v3/clients/orders/')).toBe(false);
});

it('quotes and books Shadowfax only after all route legs and the approved price are checked',async () => {
  Object.assign(environment,{ SHADOWFAX_API_TOKEN: 'fixture',SHADOWFAX_PICKUP_PINCODE: '110001',
    SHADOWFAX_SUPPLY_CHAIN: 'regular',SHADOWFAX_ENVIRONMENT: 'production',SHADOWFAX_PICKUP_NAME: 'Shop',SHADOWFAX_PICKUP_PHONE: '9876543210',
    SHADOWFAX_PICKUP_ADDRESS: 'Test Road',SHADOWFAX_PICKUP_CITY: 'Delhi',SHADOWFAX_BOOKING_ENABLED: 'true' });
  shadowfaxApi.mockImplementation(async (path: string) => {
    if (path.includes('service=seller_pickup')) return [{ code: 110001,services: ['Marketplace'] }];
    if (path.includes('service=seller_delivery')) return [{ code: 110001,services: ['RTS'] }];
    if (path.includes('service=customer_delivery')) return [{ code: 110001,services: ['Regular'] }];
    if (path.includes('rate_calculator')) return { message: 'Success',zone: 'A',shipping_rate: '70.00',gst: '12.60' };
    if (path.includes('/v3/clients/orders/')) return { message: 'Success',data: { client_order_id: 'LUV-123',awb_number: 'SF123' } };
    throw new Error('Unexpected Shadowfax endpoint');
  });
  expect((await handle(request({ action: 'quote',orderId: id,provider: 'shadowfax',parcel }))).status).toBe(200);
  expect(rpc).toHaveBeenCalledWith('save_shadowfax_shipping_quote',expect.objectContaining({
    p_quotes: [{ id: 1,name: 'Shadowfax',charge: 82.6,days: null,recommended: false }],
  }));
  shipping = { ...shipping,provider: 'shadowfax',courier_id: 1,approved_charge: 82.6 };
  expect((await handle(request({ action: 'book',orderId: id,courierId: 1,quotedAt,readyToShip: true }))).status).toBe(200);
  expect(shadowfaxApi).toHaveBeenCalledWith('/v3/clients/orders/',expect.objectContaining({
    order_details: expect.objectContaining({ client_order_id: 'LUV-123',payment_mode: 'prepaid' }),
  }));
  expect(updates).toContainEqual(expect.objectContaining({ awb: 'SF123',operation: null }));
});

it('blocks repeat Shadowfax booking after an ambiguous provider response',async () => {
  Object.assign(environment,{ SHADOWFAX_API_TOKEN: 'fixture',SHADOWFAX_PICKUP_PINCODE: '110001',
    SHADOWFAX_SUPPLY_CHAIN: 'regular',SHADOWFAX_ENVIRONMENT: 'production',SHADOWFAX_PICKUP_NAME: 'Shop',SHADOWFAX_PICKUP_PHONE: '9876543210',
    SHADOWFAX_PICKUP_ADDRESS: 'Test Road',SHADOWFAX_PICKUP_CITY: 'Delhi',SHADOWFAX_BOOKING_ENABLED: 'true' });
  shipping = { ...shipping,provider: 'shadowfax',courier_id: 1,approved_charge: 90 };
  shadowfaxApi.mockImplementation(async (path: string) => {
    if (path.includes('service=seller_pickup')) return [{ code: 110001,services: ['Marketplace'] }];
    if (path.includes('service=seller_delivery')) return [{ code: 110001,services: ['RTS'] }];
    if (path.includes('service=customer_delivery')) return [{ code: 110001,services: ['Regular'] }];
    if (path.includes('rate_calculator')) return { message: 'Success',zone: 'A',shipping_rate: '70',gst: '12.60' };
    throw new Error('Provider timeout');
  });
  expect((await handle(request({ action: 'book',orderId: id,courierId: 1,quotedAt,readyToShip: true }))).status).toBe(400);
  expect(updates).toContainEqual(expect.objectContaining({ review_required: true,operation: null }));
  expect(shadowfaxApi.mock.calls.filter(([path]) => path === '/v3/clients/orders/')).toHaveLength(1);
});

it('claims one warehouse pickup before requesting it and blocks a second request',async () => {
  shipping = { ...shipping,provider: 'delhivery',awb: '1234567890' };
  delhiveryApi.mockResolvedValue({ pickup_id: 'PICKUP-123' });
  const input = { action: 'pickup',orderId: id,pickupDate: '2099-12-01',pickupTime: '12:30',packageCount: 3,confirmed: true };
  const response = await handle(request(input));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ warehousePickup: { state: 'confirmed',pickupId: 'PICKUP-123',count: 3 } });
  expect(delhiveryApi).toHaveBeenCalledWith('/fm/request/new/',JSON.stringify({ pickup_date: '2099-12-01',
    pickup_time: '12:30:00',expected_package_count: 3,pickup_location: 'Warehouse' }));
  expect((await handle(request(input))).status).toBe(400);
  expect(delhiveryApi).toHaveBeenCalledTimes(1);
});

it('blocks uncertain pickups and requires explicit reconciliation',async () => {
  shipping = { ...shipping,provider: 'delhivery',awb: '1234567890' };
  delhiveryApi.mockRejectedValue(new Error('Timeout'));
  const input = { action: 'pickup',orderId: id,pickupDate: '2099-12-01',pickupTime: '12:30',packageCount: 2,confirmed: true };
  const response = await handle(request(input));
  expect(response.status).toBe(400);
  expect(warehousePickup).toMatchObject({ state: 'review',last_error: 'Timeout' });
  expect((await handle(request(input))).status).toBe(400);
  expect(delhiveryApi).toHaveBeenCalledTimes(1);
  const pickupId = warehousePickup?.id;
  expect((await handle(request({ action: 'pickup-resolve',orderId: id,pickupId }))).status).toBe(400);
  expect((await handle(request({ action: 'pickup-resolve',orderId: id,pickupId,confirmed: true }))).status).toBe(200);
});
