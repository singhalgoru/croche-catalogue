import { invokeShipping, type ShippingPackage, type ShippingQuote } from './orderShipping';

export type ShippingProvider = 'shiprocket' | 'delhivery' | 'shadowfax' | 'dtdc';
export interface ShadowfaxOrigin {
  id: string; nickname: string; name: string; contact: string; address_line_1: string; city: string; pincode: string;
}
export interface StandaloneDraft {
  originPincode: string;
  shadowfaxOriginId?: string;
  address: { name: string; phone: string; email: string; addressLine1: string; addressLine2: string;
    city: string; state: string; pincode: string };
  items: { name: string; sku: string; quantity: number; unitPrice: number; gstPercent: number | null }[];
  parcel: ShippingPackage;
  provider: ShippingProvider;
  dtdcMode: 'AIR' | 'SURFACE';
  commodityId: string;
}
export interface StandaloneShipment {
  id: string; reference: string; address: StandaloneDraft['address']; originPincode: string | null; subtotal: number; parcel: ShippingPackage;
  shadowfaxPickup?: Omit<ShadowfaxOrigin,'id' | 'nickname' | 'pincode'> & { pincode: number } | null;
  items: { product_name: string; variant_id: string; quantity: number; unit_price_paise: number;
    line_total_paise: number; seller_sales: { quantity: number; gst_percent: number }[] }[];
  provider: ShippingProvider; dtdcMode: 'AIR' | 'SURFACE' | null; commodityId: string | null;
  quotes: ShippingQuote[]; quotedAt: string | null; courierName: string | null; shipmentId: number | null;
  providerOrderId: number | null; awb: string | null; labelUrl: string | null; labelPdf?: string;
  busy: boolean; reviewRequired: boolean; lastError: string | null; createdAt: string;
}
export interface StandaloneSummary {
  id: string; reference: string; delivery_details: StandaloneDraft['address']; provider: ShippingProvider;
  awb: string | null; operation: string | null; review_required: boolean; created_at: string;
}
const object = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const provider = (value: unknown): value is ShippingProvider =>
  value === 'shiprocket' || value === 'delhivery' || value === 'shadowfax' || value === 'dtdc';
const nullableString = (value: unknown) => value === null || typeof value === 'string';
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;
const validOrigin = (value: unknown): value is ShadowfaxOrigin => object(value)
  && ['id','nickname','name','contact','address_line_1','city','pincode'].every(key => typeof value[key] === 'string')
  && typeof value.pincode === 'string' && /^[1-9]\d{5}$/.test(value.pincode);
const address = (value: unknown): value is StandaloneDraft['address'] => object(value)
  && ['name','phone','email','addressLine1','addressLine2','city','state','pincode'].every(key => typeof value[key] === 'string');
function validShipment(value: unknown): value is StandaloneShipment {
  if (!object(value) || !address(value.address) || !object(value.parcel) || !Array.isArray(value.quotes)
    || !Array.isArray(value.items)) return false;
  const parcel = value.parcel;
  const pickup = value.shadowfaxPickup;
  return typeof value.id === 'string' && typeof value.reference === 'string'
    && (value.originPincode === null || (typeof value.originPincode === 'string' && /^[1-9]\d{5}$/.test(value.originPincode)))
    && (pickup === undefined || pickup === null || (object(pickup)
      && ['name','contact','address_line_1','city'].every(key => typeof pickup[key] === 'string')
      && typeof pickup.pincode === 'number' && /^[1-9]\d{5}$/.test(String(pickup.pincode))))
    && positive(value.subtotal)
    && ['weight','length','breadth','height'].every(key => positive(parcel[key]))
    && provider(value.provider) && (value.dtdcMode === null || value.dtdcMode === 'AIR' || value.dtdcMode === 'SURFACE')
    && ['commodityId','quotedAt','courierName','awb','labelUrl','lastError'].every(key => nullableString(value[key]))
    && ['shipmentId','providerOrderId'].every(key => value[key] === null || (positive(value[key]) && Number.isSafeInteger(value[key])))
    && typeof value.busy === 'boolean' && typeof value.reviewRequired === 'boolean'
    && typeof value.createdAt === 'string' && Number.isFinite(Date.parse(value.createdAt))
    && value.items.length > 0 && value.items.every(item => object(item) && typeof item.product_name === 'string'
      && typeof item.variant_id === 'string' && positive(item.quantity) && Number.isSafeInteger(item.quantity)
      && positive(item.unit_price_paise) && Number.isSafeInteger(item.unit_price_paise)
      && positive(item.line_total_paise) && Number.isSafeInteger(item.line_total_paise)
      && item.line_total_paise === item.quantity * item.unit_price_paise
      && Array.isArray(item.seller_sales) && item.seller_sales.every((sale: unknown) => object(sale)
        && sale.quantity === item.quantity && typeof sale.gst_percent === 'number'
        && Number.isFinite(sale.gst_percent) && sale.gst_percent >= 0 && sale.gst_percent <= 100))
    && value.items.reduce((sum,item) => sum + Number(item.line_total_paise),0) === Math.round(value.subtotal * 100)
    && (value.labelPdf === undefined || (typeof value.labelPdf === 'string'
      && value.labelPdf.length <= 7_000_000 && /^[A-Za-z0-9+/]+={0,2}$/.test(value.labelPdf)))
    && value.quotes.every(quote => object(quote) && positive(quote.id) && Number.isSafeInteger(quote.id)
      && typeof quote.name === 'string' && positive(quote.charge) && (quote.days === null || positive(quote.days))
      && typeof quote.recommended === 'boolean');
}
export async function listStandaloneShipments(offset: number): Promise<StandaloneSummary[]> {
  const data = await invokeShipping({ action: 'standalone-list',offset });
  if (!object(data) || !Array.isArray(data.shipments) || !data.shipments.every((row: unknown) => object(row)
    && typeof row.id === 'string' && typeof row.reference === 'string' && address(row.delivery_details)
    && provider(row.provider) && nullableString(row.awb) && nullableString(row.operation)
    && typeof row.review_required === 'boolean' && typeof row.created_at === 'string')) {
    throw new Error('Invalid standalone shipment list. Refresh and retry.');
  }
  return data.shipments;
}
export async function listShadowfaxOrigins(): Promise<ShadowfaxOrigin[]> {
  const data = await invokeShipping({ action: 'shadowfax-origins-list' });
  if (!object(data) || !Array.isArray(data.origins) || !data.origins.every(validOrigin)) {
    throw new Error('Invalid Shadowfax pickup address list.');
  }
  return data.origins;
}
export async function saveShadowfaxOrigin(origin: ShadowfaxOrigin): Promise<ShadowfaxOrigin> {
  const { id,...details } = origin;
  const data = await invokeShipping({ action: 'shadowfax-origins-create',originId: id,origin: details });
  if (!object(data) || !validOrigin(data.origin)) throw new Error('Invalid Shadowfax pickup address response.');
  return data.origin;
}
export async function requestStandaloneShipping(action: 'create' | 'status' | 'quote' | 'book' | 'label' | 'resolve',
  shipmentId: string,options: Record<string, unknown> = {}): Promise<StandaloneShipment> {
  const data = await invokeShipping({ ...options,action: `standalone-${action}`,shipmentId });
  if (!validShipment(data)) throw new Error('Invalid standalone shipment response. Refresh before retrying.');
  return data;
}
