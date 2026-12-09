import { record, type PackageDetails } from './shiprocket.ts';

const RATE_URL = 'https://intranetapps.dtdc.in/dtdc-rateapi-0.0.1/dp/rate';
const BOOK_URL = 'https://pxapi.dtdc.in/api/customer/integration/consignment/softdata';
const LABEL_URL = 'https://pxapi.dtdc.in/api/customer/integration/consignment/shippinglabel/stream';
const TRACK_URL = 'https://blktracksvc.dtdc.com/dtdc-api/rest/JSONCnTrk/getTrackDetails';
const SERVICES = [
  { id: 1, code: 'D71', name: 'B2C SMART EXPRESS' },
  { id: 2, code: 'P7X', name: 'B2C PRIORITY' },
  { id: 3, code: 'V71', name: 'B2C PREMIUM' },
  { id: 4, code: 'G71', name: 'B2C GROUND ECONOMY' },
] as const;
export const DTDC_COMMODITIES = [
  { id: '7', name: 'OTHERS' },
  { id: '37', name: 'TOYS' },
  { id: '38', name: 'CLOTHING' },
  { id: '42', name: 'FURNITURE' },
  { id: '155', name: 'DECORATIVE ITEMS' },
] as const;
export const isDtdcCommodityId = (value: unknown): value is string =>
  typeof value === 'string' && DTDC_COMMODITIES.some(commodity => commodity.id === value);

export type DtdcMode = 'AIR' | 'SURFACE';
export type DtdcQuote = { id: number; name: string; charge: number; days: number | null; recommended: false;
  serviceCode: string; mode: DtdcMode; commodityId?: string };
export interface DtdcConsignmentAddress {
  name: string; phone: string; alternate_phone: string; address_line_1: string; address_line_2: string;
  pincode: string; city: string; state: string; latitude: string; longitude: string;
}
export interface DtdcConsignment {
  customer_code: string; service_type_id: string; load_type: 'NON-DOCUMENT'; consignment_type: 'Forward';
  description: string; dimension_unit: 'cm'; length: string; width: string; height: string;
  weight_unit: 'kg'; weight: string; declared_value: string; num_pieces: '1';
  origin_details: DtdcConsignmentAddress; destination_details: DtdcConsignmentAddress;
  customer_reference_number: string; cod_collection_mode: ''; cod_amount: '0'; commodity_id: string;
  is_risk_surcharge_applicable: false; reference_number: '';
}

const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';

export function dtdcRates(value: unknown, mode: DtdcMode): DtdcQuote[] {
  const root = record(value);
  if (root.status !== true) {
    const reason = typeof root.errorMessage === 'string' && root.errorMessage.trim()
      ? root.errorMessage.trim() : typeof root.message === 'string' && root.message.trim()
        ? root.message.trim() : 'DTDC rate request was not successful.';
    throw new Error(reason);
  }
  if (!Array.isArray(root.serviceCode)) throw new Error('DTDC returned an invalid rate response.');
  const quotes: DtdcQuote[] = [];
  for (const raw of root.serviceCode) {
    const item = record(raw);
    const service = SERVICES.find(candidate => candidate.code === text(item.serviceCode).toUpperCase());
    if (!service) continue;
    const serviceName = text(item.serviceName).toUpperCase().replace(/\s+/g, ' ');
    if (serviceName !== service.name) continue;
    const charge = Number(item.totalAmount);
    if (!Number.isFinite(charge) || charge < 0) throw new Error('DTDC returned an invalid service price.');
    if (charge === 0) continue;
    const rawDays = Number(item.tat);
    quotes.push({ id: service.id, name: service.name, charge,
      days: Number.isInteger(rawDays) && rawDays > 0 ? rawDays : null, recommended: false, serviceCode: service.code, mode });
  }
  return quotes;
}

export function dtdcBookingService(quote: unknown): { code: string; name: string; mode: DtdcMode } {
  const value = record(quote);
  const service = SERVICES.find(candidate => candidate.id === value.id && candidate.code === value.serviceCode);
  if (!service || value.name !== service.name || !['AIR', 'SURFACE'].includes(String(value.mode))) {
    throw new Error('The saved DTDC service quote is invalid. Request rates again.');
  }
  return { code: service.code, name: service.name, mode: value.mode as DtdcMode };
}

