import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { orderMarginBasis } from './margin.ts';
import { createOrderPayload, createShiprocketClient, identifier, parseCouriers, parsePackage,
  record, safeLabel, trackingStatus, trackingDeliveryDate, type CourierQuote } from './shiprocket.ts';
import { chargeableWeight, createDelhiveryClient, createdPickupId, createdWaybill, delhiveryPayload, labelUrl,
  pickupDetails, readDelhiveryConfig, serviceable, shippingCharge, tracking as delhiveryTracking, transitDays } from './delhivery.ts';
import { createShadowfaxClient, shadowfaxConfig, shadowfaxPickup, parseShadowfaxPickup, shadowfaxServiceable, shadowfaxRate,
  shadowfaxPayload, shadowfaxCreated, shadowfaxLabel, shadowfaxTracking } from './shadowfax.ts';
import { createDtdcClient, dtdcBookingPayload, dtdcBookingService, DtdcBookingRejectedError,
  dtdcRates, isDtdcCommodityId, requestDtdcRates, type DtdcMode } from './dtdc.ts';
import { standaloneDraft } from './standalone.ts';
import { parseCourierOrigin, pickupRegistration, shiprocketOrigins, type CourierOrigin } from './pickupOrigins.ts';

const cors = { 'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body),
  { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const message = (failure: unknown) => failure && typeof failure === 'object' && 'message' in failure
  ? String(failure.message) : 'Shipping request failed.';
function matchesSecret(value: string, secret: string | undefined) {
  if (!secret) return false;
  const expected = `Bearer ${secret}`;
  let difference = value.length ^ expected.length;
  for (let index=0; index<expected.length; index++) difference |= expected.charCodeAt(index) ^ (value.charCodeAt(index) || 0);
  return difference === 0;
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' },405);
  const authorization = request.headers.get('Authorization');
  if (!authorization) return json({ error: 'Admin authentication required.' },401);
  let body: Record<string, unknown>;
  try { body = record(await request.json()); } catch { return json({ error: 'Invalid shipping request.' },400); }
  const worker = body.action === 'sync-due' || body.action === 'check-connection';
  let actor = '';
  const url = Deno.env.get('SUPABASE_URL')!;
  if (worker) {
    if (!matchesSecret(authorization,Deno.env.get('CUSTOMER_WELCOME_WORKER_SECRET'))) {
      return json({ error: 'Worker authentication required.' },401);
    }
  } else {
    const client = createClient(url,Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authorization } }, auth: { persistSession: false },
    });
    const { data: identity, error: authError } = await client.auth.getUser();
    if (authError || !identity.user?.email_confirmed_at || identity.user.is_anonymous) {
      return json({ error: 'A verified admin session is required.' },401);
    }
    const { data: permitted, error } = await client.rpc('is_catalogue_admin');
    if (error || permitted !== true) return json({ error: 'Recent admin authenticator verification required.' },403);
    actor = identity.user.id;
    const standaloneActions = ['standalone-create','standalone-list','standalone-status','standalone-quote',
      'standalone-book','standalone-label','standalone-resolve','shadowfax-origins-list','shadowfax-origins-create',
      'courier-origins-list','courier-origins-create','courier-registrations-list','courier-register','courier-registration-resolve'];
    const standalone = standaloneActions.includes(String(body.action));
    const id = standalone ? body.shipmentId : body.orderId;
    if (!['status','quote','book','label','pickup','pickup-resolve','sync','sample-rates',...standaloneActions].includes(String(body.action))
      || (!['sample-rates','standalone-list','shadowfax-origins-list','shadowfax-origins-create','courier-origins-list',
        'courier-origins-create','courier-registrations-list','courier-register','courier-registration-resolve'].includes(String(body.action)) && (typeof id !== 'string'
        || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)))) {
      return json({ error: 'Invalid shipping action or order.' },400);
    }
  }
  const db = createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const rpc = async (name: string, args: Record<string, unknown>) => {
    const { data,error } = await db.rpc(name,args);
    if (error) throw error;
    return data;
  };
  const readOrder = async (id: string) => {
    const { data,error } = await db.from('payment_orders').select('*').eq('id',id).single();
    if (error) throw new Error('Unable to read shipping order.');
    if (!data.is_live_checkout || data.is_test_checkout || data.status !== 'paid') throw new Error('Only paid live orders can be shipped.');
    return data;
  };
  const readShipping = async (id: string) => {
    const { data,error } = await db.from('order_shipping').select('*').eq('order_id',id).maybeSingle();
    if (error) throw new Error('Unable to read shipping details.');
    return data;
  };
  const state = async (id: string) => {
    const order = await readOrder(id);
    const shipping = await readShipping(id);
    let warehousePickup = null;
    let warehousePickupError: string | null = null;
    if (shipping?.provider === 'delhivery' && shipping.awb) {
      const location = Deno.env.get('DELHIVERY_PICKUP_LOCATION')?.trim();
      if (!location) warehousePickupError = 'Delhivery pickup location is not configured; warehouse pickup status is unavailable.';
      else {
        const { data,error } = await db.from('delhivery_warehouse_pickups')
          .select('id,pickup_date,pickup_time,package_count,state,pickup_id,created_at,last_error')
          .eq('warehouse',location).is('resolved_at',null).maybeSingle();
        if (error) throw new Error('Unable to read warehouse pickup status.');
        if (data) warehousePickup = { id: data.id,date: data.pickup_date,time: data.pickup_time,
          count: data.package_count,state: data.state,pickupId: data.pickup_id,createdAt: data.created_at,lastError: data.last_error };
      }
    }
    const { data: marginItems,error: marginError } = await db.from('payment_order_items')
      .select('quantity,line_total_paise,seller_sales(quantity,gst_percent,material_cost,labour_cost,packaging_cost,gateway_fee_percent,gateway_fee_gst_percent)')
      .eq('order_id',id);
    if (marginError) throw new Error('Unable to read saved order costs for courier margin estimates.');
    const { data: ledgerOrder,error: ledgerError } = await db.from('seller_orders')
      .select('packaging_cost').eq('payment_order_id',id).maybeSingle();
    if (ledgerError) throw new Error('Unable to read whole-order packaging cost.');
    const marginBasis = ledgerOrder ? orderMarginBasis(Number(order.subtotal_paise),Number(order.discount_paise),
      Number(order.shipping_paise),marginItems ?? [],Number(ledgerOrder.packaging_cost)) : null;
    const quotes = Array.isArray(shipping?.quotes) ? shipping.quotes : [];
    const selected = quotes.find((q: { id: number }) => q.id === shipping?.courier_id);
    return { marginBasis, warehousePickup, warehousePickupError, provider: shipping?.provider ?? 'shiprocket', parcel: shipping?.package ?? null, quotes: shipping?.quotes ?? [], quotedAt: shipping?.quoted_at ?? null,
      shipmentId: shipping?.shipment_id ?? null, awb: shipping?.awb ?? null, courierName: shipping?.courier_name ?? null,
      labelUrl: shipping?.label_url ?? null, pickupRequested: shipping?.pickup_requested ?? false,
      reviewRequired: shipping?.review_required ?? false, busy: Boolean(shipping?.operation),
      lastError: shipping?.last_error ?? shipping?.tracking_error ?? null,
      trackingStatus: shipping?.tracking_status ?? null, syncedAt: shipping?.synced_at ?? null,
      fulfilment: { deliveryEstimate: shipping?.awb && (!order.tracking_number || order.tracking_number === shipping.awb) ? {
        courierName: shipping.courier_name,transitDays: selected?.days ?? null,
        expectedDate: shipping.estimated_delivery_date ?? null,updatedAt: shipping.synced_at ?? shipping.updated_at ?? null,
      } : null,status: order.fulfilment_status, courierName: order.courier_name,
        trackingNumber: order.tracking_number, trackingUrl: order.tracking_url, updatedAt: order.fulfilment_updated_at } };
  };
  let reconciliationRequired = false;
  try {
    if (body.action === 'status') return json(await state(String(body.orderId)));
    const pickupPin = (provider: string) => {
      const keys: Record<string,string> = { shiprocket: 'SHIPROCKET_PICKUP_PINCODE',delhivery: 'DELHIVERY_PICKUP_PINCODE',
        shadowfax: 'SHADOWFAX_PICKUP_PINCODE',dtdc: 'DTDC_PICKUP_PINCODE' };
      const key = keys[provider];
      const configured = key ? Deno.env.get(key)?.trim() : undefined;
      if (!configured || !/^[1-9]\d{5}$/.test(configured)) throw new Error('The courier pickup pincode is not configured.');
      return configured;
    };
    const checkOrigin = (provider: string, origin: string | null) => {
      const configured = pickupPin(provider);
      if (origin !== null && origin !== configured) {
        throw new Error("Origin pincode does not match this courier's registered pickup location.");
      }
      return configured;
    };
    const shiprocket = () => {
      const email = Deno.env.get('SHIPROCKET_EMAIL')?.trim();
      const password = Deno.env.get('SHIPROCKET_PASSWORD');
      const pickupPin = Deno.env.get('SHIPROCKET_PICKUP_PINCODE')?.trim();
      const pickupLocation = Deno.env.get('SHIPROCKET_PICKUP_LOCATION')?.trim();
      if (!email || !password || !pickupPin || !pickupLocation || !/^[1-9][0-9]{5}$/.test(pickupPin)) {
        throw new Error('Shipping is not configured. Set Shiprocket API credentials, pickup pincode and pickup location.');
      }
      const api = createShiprocketClient(email,password, {
        read: async () => {
          const { data,error } = await db.from('shiprocket_auth_tokens').select('token').eq('id',1)
            .gt('expires_at',new Date(Date.now()+3600000).toISOString()).maybeSingle();
          if (error) throw new Error('Unable to read Shiprocket authentication.');
          return data?.token ?? null;
        },
        write: async (token,expiresAt) => {
          const { error } = await db.from('shiprocket_auth_tokens').upsert({ id: 1,token,expires_at: expiresAt });
          if (error) throw new Error('Unable to save Shiprocket authentication.');
        },
      },15000);
      return { api,pickupPin,pickupLocation };
    };
    const delhiveryApi = () => {
      const token = Deno.env.get('DELHIVERY_LIVE_TOKEN')?.trim();
      if (!token) throw new Error('Delhivery API token is not configured.');
      return createDelhiveryClient(token);
    };
    const delhivery = () => {
      const config = readDelhiveryConfig(key => Deno.env.get(key));
      return { ...config,api: createDelhiveryClient(config.token) };
    };
    const shadowfax = (stagingCheck = false) => {
      const config = shadowfaxConfig(key => Deno.env.get(key),stagingCheck);
      return { ...config,api: createShadowfaxClient(config.token,config.environment) };
    };
    if (body.action === 'check-connection') {
      if (body.provider === 'shadowfax') {
        const stagingCheck = body.checkStaging === true;
        const override = body.stagingPickupPincode;
        if (override !== undefined && (!stagingCheck || typeof override !== 'string' || !/^[1-9]\d{5}$/.test(override))) {
          throw new Error('Provide a valid six-digit pickup pincode only for a Shadowfax staging check.');
        }
        const { api,pin: configuredPin,supply,environment } = shadowfax(stagingCheck);
        const pin = typeof override === 'string' ? override : configuredPin;
        const query = new URLSearchParams({ service: 'seller_pickup',pincodes: pin });
        const available = shadowfaxServiceable(await api(`/v1/clients/serviceability/?${query}`),pin,
          supply === 'regular' ? 'Marketplace' : 'Surface_Mkt');
        return json({ connected: true,serviceable: available,environment,shipmentCreated: false,
          ...(override !== undefined ? { pickupPincode: pin } : {}) });
      }
      if (body.provider === 'delhivery') {
        const result = await delhiveryApi()('/c/api/pin-codes/json/?filter_codes=110001');
        const available = serviceable(result,'110001');
        if (body.checkRates === true && available) {
          const { api,pickupPin } = delhivery();
          const query = new URLSearchParams({ md: 'S',ss: 'Delivered',pt: 'Pre-paid',o_pin: pickupPin,
            d_pin: '110001',cgm: '500',l: '10',b: '10',h: '10' });
          shippingCharge(await api(`/api/kinko/v1/invoice/charges/.json?${query}`));
          return json({ connected: true,serviceable: true,rateAvailable: true,shipmentCreated: false });
        }
        return json({ connected: true,serviceable: available,shipmentCreated: false });
      }
      const { api,pickupPin } = shiprocket();
      const query = new URLSearchParams({ pickup_postcode: pickupPin,delivery_postcode: '110001',weight: '0.5',cod: '0' });
      const couriers = parseCouriers(await api(`/courier/serviceability/?${query}`));
      return json({ connected: true,availableCouriers: couriers.length,shipmentCreated: false });
    }
    const sync = async (id: string, shipping: { provider?: string; shipment_id: number | null; awb?: string }) => {
      try {
        let status: string;
        let expectedDate: string | null;
        if (shipping.provider === 'delhivery') {
          if (!shipping.awb) throw new Error('Delhivery waybill missing.');
          const result = delhiveryTracking(await delhiveryApi()(`/api/v1/packages/json/?${new URLSearchParams({ waybill: shipping.awb })}`),shipping.awb);
          status = result.status; expectedDate = result.expectedDate;
        } else if (shipping.provider === 'shadowfax') {
          if (!shipping.awb) throw new Error('Shadowfax AWB missing.');
          const config = shadowfax();
          if (config.environment !== 'production') throw new Error('Shadowfax staging cannot track live orders.');
          const result = shadowfaxTracking(await config.api(`/v4/clients/orders/${encodeURIComponent(shipping.awb)}/track/`),shipping.awb);
          status = result.status; expectedDate = result.expectedDate;
        } else if (shipping.provider === 'dtdc') {
          if (!shipping.awb) throw new Error('DTDC consignment reference missing.');
          status = await dtdc().api.track(shipping.awb);
          expectedDate = null;
        } else {
          const { api } = shiprocket();
          const result = await api(`/courier/track/shipment/${identifier(shipping.shipment_id)}`);
          status = trackingStatus(result); expectedDate = trackingDeliveryDate(result);
        }
        const { error: estimateError } = await db.from('order_shipping').update({
          estimated_delivery_date: expectedDate,
        }).eq('order_id',id);
        if (estimateError) throw new Error('Unable to save courier delivery estimate.');
        await rpc('sync_order_shipping',{ p_order_id: id,p_status: status });
      } catch (failure) {
        const { error } = await db.from('order_shipping').update({
          tracking_error: message(failure).slice(0,500),tracking_checked_at: new Date().toISOString(),
        }).eq('order_id',id);
        if (error) console.error('Unable to record tracking failure:',id,error.message);
        throw failure;
      }
    };
    if (worker) {
      const { data: jobs,error } = await db.from('order_shipping')
        .select('order_id,provider,shipment_id,awb,payment_orders!inner(status,fulfilment_status)')
        .not('awb','is',null).eq('payment_orders.status','paid').neq('payment_orders.fulfilment_status','delivered')
        .or(`tracking_checked_at.is.null,tracking_checked_at.lt.${new Date(Date.now()-1800000).toISOString()}`)
        .order('tracking_checked_at',{ ascending: true,nullsFirst: true }).limit(3);
      if (error) throw new Error('Unable to load shipments due for tracking.');
      let failed=0;
      for (const job of jobs ?? []) {
        try { await sync(job.order_id,job); }
        catch (failure) { failed++; console.error('Shipment tracking failed:',job.order_id,message(failure)); }
      }
      return json({ synced: (jobs?.length ?? 0)-failed,failed },failed ? 502 : 200);
    }
    const couriers = async (parcel: ReturnType<typeof parsePackage>, pin: string, origin?: string) => {
      const { api,pickupPin: configuredPin } = shiprocket();
      const pickupPin = origin ?? configuredPin;
      const query = new URLSearchParams({ pickup_postcode: pickupPin,delivery_postcode: pin,
        weight: String(parcel.weight),length: String(parcel.length),breadth: String(parcel.breadth),height: String(parcel.height),cod: '0' });
      return parseCouriers(await api(`/courier/serviceability/?${query}`));
    };
    const delhiveryCouriers = async (parcel: ReturnType<typeof parsePackage>, pin: string, includeTimeline = true, origin?: string) => {
      const { api,pickupPin: configuredPin,volumetricDivisor } = delhivery();
      const pickupPin = origin ?? configuredPin;
      if (!/^[1-9][0-9]{5}$/.test(pin)) throw new Error('Invalid delivery pincode.');
      if (!serviceable(await api(`/c/api/pin-codes/json/?${new URLSearchParams({ filter_codes: pin })}`),pin)) return [];
      const query = new URLSearchParams({ md: 'S',ss: 'Delivered',pt: 'Pre-paid',o_pin: pickupPin,d_pin: pin,
        cgm: String(chargeableWeight(parcel,volumetricDivisor)),l: String(Math.ceil(parcel.length)),
        b: String(Math.ceil(parcel.breadth)),h: String(Math.ceil(parcel.height)) });
      const timeline = async () => {
        if (!includeTimeline) return null;
        try {
          const tatQuery = new URLSearchParams({ origin_pin: pickupPin,destination_pin: pin,mot: 'S' });
          return transitDays(await api(`/api/dc/expected_tat?${tatQuery}`));
        } catch (failure) {
          console.error('Delhivery transit estimate unavailable:',message(failure));
          return null;
        }
      };
      const [rate,days] = await Promise.all([api(`/api/kinko/v1/invoice/charges/.json?${query}`),timeline()]);
      return [{ id: 1,name: 'Delhivery Surface',charge: shippingCharge(rate),days,recommended: false }];
    };
    const shadowfaxCouriers = async (parcel: ReturnType<typeof parsePackage>, destination: string, origin?: string) => {
      const { api,pin: configuredPin,supply,environment } = shadowfax();
      const pin = origin ?? configuredPin;
      if (!/^[1-9][0-9]{5}$/.test(destination)) throw new Error('Invalid delivery pincode.');
      const tiers = supply === 'regular' ? ['Marketplace','RTS','Regular'] : ['Surface_Mkt','Surface_RTS','Surface'];
      const legs = [['seller_pickup',pin],['seller_delivery',pin],['customer_delivery',destination]];
      const availability = await Promise.all(legs.map(([service,pincode]) => api(
        `/v1/clients/serviceability/?${new URLSearchParams({ service,pincodes: pincode })}`)));
      if (!availability.every((value,index) => shadowfaxServiceable(value,legs[index][1],tiers[index]))) return [];
      const charge = shadowfaxRate(await api('/v1/clients/rate_calculator/',{
        origin_pincode: Number(pin),destination_pincode: Number(destination),service: 'forward',weight: parcel.weight,
      }));
      return charge === null ? [] : [{ id: 1,name: environment === 'staging' ? 'Shadowfax (staging)' : 'Shadowfax',charge,days: null,recommended: false }];
    };
    const dtdcRateConfig = () => {
      if (Deno.env.get('DTDC_RATE_API_ENABLED') !== 'true') {
        throw new Error('DTDC rate requests are disabled until DTDC production rate access is confirmed.');
      }
      const token = Deno.env.get('DTDC_RATE_API_TOKEN')?.trim();
      const customerCode = Deno.env.get('DTDC_RATE_CUSTOMER_CODE')?.trim();
      const pickupPin = Deno.env.get('DTDC_PICKUP_PINCODE')?.trim();
      if (!token || !customerCode || !pickupPin || !/^[1-9]\d{5}$/.test(pickupPin)) {
        throw new Error('DTDC is not configured. Set its rate API key, customer code and pickup pincode.');
      }
      return { token,customerCode,pickupPin };
    };
    const dtdc = () => {
      const apiKey = Deno.env.get('DTDC_BOOKING_API_KEY')?.trim();
      const trackingToken = Deno.env.get('DTDC_TRACKING_TOKEN')?.trim();
      if (!apiKey) throw new Error('DTDC is not configured. Set its production booking API key.');
      return { api: createDtdcClient(apiKey,trackingToken ?? '') };
    };
    const dtdcBookingConfig = (origin?: CourierOrigin) => {
      if (Deno.env.get('DTDC_BOOKING_ENABLED') !== 'true') {
        throw new Error('DTDC production booking is disabled. Confirm account readiness and explicitly enable it.');
      }
      const { customerCode,pickupPin } = dtdcRateConfig();
      const pickup = origin ? { ...origin.details,pincode: origin.pincode } : {
        name: Deno.env.get('DTDC_PICKUP_NAME')?.trim(),
        phone: Deno.env.get('DTDC_PICKUP_PHONE')?.trim(),
        address_line_1: Deno.env.get('DTDC_PICKUP_ADDRESS_LINE_1')?.trim(),
        address_line_2: Deno.env.get('DTDC_PICKUP_ADDRESS_LINE_2')?.trim() ?? '',
        pincode: pickupPin,
        city: Deno.env.get('DTDC_PICKUP_CITY')?.trim(),
        state: Deno.env.get('DTDC_PICKUP_STATE')?.trim(),
      };
      if ([pickup.name,pickup.phone,pickup.address_line_1,pickup.pincode,pickup.city,pickup.state].some(value => !value)) {
        throw new Error('DTDC is not configured. Complete its registered pickup address.');
      }
      dtdc();
      return { customerCode,pickup };
    };
    const dtdcCouriers = async (parcel: ReturnType<typeof parsePackage>, destination: string,
      invoiceValue: number, mode: DtdcMode, commodityId?: string, origin?: string) => {
      const { token,customerCode,pickupPin: configuredPin } = dtdcRateConfig();
      const pickupPin = origin ?? configuredPin;
      if (!/^[1-9]\d{5}$/.test(destination) || !Number.isFinite(invoiceValue) || invoiceValue <= 0) {
        throw new Error('DTDC requires valid destination pincode and declared invoice value.');
      }
      const parts = new Intl.DateTimeFormat('en-GB',{ timeZone: 'Asia/Kolkata',
        year: 'numeric',month: '2-digit',day: 'numeric' }).formatToParts(new Date());
      const part = (type: string) => parts.find(value => value.type === type)?.value ?? '';
      const payload = {
        originPincode: pickupPin,destPincode: destination,weight: parcel.weight,
        expectedBookingDate: `${part('year')}-${part('month')}-${part('day')}`,
        invoiceValue,mode,pieces: '1',documentType: 'N',insured: 'N',codAmount: '0',customerCode,
      };
      const quotes = dtdcRates(await requestDtdcRates(token,payload),mode);
      return commodityId ? quotes.map(quote => ({ ...quote,commodityId })) : quotes;
    };
    const generateLabel = async (shipping: Record<string, unknown>) => {
      if (typeof shipping.awb !== 'string' || !shipping.awb) throw new Error('Book a shipment before generating a label.');
      if (shipping.provider === 'delhivery') {
        const query = new URLSearchParams({ wbns: shipping.awb,pdf: 'true',pdf_size: '4R' });
        return { url: labelUrl(await delhiveryApi()(`/api/p/packing_slip?${query}`),shipping.awb) };
      }
      if (shipping.provider === 'shadowfax') {
        const config = shadowfax();
        if (config.environment !== 'production') throw new Error('Shadowfax staging cannot generate labels for live orders.');
        return { url: shadowfaxLabel(await config.api('/client/generate_label/',{ awb_number: shipping.awb,file_type: 'pdf' })) };
      }
      if (shipping.provider === 'dtdc') {
        const bytes = await dtdc().api.label(shipping.awb);
        let binary = '';
        for (let offset=0; offset<bytes.length; offset+=8192) binary += String.fromCharCode(...bytes.subarray(offset,offset+8192));
        return { pdf: btoa(binary) };
      }
      const { api } = shiprocket();
      const label = await api('/courier/generate/label',{ shipment_id: [identifier(shipping.shipment_id)] });
      if (Number(label.label_created) !== 1) throw new Error('Shiprocket has not generated the label. Retry label generation later.');
      return { url: safeLabel(label.label_url) };
    };
    const bookWithProvider = async (provider: string,order: Record<string, unknown>,items: Record<string, unknown>[],
      parcel: ReturnType<typeof parsePackage>,claimed: Record<string, unknown>,
      savedQuote: { id: number; serviceCode?: string; mode?: DtdcMode; commodityId?: string } | undefined,
      save: (values: Record<string, unknown>) => Promise<void>,startMutation: () => void) => {
      const savedOrigin = record(order.delivery_details).courierPickup;
      const origin = savedOrigin === undefined ? undefined : parseCourierOrigin(savedOrigin);
      if (origin && origin.provider !== provider) throw new Error('Saved pickup address does not match the shipping partner.');
      if (provider === 'delhivery') {
        const { api,pickupLocation } = delhivery();
        const payload = delhiveryPayload(order,items,parcel,origin?.details.warehouse ?? pickupLocation);
        startMutation();
        const created = await api('/api/cmu/create.json',`format=json&data=${JSON.stringify(payload)}`);
        const awb = createdWaybill(created,String(order.reference));
        await save({ awb,operation: null,last_error: null });
      } else if (provider === 'shadowfax') {
        const config = shadowfax();
        if (config.supply !== 'regular') throw new Error('Shadowfax Surface booking is not supported. Use the Shadowfax portal.');
        const savedPickup = record(order.delivery_details).shadowfaxPickup;
        const payload = shadowfaxPayload(order,items,parcel,savedPickup === undefined
          ? shadowfaxPickup(key => Deno.env.get(key),config.pin) : parseShadowfaxPickup(savedPickup));
        startMutation();
        const created = await config.api('/v3/clients/orders/',payload);
        const awb = shadowfaxCreated(created,String(order.reference));
        await save({ awb,operation: null,last_error: null });
      } else if (provider === 'dtdc') {
        const config = dtdcBookingConfig(origin);
        if (!isDtdcCommodityId(savedQuote?.commodityId)) throw new Error('The saved DTDC commodity selection is invalid. Request rates again.');
        const service = dtdcBookingService(savedQuote);
        const payload = dtdcBookingPayload(order,items,parcel,config.customerCode,savedQuote.commodityId,service.name,config.pickup);
        startMutation();
        const awb = await dtdc().api.book(payload);
        await save({ awb,shipment_id: null,operation: null,last_error: null });
      } else {
        const { api,pickupLocation } = shiprocket();
        const payload = createOrderPayload(order,items,parcel,origin?.details.warehouse ?? pickupLocation);
        startMutation();
        const created = await api('/orders/create/adhoc',payload);
        const providerOrder = identifier(created.order_id);
        const shipment = identifier(created.shipment_id);
        await save({ provider_order_id: providerOrder,shipment_id: shipment });
        const assigned = await api('/courier/assign/awb',{ shipment_id: shipment,courier_id: claimed.courier_id });
        if (Number(assigned.awb_assign_status) !== 1) throw new Error('AWB assignment was not confirmed.');
        const details = record(record(assigned.response).data);
        const awb = details.awb_code;
        if (typeof awb !== 'string' || !/^[A-Za-z0-9-]{1,100}$/.test(awb)
          || identifier(details.shipment_id) !== shipment || identifier(details.courier_company_id) !== claimed.courier_id) {
          throw new Error('AWB response did not match the approved courier and shipment.');
        }
        await save({ awb,operation: null,last_error: null });
      }
    };
    if (body.action === 'sample-rates') {
      const parcel = parsePackage(body.parcel);
      if (typeof body.pincode !== 'string' || !/^[1-9][0-9]{5}$/.test(body.pincode)
        || typeof body.invoiceValue !== 'number' || !Number.isFinite(body.invoiceValue) || body.invoiceValue <= 0) {
        throw new Error('Enter a valid delivery pincode and declared invoice value.');
      }
      const dtdcMode: DtdcMode = body.dtdcMode === 'SURFACE' ? 'SURFACE' : 'AIR';
      const destination = body.pincode;
      const invoiceValue = body.invoiceValue;
      if (body.dtdcMode !== undefined && !['AIR','SURFACE'].includes(String(body.dtdcMode))) throw new Error('Invalid DTDC transport mode.');
      const origin = body.originPincode;
      if (origin !== undefined && (typeof origin !== 'string' || !/^[1-9]\d{5}$/.test(origin))) {
        throw new Error('Enter a valid origin pincode.');
      }
      const requestedOrigin = typeof origin === 'string' ? origin : undefined;
      const requests: Promise<unknown>[] = [couriers(parcel,destination,requestedOrigin),
        delhiveryCouriers(parcel,destination,true,requestedOrigin)];
      requests.push(body.includeShadowfax === true ? shadowfaxCouriers(parcel,destination,typeof origin === 'string' ? origin : undefined) : Promise.resolve([]));
      requests.push(dtdcCouriers(parcel,destination,invoiceValue,dtdcMode,undefined,requestedOrigin));
      const results = await Promise.allSettled(requests);
      const providers = ['shiprocket','delhivery','shadowfax','dtdc'];
      return json({ providers: results.map((result,index) => result.status === 'fulfilled'
        ? { provider: providers[index],quotes: result.value,error: null }
        : { provider: providers[index],quotes: [],error: message(result.reason) }) });
    }
    if (body.action === 'shadowfax-origins-list') {
      const { data,error } = await db.from('shadowfax_pickup_origins').select('id,nickname,name,contact,address_line_1,city,pincode')
        .order('created_at',{ ascending: false }).limit(201);
      if (error) throw new Error('Unable to load Shadowfax pickup addresses.');
      if ((data?.length ?? 0) > 200) throw new Error('Too many Shadowfax pickup addresses to display. Contact support.');
      return json({ origins: data ?? [] });
    }
    if (body.action === 'shadowfax-origins-create') {
      if (typeof body.originId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.originId)) {
        throw new Error('Invalid pickup address ID.');
      }
      const origin = parseShadowfaxPickup(body.origin);
      const nickname = record(body.origin).nickname;
      if (typeof nickname !== 'string' || !nickname.trim() || nickname.trim().length > 100) {
        throw new Error('Enter a pickup address nickname of at most 100 characters.');
      }
      const saved = { ...origin,nickname: nickname.trim(),pincode: String(origin.pincode) };
      const { error } = await db.from('shadowfax_pickup_origins').upsert({ id: body.originId,...saved,created_by: actor },
        { onConflict: 'id',ignoreDuplicates: true });
      if (error) throw new Error('Unable to save the Shadowfax pickup address.');
      const { data,error: readError } = await db.from('shadowfax_pickup_origins').select('*').eq('id',body.originId).single();
      if (readError || !data || data.created_by !== actor || Object.entries(saved).some(([key,value]) => data[key] !== value)) {
        throw new Error('Pickup address ID already belongs to different details.');
      }
      return json({ origin: { id: data.id,...saved } });
    }
    const readShiprocketOrigins = async () => shiprocketOrigins(await shiprocket().api('/settings/company/pickup'));
    if (body.action === 'courier-origins-list') {
      if (body.provider === 'shiprocket') return json({ origins: await readShiprocketOrigins() });
      if (body.provider !== 'delhivery' && body.provider !== 'dtdc') throw new Error('Select a valid shipping partner.');
      const { data,error } = await db.from('courier_pickup_origins').select('id,provider,nickname,pincode,details')
        .eq('provider',body.provider).order('created_at',{ ascending: false }).limit(201);
      if (error) throw new Error('Unable to load courier pickup addresses.');
      if ((data?.length ?? 0) > 200) throw new Error('Too many courier pickup addresses to display. Contact support.');
      return json({ origins: (data ?? []).map(parseCourierOrigin) });
    }
    if (body.action === 'courier-origins-create') {
      const origin = parseCourierOrigin(body.origin);
      if ((origin.provider !== 'delhivery' && origin.provider !== 'dtdc')
        || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(origin.id)) {
        throw new Error('Invalid courier pickup address.');
      }
      const { error } = await db.from('courier_pickup_origins').upsert({ ...origin,created_by: actor },
        { onConflict: 'id',ignoreDuplicates: true });
      if (error) throw new Error('Unable to save the courier pickup address.');
      const { data,error: readError } = await db.from('courier_pickup_origins').select('*').eq('id',origin.id).single();
      if (readError || !data || data.created_by !== actor || JSON.stringify(parseCourierOrigin(data)) !== JSON.stringify(origin)) {
        throw new Error('Pickup address ID already belongs to different details.');
      }
      return json({ origin });
    }
    if (body.action === 'courier-registrations-list') {
      if (body.provider !== 'shiprocket' && body.provider !== 'delhivery') throw new Error('Select a valid shipping partner.');
      const { data,error } = await db.from('courier_pickup_registrations').select('id,provider,origin,status,created_at')
        .eq('provider',body.provider).in('status',['pending','review']).order('created_at',{ ascending: false }).limit(201);
      if (error) throw new Error('Unable to load pickup registrations.');
      if ((data?.length ?? 0) > 200) throw new Error('Too many pickup registrations to display. Contact support.');
      return json({ registrations: data ?? [] });
    }
    if (body.action === 'courier-register') {
      const { origin,request: registrationRequest } = pickupRegistration(body.registration);
      const claimed = await rpc('claim_courier_pickup_registration',{ p_id: origin.id,p_provider: origin.provider,
        p_origin: origin,p_request: registrationRequest,p_actor: actor });
      if (claimed !== true) throw new Error('This pickup registration already exists or is in progress. Check the courier portal before retrying.');
      try {
        if (origin.provider === 'shiprocket') {
          const result = record(await shiprocket().api('/settings/company/addpickup',registrationRequest));
          if (result.success !== true || (typeof result.pickup_id !== 'string' && typeof result.pickup_id !== 'number')) {
            throw new Error('Shiprocket did not confirm the pickup registration.');
          }
          const registered = (await readShiprocketOrigins()).find(value => value.id === String(result.pickup_id));
          if (!registered || registered.nickname !== origin.nickname || registered.pincode !== origin.pincode) {
            throw new Error('Shiprocket pickup details could not be verified.');
          }
        } else {
          const result = record(await delhiveryApi()('/api/backend/clientwarehouse/create/',JSON.stringify(registrationRequest)));
          const saved = record(result.data);
          if (result.success !== true || saved.name !== origin.nickname || String(saved.pincode) !== origin.pincode) {
            throw new Error('Delhivery did not confirm the matching warehouse.');
          }
        }
        await rpc('finish_courier_pickup_registration',{ p_id: origin.id,p_actor: actor,p_status: 'confirmed',p_note: null,p_manual: false });
        return json({ registered: true });
      } catch (failure) {
        try {
          await rpc('finish_courier_pickup_registration',{ p_id: origin.id,p_actor: actor,p_status: 'review',p_note: null,p_manual: false });
        } catch (saveFailure) { console.error('Unable to mark pickup registration for review:',message(saveFailure)); }
        throw new Error(`${message(failure)} Check the courier portal before resolving this registration; do not retry blindly.`);
      }
    }
    if (body.action === 'courier-registration-resolve') {
      if (body.confirmed !== true || typeof body.registrationId !== 'string'
        || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.registrationId)
        || (body.outcome !== 'confirmed' && body.outcome !== 'not_created')
        || typeof body.note !== 'string' || body.note.trim().length < 10 || body.note.trim().length > 500) {
        throw new Error('Check the courier portal and enter a verified registration outcome and note.');
      }
      const { data,error } = await db.from('courier_pickup_registrations').select('provider,origin,status')
        .eq('id',body.registrationId).single();
      if (error || !data) throw new Error('Unable to find the pickup registration.');
      const origin = parseCourierOrigin(data.origin);
      if (data.provider === 'shiprocket') {
        const found = (await readShiprocketOrigins()).filter(value => value.nickname === origin.nickname && value.pincode === origin.pincode);
        if (body.outcome === 'confirmed' && found.length !== 1) throw new Error('Shiprocket did not confirm a matching pickup location.');
        if (body.outcome === 'not_created' && found.length) throw new Error('A matching Shiprocket pickup location exists; verify the registration outcome.');
      }
      await rpc('finish_courier_pickup_registration',{ p_id: body.registrationId,p_actor: actor,p_status: body.outcome,
        p_note: body.note.trim(),p_manual: true });
      return json({ resolved: true });
    }
    if (String(body.action).startsWith('standalone-')) {
      if (body.action === 'standalone-list') {
        const offset = body.offset ?? 0;
        if (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0 || offset > 100000) {
          throw new Error('Invalid shipment list offset.');
        }
        const { data,error } = await db.from('standalone_shipments')
          .select('id,reference,delivery_details,provider,awb,operation,review_required,created_at')
          .order('created_at',{ ascending: false }).order('id',{ ascending: false }).range(offset,offset+49);
        if (error) throw new Error('Unable to load standalone shipments.');
        return json({ shipments: data ?? [] });
      }
      const shipmentId = String(body.shipmentId);
      if (body.action === 'standalone-create') {
        const draft = standaloneDraft(body);
        let pickup: ReturnType<typeof parseShadowfaxPickup> | undefined;
        let courierPickup: CourierOrigin | undefined;
        if (body.shadowfaxOriginId !== undefined) {
          if (draft.provider !== 'shadowfax' || typeof body.shadowfaxOriginId !== 'string'
            || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.shadowfaxOriginId)) {
            throw new Error('Select a valid Shadowfax pickup address.');
          }
          const { data,error } = await db.from('shadowfax_pickup_origins').select('*').eq('id',body.shadowfaxOriginId).single();
          if (error || !data) throw new Error('Unable to find the Shadowfax pickup address.');
          pickup = parseShadowfaxPickup(data);
          if (draft.originPincode !== String(pickup.pincode)) throw new Error('Origin pincode does not match the selected pickup address.');
        }
        if (body.courierOriginId !== undefined) {
          if (draft.provider === 'shadowfax' || typeof body.courierOriginId !== 'string') {
            throw new Error('Select a valid courier pickup address.');
          }
          if (draft.provider === 'shiprocket') {
            courierPickup = (await readShiprocketOrigins()).find(value => value.id === body.courierOriginId);
          } else {
            if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.courierOriginId)) {
              throw new Error('Select a valid courier pickup address.');
            }
            const { data,error } = await db.from('courier_pickup_origins').select('*').eq('id',body.courierOriginId).single();
            if (error || !data) throw new Error('Unable to find the courier pickup address.');
            courierPickup = parseCourierOrigin(data);
          }
          if (!courierPickup || courierPickup.provider !== draft.provider || courierPickup.pincode !== draft.originPincode) {
            throw new Error('Pickup address does not match the selected courier and origin pincode.');
          }
        }
        const originPincode = pickup ? String(pickup.pincode) : courierPickup ? courierPickup.pincode : checkOrigin(draft.provider,draft.originPincode);
        await rpc('create_standalone_shipping',{ p_id: shipmentId,p_address: { ...draft.address,originPincode,
          ...(pickup ? { shadowfaxPickup: pickup } : {}),...(courierPickup ? { courierPickup } : {}) },p_items: draft.items,
          p_subtotal: draft.subtotal,p_package: draft.parcel,p_provider: draft.provider,p_mode: draft.mode,
          p_commodity: draft.commodity,p_actor: actor });
      }
      const readStandalone = async () => {
        const { data,error } = await db.from('standalone_shipments').select('*').eq('id',shipmentId).single();
        if (error || !data) throw new Error('Unable to read standalone shipment.');
        return data;
      };
      const standaloneState = async () => {
        const row = await readStandalone();
        return { id: row.id,reference: row.reference,address: row.delivery_details,
          originPincode: record(row.delivery_details).originPincode ?? null,
          shadowfaxPickup: record(row.delivery_details).shadowfaxPickup ?? null,items: row.items,
          courierPickup: record(row.delivery_details).courierPickup ?? null,
          subtotal: Number(row.subtotal_paise) / 100,parcel: row.package,provider: row.provider,
          dtdcMode: row.dtdc_mode,commodityId: row.commodity_id,quotes: row.quotes,quotedAt: row.quoted_at,
          courierName: row.courier_name,shipmentId: row.shipment_id,providerOrderId: row.provider_order_id,
          awb: row.awb,labelUrl: row.label_url,busy: Boolean(row.operation),reviewRequired: row.review_required,
          lastError: row.last_error,createdAt: row.created_at };
      };
      if (body.action === 'standalone-create' || body.action === 'standalone-status') return json(await standaloneState());
      if (body.action === 'standalone-resolve') {
        if (body.confirmed !== true || !['not_created','booked'].includes(String(body.outcome)) || typeof body.note !== 'string') {
          throw new Error('Confirm the provider was checked and enter the reconciliation outcome and note.');
        }
        await rpc('resolve_standalone_shipping',{ p_id: shipmentId,p_actor: actor,p_outcome: body.outcome,p_note: body.note,
          p_awb: body.outcome === 'booked' ? body.awb : null,
          p_shipment_id: body.outcome === 'booked' && body.providerShipmentId ? identifier(body.providerShipmentId) : null,
          p_provider_order_id: body.outcome === 'booked' && body.providerOrderId ? identifier(body.providerOrderId) : null });
        return json(await standaloneState());
      }
      const row = await readStandalone();
      if (body.action === 'standalone-label') {
        const label = await generateLabel(row);
        if (label.pdf) return json({ ...(await standaloneState()),labelPdf: label.pdf });
        const { error } = await db.from('standalone_shipments').update({ label_url: label.url }).eq('id',shipmentId);
        if (error) throw new Error('Unable to save the shipping label. Retry label generation.');
        return json(await standaloneState());
      }
      const parcel = parsePackage(row.package);
      const order = { ...row,subtotal_paise: Number(row.subtotal_paise),total_paise: Number(row.subtotal_paise),
        discount_paise: 0,shipping_paise: 0 };
      const items = Array.isArray(row.items) ? row.items.map(record) : [];
      const pin = String(record(row.delivery_details).pincode);
      const provider = String(row.provider);
      const origin = record(row.delivery_details).originPincode;
      if (origin !== undefined && (typeof origin !== 'string' || !/^[1-9]\d{5}$/.test(origin))) {
        throw new Error('Saved origin pincode is invalid. Review the shipment before booking.');
      }
      const savedPickup = record(row.delivery_details).shadowfaxPickup;
      const rawCourierPickup = record(row.delivery_details).courierPickup;
      const courierPickup = rawCourierPickup === undefined ? undefined : parseCourierOrigin(rawCourierPickup);
      if (savedPickup !== undefined) {
        if (courierPickup || provider !== 'shadowfax' || String(parseShadowfaxPickup(savedPickup).pincode) !== origin) {
          throw new Error('Saved pickup address does not match the shipment origin.');
        }
      } else if (courierPickup) {
        if (courierPickup.provider !== provider || courierPickup.pincode !== origin) {
          throw new Error('Saved pickup address does not match the shipment origin.');
        }
        if (provider === 'shiprocket') {
          const current = (await readShiprocketOrigins()).find(value => value.id === courierPickup.id);
          if (!current || JSON.stringify(current) !== JSON.stringify(courierPickup)) {
            throw new Error('Shiprocket pickup details changed. Create a new draft and approve a fresh quote.');
          }
        }
      } else checkOrigin(provider,typeof origin === 'string' ? origin : null);
      const mode: DtdcMode = row.dtdc_mode === 'SURFACE' ? 'SURFACE' : 'AIR';
      const commodity = typeof row.commodity_id === 'string' ? row.commodity_id : '';
      const getQuotes = (): Promise<CourierQuote[]> => provider === 'delhivery' ? delhiveryCouriers(parcel,pin,body.action === 'standalone-quote',courierPickup?.pincode)
        : provider === 'shadowfax' ? shadowfaxCouriers(parcel,pin,typeof origin === 'string' ? origin : undefined)
          : provider === 'dtdc' ? dtdcCouriers(parcel,pin,Number(row.subtotal_paise)/100,mode,commodity,courierPickup?.pincode)
            : couriers(parcel,pin,courierPickup?.pincode);
      if (body.action === 'standalone-quote') {
        if (provider === 'delhivery') delhiveryPayload(order,items,parcel,courierPickup?.details.warehouse ?? delhivery().pickupLocation);
        else if (provider === 'shadowfax') {
          const config = shadowfax();
          if (config.environment !== 'production' || config.supply !== 'regular') {
            throw new Error('Shadowfax production regular booking is not configured.');
          }
          shadowfaxPayload(order,items,parcel,savedPickup === undefined
            ? shadowfaxPickup(key => Deno.env.get(key),config.pin) : parseShadowfaxPickup(savedPickup));
        } else if (provider === 'dtdc') {
          if (!isDtdcCommodityId(commodity)) throw new Error('Select a valid DTDC commodity.');
          dtdcRateConfig();
        } else createOrderPayload(order,items,parcel,courierPickup?.details.warehouse ?? shiprocket().pickupLocation);
        const quotes = await getQuotes();
        await rpc('save_standalone_shipping_quote',{ p_id: shipmentId,p_quotes: quotes,p_actor: actor });
        return json(await standaloneState());
      }
      if (body.action !== 'standalone-book') throw new Error('Invalid standalone shipping action.');
      if (body.readyToShip !== true || typeof body.quotedAt !== 'string' || !Number.isFinite(Date.parse(body.quotedAt))) {
        throw new Error('Confirm ready to ship and approve current courier rates.');
      }
      if (provider === 'dtdc') dtdcBookingConfig(courierPickup);
      else if (provider === 'shadowfax') {
        if (Deno.env.get('SHADOWFAX_BOOKING_ENABLED') !== 'true' || shadowfax().environment !== 'production') {
          throw new Error('Shadowfax booking is disabled until staging and account setup are verified.');
        }
      } else if (provider === 'delhivery') delhivery();
      else shiprocket();
      const operation = crypto.randomUUID();
      const claimed = record(await rpc('claim_standalone_shipping',{ p_id: shipmentId,p_operation: operation,
        p_actor: actor,p_courier_id: identifier(body.courierId),p_quoted_at: body.quotedAt }));
      const save = async (values: Record<string, unknown>) => {
        const { data,error } = await db.from('standalone_shipments').update({ ...values,updated_at: new Date().toISOString() })
          .eq('id',shipmentId).eq('operation',operation).select('id').single();
        if (error || !data) throw new Error('Unable to persist shipment. Reconcile with the shipping provider before retrying.');
      };
      let providerMutationStarted = false;
      try {
        const savedQuote = (claimed.quotes as { id: number; serviceCode?: string; mode?: DtdcMode; commodityId?: string }[])
          .find(q => q.id === claimed.courier_id);
        const current = (await getQuotes()).find(q => q.id === claimed.courier_id);
        if (!current || current.charge > Number(claimed.approved_charge)) {
          throw new Error('Courier availability or price changed. Check rates and approve again.');
        }
        if (provider === 'dtdc' && (savedQuote?.serviceCode !== current.serviceCode || savedQuote?.mode !== current.mode
          || savedQuote?.commodityId !== commodity)) throw new Error('DTDC service selection changed. Request rates again.');
        await bookWithProvider(provider,order,items,parcel,claimed,savedQuote,save,() => { providerMutationStarted = true; });
      } catch (failure) {
        reconciliationRequired = providerMutationStarted && !(failure instanceof DtdcBookingRejectedError);
        try { await save({ review_required: reconciliationRequired,operation: null,last_error: message(failure).slice(0,500) }); }
        catch (saveFailure) { console.error('Unable to record standalone shipment reconciliation:',shipmentId,message(saveFailure)); }
        throw new Error(`${message(failure)}${reconciliationRequired
          ? ' Booking is blocked until an operator reconciles this shipment with the provider.' : ''}`);
      }
      return json(await standaloneState());
    }
    const id = String(body.orderId);
    const order = await readOrder(id);
    const pin = String(record(order.delivery_details).pincode);
    if (body.action === 'quote') {
      const parcel = parsePackage(body.parcel);
      const provider = body.provider ?? 'shiprocket';
      if (provider !== 'shiprocket' && provider !== 'delhivery' && provider !== 'shadowfax' && provider !== 'dtdc') {
        throw new Error('Invalid shipping provider.');
      }
      const dtdcMode: DtdcMode = body.dtdcMode === 'SURFACE' ? 'SURFACE' : 'AIR';
      if (provider === 'dtdc' && body.dtdcMode !== undefined && !['AIR','SURFACE'].includes(String(body.dtdcMode))) {
        throw new Error('Invalid DTDC transport mode.');
      }
      if (provider === 'dtdc' && !isDtdcCommodityId(body.commodityId)) {
        throw new Error('Select a valid DTDC commodity before requesting rates.');
      }
      const items = await (async () => {
        const { data,error } = await db.from('payment_order_items').select('*,seller_sales(quantity,gst_percent)').eq('order_id',id);
        if (error) throw new Error('Unable to read order items.');
        return data ?? [];
      })();
      if (provider === 'delhivery') delhiveryPayload(order,items,parcel,delhivery().pickupLocation);
      else if (provider === 'shadowfax') {
        const config = shadowfax();
        if (config.environment !== 'production') throw new Error('Shadowfax staging cannot be used with live orders.');
        if (config.supply !== 'regular') throw new Error('Shadowfax Surface booking is not supported. Use the Shadowfax portal.');
        shadowfaxPayload(order,items,parcel,shadowfaxPickup(key => Deno.env.get(key),config.pin));
      } else if (provider === 'dtdc') {
        dtdcRateConfig();
      } else createOrderPayload(order,items,parcel,shiprocket().pickupLocation);
      const quotes = provider === 'delhivery' ? await delhiveryCouriers(parcel,pin)
        : provider === 'shadowfax' ? await shadowfaxCouriers(parcel,pin)
          : provider === 'dtdc' ? await dtdcCouriers(parcel,pin,
            Math.max(0,(Number(order.subtotal_paise)-Number(order.discount_paise ?? 0))/100),dtdcMode,String(body.commodityId))
            : await couriers(parcel,pin);
      await rpc(provider === 'delhivery' ? 'save_delhivery_shipping_quote'
        : provider === 'shadowfax' ? 'save_shadowfax_shipping_quote'
          : provider === 'dtdc' ? 'save_dtdc_shipping_quote' : 'save_order_shipping_quote',
        { p_order_id: id,p_package: parcel,p_quotes: quotes,p_actor: actor });
      return json(await state(id));
    }
    const shipping = await readShipping(id);
    if (body.action === 'sync') {
      if (!shipping?.awb) throw new Error('Book a shipment before checking tracking.');
      await sync(id,shipping);
      return json(await state(id));
    }
    if (body.action === 'label') {
      const label = await generateLabel(shipping ?? {});
      if (label.pdf) return json({ ...(await state(id)),labelPdf: label.pdf });
      const { error } = await db.from('order_shipping').update({ label_url: label.url }).eq('order_id',id);
      if (error) throw new Error('Unable to save the shipping label. Retry label generation.');
      return json(await state(id));
    }
    if ((body.action === 'pickup' || body.action === 'pickup-resolve') && shipping?.provider === 'delhivery') {
      const { api,pickupLocation } = delhivery();
      if (body.action === 'pickup-resolve') {
        if (body.confirmed !== true || typeof body.pickupId !== 'string'
          || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.pickupId)) {
          throw new Error('Confirm the warehouse pickup was completed or does not exist before clearing it.');
        }
        await rpc('resolve_delhivery_pickup',{ p_id: body.pickupId,p_warehouse: pickupLocation,p_actor: actor });
        return json(await state(id));
      }
      if (body.confirmed !== true) throw new Error('Confirm the parcels are ready and no other warehouse pickup is open.');
      const details = pickupDetails(body.pickupDate,body.pickupTime,body.packageCount);
      const operation = crypto.randomUUID();
      await rpc('claim_delhivery_pickup',{ p_id: operation,p_order_id: id,p_warehouse: pickupLocation,
        p_date: details.pickup_date,p_time: details.pickup_time,p_count: details.expected_package_count,p_actor: actor });
      const savePickup = async (values: Record<string, unknown>) => {
        const { data,error } = await db.from('delhivery_warehouse_pickups').update(values)
          .eq('id',operation).eq('state','pending').is('resolved_at',null).select('id').single();
        if (error || !data) throw new Error('Unable to save pickup status.');
      };
      try {
        const result = await api('/fm/request/new/',JSON.stringify({ ...details,pickup_location: pickupLocation }));
        await savePickup({ state: 'confirmed',pickup_id: createdPickupId(result) });
      } catch (failure) {
        try { await savePickup({ state: 'review',last_error: message(failure).slice(0,500) }); }
        catch (saveFailure) { console.error('Unable to record pickup reconciliation:',message(saveFailure)); }
        throw new Error(`${message(failure)} Check Delhivery One before any retry; the warehouse pickup may have been created.`);
      }
      return json(await state(id));
    }
    if (body.action === 'pickup-resolve') {
      throw new Error('Warehouse pickup reconciliation is only available for Delhivery.');
    }
    if (body.action === 'pickup' && shipping?.provider === 'shadowfax') {
      throw new Error('Manage Shadowfax pickup scheduling in the Shadowfax portal.');
    }
    if (body.action === 'pickup' && shipping?.provider === 'dtdc') {
      throw new Error('Arrange DTDC pickup manually with the account team; no pickup API is configured.');
    }
    if (body.action === 'book' && shipping?.provider === 'dtdc') dtdcBookingConfig();
    if (body.action === 'book' && shipping?.provider === 'shadowfax'
      && (Deno.env.get('SHADOWFAX_BOOKING_ENABLED') !== 'true' || shadowfax().environment !== 'production')) {
      throw new Error('Shadowfax booking is disabled until staging and account setup are verified.');
    }
    if (body.action === 'book' || body.action === 'pickup') {
      if (shipping?.provider === 'delhivery') delhivery();
      else if (shipping?.provider === 'shadowfax') shadowfax();
      else if (shipping?.provider === 'dtdc') dtdc();
      else shiprocket();
    }
    // Claim before any provider mutation. An interrupted or ambiguous operation stays blocked for reconciliation.
    if (body.action === 'book' && (body.readyToShip !== true || typeof body.quotedAt !== 'string'
      || !Number.isFinite(Date.parse(body.quotedAt)))) throw new Error('Confirm ready to ship and approve current courier rates.');
    const operation = crypto.randomUUID();
    const claimed = record(await rpc('claim_order_shipping',{ p_order_id: id,p_operation: operation,
      p_action: body.action,p_actor: actor,p_courier_id: body.action === 'book' ? identifier(body.courierId) : null,
      p_quoted_at: body.action === 'book' ? body.quotedAt : null }));
    const save = async (values: Record<string, unknown>) => {
      const { data,error } = await db.from('order_shipping').update({ ...values,updated_at: new Date().toISOString() })
        .eq('order_id',id).eq('operation',operation).select('order_id').single();
      if (error || !data) throw new Error('Unable to persist shipment. Reconcile with the shipping provider before retrying.');
    };
    let providerMutationStarted = false;
    try {
      if (body.action === 'book') {
        const parcel = parsePackage(claimed.package);
        const provider = claimed.provider === 'delhivery' ? 'delhivery'
          : claimed.provider === 'shadowfax' ? 'shadowfax' : claimed.provider === 'dtdc' ? 'dtdc' : 'shiprocket';
        const savedQuote = (claimed.quotes as { id: number; serviceCode?: string; mode?: DtdcMode; commodityId?: string }[])
          .find(q => q.id === claimed.courier_id);
        const savedCommodityId = savedQuote?.commodityId;
        if (provider === 'dtdc' && !isDtdcCommodityId(savedCommodityId)) {
          throw new Error('The saved DTDC commodity selection is invalid. Request rates again.');
        }
        const current: CourierQuote | undefined = (provider === 'delhivery' ? await delhiveryCouriers(parcel,pin,false)
          : provider === 'shadowfax' ? await shadowfaxCouriers(parcel,pin)
            : provider === 'dtdc' ? await dtdcCouriers(parcel,pin,
              Math.max(0,(Number(order.subtotal_paise)-Number(order.discount_paise ?? 0))/100),
              savedQuote?.mode === 'SURFACE' ? 'SURFACE' : 'AIR',
              savedCommodityId)
              : await couriers(parcel,pin))
          .find(q => q.id === claimed.courier_id);
        if (!current || current.charge > Number(claimed.approved_charge)) {
          throw new Error('Courier availability or price changed. Check rates and approve again.');
        }
        if (provider === 'dtdc' && (savedQuote?.serviceCode !== current.serviceCode || savedQuote?.mode !== current.mode)) {
          throw new Error('DTDC service selection changed. Request rates again.');
        }
        const { data: items,error } = await db.from('payment_order_items').select('*,seller_sales(quantity,gst_percent)').eq('order_id',id);
        if (error) throw new Error('Unable to read order items.');
        await bookWithProvider(provider,order,items ?? [],parcel,claimed,savedQuote,save,() => { providerMutationStarted = true; });
      } else {
        const { api } = shiprocket();
        providerMutationStarted = true;
        const pickup = await api('/courier/generate/pickup',{ shipment_id: [identifier(claimed.shipment_id)] });
        if (Number(pickup.pickup_status) !== 1) throw new Error('Pickup was not confirmed by Shiprocket.');
        await save({ pickup_requested: true,operation: null,last_error: null });
      }
    } catch (failure) {
      reconciliationRequired = providerMutationStarted && !(failure instanceof DtdcBookingRejectedError);
      try { await save({ review_required: reconciliationRequired,operation: null,last_error: message(failure).slice(0,500) }); }
      catch (saveFailure) { console.error('Unable to record shipment reconciliation:',id,message(saveFailure)); }
      throw new Error(`${message(failure)}${reconciliationRequired
        ? ' Booking is blocked until an operator reconciles this order with the shipping provider.' : ''}`);
    }
    return json(await state(id));
  } catch (failure) {
    console.error('Order shipping failed:',message(failure));
    const text = message(failure);
    return json({ error: text,reviewRequired: reconciliationRequired },text.includes('is not configured.') ? 503 : 400);
  }
});
