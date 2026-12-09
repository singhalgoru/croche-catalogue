import { isDtdcCommodityId, type DtdcMode } from './dtdc.ts';
import { parsePackage, record } from './shiprocket.ts';

function text(value: unknown, field: string, maximum: number, optional = false): string {
  if (typeof value !== 'string' || value.trim().length > maximum || (!optional && !value.trim())) {
    throw new Error(`Enter a valid ${field}.`);
  }
  return value.trim();
}

export function standaloneDraft(value: unknown) {
  const body = record(value);
  const originPincode = body.originPincode === undefined ? null : text(body.originPincode,'origin pincode',6);
  if (originPincode !== null && !/^[1-9]\d{5}$/.test(originPincode)) throw new Error('Enter a valid origin pincode.');
  const input = record(body.address);
  const address = {
    name: text(input.name,'recipient name',100),
    phone: text(input.phone,'recipient phone',10),
    email: text(input.email,'recipient email',254),
    addressLine1: text(input.addressLine1,'delivery address',200),
    addressLine2: text(input.addressLine2 ?? '','delivery address line 2',200,true),
    city: text(input.city,'delivery city',100),
    state: text(input.state,'delivery state',100),
    pincode: text(input.pincode,'delivery pincode',6),
  };
  if (!/^[6-9]\d{9}$/.test(address.phone) || !/^[1-9]\d{5}$/.test(address.pincode)
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address.email)) throw new Error('Enter a valid recipient phone, email and delivery pincode.');
  if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 50) {
    throw new Error('Enter between 1 and 50 shipment items.');
  }
  const provider = body.provider;
  if (provider !== 'shiprocket' && provider !== 'delhivery' && provider !== 'shadowfax' && provider !== 'dtdc') {
    throw new Error('Select a valid shipping partner.');
  }
  let subtotal = 0;
  const items = body.items.map(raw => {
    const item = record(raw);
    const name = text(item.name,'product name',100);
    const sku = text(item.sku,'product SKU',100);
    const quantity = item.quantity;
    const price = item.unitPrice;
    const gst = item.gstPercent;
    if (typeof quantity !== 'number' || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10000
      || typeof price !== 'number' || !Number.isFinite(price) || price < 0.01
      || Math.abs(price * 100 - Math.round(price * 100)) > 1e-7) throw new Error('Enter valid item quantities and prices with at most two decimal places.');
    if (gst !== null && (typeof gst !== 'number' || !Number.isFinite(gst) || gst < 0 || gst > 100)) {
      throw new Error('Enter a valid GST percentage.');
    }
    if (provider === 'shadowfax' && gst === null) throw new Error('Enter the GST percentage for each Shadowfax item.');
    const unitPricePaise = Math.round(price * 100);
    const lineTotalPaise = unitPricePaise * quantity;
    subtotal += lineTotalPaise;
    if (!Number.isSafeInteger(lineTotalPaise) || !Number.isSafeInteger(subtotal) || subtotal > 1000000000) {
      throw new Error('Shipment item value is too large.');
    }
    return { product_name: name,variant_name: '',variant_id: sku,quantity,unit_price_paise: unitPricePaise,
      line_total_paise: lineTotalPaise,seller_sales: gst === null ? [] : [{ quantity,gst_percent: gst }] };
  });
  let mode: DtdcMode | null = null;
  let commodity: string | null = null;
  if (provider === 'dtdc') {
    if (body.dtdcMode !== 'AIR' && body.dtdcMode !== 'SURFACE') throw new Error('Select the DTDC transport mode.');
    if (!isDtdcCommodityId(body.commodityId)) throw new Error('Select a valid DTDC commodity.');
    mode = body.dtdcMode;
    commodity = body.commodityId;
  }
  return { address,originPincode,items,subtotal,parcel: parsePackage(body.parcel),provider,mode,commodity };
}