function address(value: Record<string, unknown>, fields: {
  name: string; phone: string; address1: string; address2?: string; pincode: string; city: string; state: string;
}): DtdcConsignmentAddress {
  const name = text(value[fields.name]);
  const phone = text(value[fields.phone]).replace(/\D/g, '');
  const address1 = text(value[fields.address1]);
  const address2 = fields.address2 ? text(value[fields.address2]) : '';
  const pincode = text(value[fields.pincode]);
  const city = text(value[fields.city]);
  const state = text(value[fields.state]);
  if (!name || name.length > 100 || !/^[6-9]\d{9}$/.test(phone) || !address1 || address1.length > 200
    || address2.length > 200 || !/^[1-9]\d{5}$/.test(pincode) || !city || city.length > 100 || !state || state.length > 100) {
    throw new Error('Complete, valid DTDC pickup and delivery addresses are required before booking.');
  }
  return { name, phone, alternate_phone: '', address_line_1: address1, address_line_2: address2,
    pincode, city, state, latitude: '', longitude: '' };
}

export function dtdcBookingPayload(order: Record<string, unknown>, items: Record<string, unknown>[],
  parcel: PackageDetails, customerCode: string, commodityId: string, serviceName: string,
  pickup: Record<string, unknown>): { consignments: [DtdcConsignment] } {
  if (!/^[A-Za-z0-9-]{1,50}$/.test(text(order.reference))) throw new Error('Invalid order reference for DTDC booking.');
  if (!/^[A-Za-z0-9-]{1,50}$/.test(customerCode) || !isDtdcCommodityId(commodityId)) {
    throw new Error('DTDC customer code or commodity ID is not configured.');
  }
  if (!items.length) throw new Error('Order items missing.');
  const destination = record(order.delivery_details);
  const origin = address(pickup, { name: 'name', phone: 'phone', address1: 'address_line_1',
    address2: 'address_line_2', pincode: 'pincode', city: 'city', state: 'state' });
  const to = address(destination, { name: 'name', phone: 'phone', address1: 'addressLine1',
    address2: 'addressLine2', pincode: 'pincode', city: 'city', state: 'state' });
  const valuePaise = Number(order.subtotal_paise) - Number(order.discount_paise ?? 0);
  if (!Number.isSafeInteger(valuePaise) || valuePaise <= 0) throw new Error('Invalid order value for DTDC booking.');
  const description = items.map(item => text(item.product_name)).filter(Boolean).join(', ').slice(0, 250) || 'Crochet products';
  const consignment: DtdcConsignment = {
    customer_code: customerCode, service_type_id: serviceName, load_type: 'NON-DOCUMENT',
    consignment_type: 'Forward', description, dimension_unit: 'cm',
    length: String(parcel.length), width: String(parcel.breadth), height: String(parcel.height),
    weight_unit: 'kg', weight: String(parcel.weight), declared_value: String(valuePaise / 100),
    num_pieces: '1', origin_details: origin, destination_details: to,
    customer_reference_number: text(order.reference), cod_collection_mode: '', cod_amount: '0',
    commodity_id: commodityId, is_risk_surcharge_applicable: false, reference_number: '',
  };
  return { consignments: [consignment] };
}

export class DtdcBookingRejectedError extends Error {
  readonly definitive = true;
}

export function dtdcBookingResult(value: unknown, customerReference: string): string {
  const root = record(value);
  if (root.status !== 'OK' || !Array.isArray(root.data) || root.data.length !== 1) {
    throw new Error('DTDC booking response is ambiguous. Check DTDC before retrying.');
  }
  const result = record(root.data[0]);
  if (result.success === false) {
    const detail = text(result.message) || text(result.reason) || 'DTDC rejected this booking.';
    throw new DtdcBookingRejectedError(detail);
  }
  const awb = text(result.reference_number);
  if (result.success !== true || text(result.customer_reference_number) !== customerReference
    || !/^[A-Za-z0-9-]{1,100}$/.test(awb)) {
    throw new Error('DTDC booking response did not confirm the matching shipment. Check DTDC before retrying.');
  }
  return awb;
}

export function dtdcTrackingStatus(value: unknown, awb: string): string {
  const root = record(value);
  if (root.statusCode !== 200 || root.statusFlag !== true || root.status !== 'SUCCESS') {
    throw new Error('DTDC tracking is not available for this consignment.');
  }
  const header = record(root.trackHeader);
  if (text(header.strShipmentNo) !== awb || !text(header.strStatus)) {
    throw new Error('DTDC returned invalid or mismatched tracking details.');
  }
  const status = text(header.strStatus).toUpperCase();
  if (status === 'DELIVERED') return 'DELIVERED';
  if (status === 'RTO') return 'RTO';
  if (['DELIVERY PROCESS IN PROGRESS', 'OUT FOR DELIVERY', 'DISPATCHED', 'PICKED UP'].includes(status)) return 'IN TRANSIT';
  return `DTDC ${status}`;
}

async function responseJson(response: Response, action: string): Promise<unknown> {
  try { return await response.json(); } catch { throw new Error(`DTDC returned an invalid ${action} response.`); }
}

export function createDtdcClient(apiKey: string, trackingToken: string, request: typeof fetch = fetch) {
  if (!apiKey.trim()) throw new Error('DTDC production booking API key is not configured.');
  const call = (url: string, init: RequestInit) => request(url, {
    ...init, redirect: 'error', signal: AbortSignal.timeout(20000),
  });
  return {
    async book(payload: { consignments: [DtdcConsignment] }): Promise<string> {
      const response = await call(BOOK_URL, { method: 'POST',
        headers: { 'Content-Type': 'application/json', 'api-key': apiKey }, body: JSON.stringify(payload) });
      if (!response.ok) throw new Error(`DTDC booking response is ambiguous (HTTP ${response.status}). Check DTDC before retrying.`);
      return dtdcBookingResult(await responseJson(response, 'booking'), payload.consignments[0].customer_reference_number);
    },
    async label(referenceNumber: string): Promise<Uint8Array> {
      if (!/^[A-Za-z0-9-]{1,100}$/.test(referenceNumber)) throw new Error('Invalid DTDC consignment reference.');
      const query = new URLSearchParams({ reference_number: referenceNumber, label_code: 'SHIP_LABEL_4X6', label_format: 'pdf' });
      const response = await call(`${LABEL_URL}?${query}`, { method: 'GET', headers: { 'api-key': apiKey } });
      if (!response.ok) throw new Error(`DTDC label request failed (HTTP ${response.status}).`);
      const length = Number(response.headers.get('content-length'));
      if (Number.isFinite(length) && length > 5 * 1024 * 1024) throw new Error('DTDC shipping label exceeds the size limit.');
      const reader = response.body?.getReader();
      if (!reader) throw new Error('DTDC returned an empty shipping label.');
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        while (true) {
          const { done,value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > 5 * 1024 * 1024) {
            await reader.cancel();
            throw new Error('DTDC shipping label exceeds the size limit.');
          }
          chunks.push(value);
        }
      } finally { reader.releaseLock(); }
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk,offset); offset += chunk.length; }
      if (bytes.length < 5 || bytes.length > 5 * 1024 * 1024
        || new TextDecoder().decode(bytes.slice(0, 5)) !== '%PDF-') throw new Error('DTDC returned an invalid shipping label.');
      return bytes;
    },
    async track(awb: string): Promise<string> {
      if (!trackingToken.trim()) throw new Error('DTDC tracking token is not configured.');
      if (!/^[A-Za-z0-9-]{1,100}$/.test(awb)) throw new Error('Invalid DTDC consignment reference.');
      const response = await call(TRACK_URL, { method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-access-token': trackingToken },
        body: JSON.stringify({ trkType: 'cnno', strcnno: awb, addtnlDtl: 'Y' }) });
      if (!response.ok) throw new Error(`DTDC tracking request failed (HTTP ${response.status}).`);
      return dtdcTrackingStatus(await responseJson(response, 'tracking'), awb);
    },
  };
}

export async function requestDtdcRates(apiToken: string, payload: Record<string, unknown>, request: typeof fetch = fetch) {
  const response = await request(RATE_URL, { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-access-token': apiToken },
    body: JSON.stringify(payload), redirect: 'error', signal: AbortSignal.timeout(15000) });
  const result = await responseJson(response, 'rate');
  if (!response.ok) {
    const root = result && typeof result === 'object' && !Array.isArray(result) ? result as Record<string, unknown> : {};
    throw new Error(text(root.errorMessage) || `DTDC rate API returned HTTP ${response.status}.`);
  }
  return result;
}
