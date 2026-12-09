import { expect, it, vi } from 'vitest';
import { createDtdcClient, dtdcBookingPayload, dtdcBookingResult, dtdcBookingService,
  dtdcRates, type DtdcConsignment } from './dtdc';

const pickup = { name: 'Luvia', phone: '9876543210', address_line_1: 'Pickup Road',
  address_line_2: '', pincode: '110001', city: 'Delhi', state: 'Delhi' };
const order = { reference: 'LUV-123', subtotal_paise: 50000, discount_paise: 0,
  delivery_details: { name: 'Buyer', phone: '9876543210', email: 'buyer@example.test',
    addressLine1: '12 Test Street', addressLine2: '', city: 'Delhi', state: 'Delhi', pincode: '110002' } };
const items = [{ product_name: 'Crochet flower' }];
const parcel = { weight: 0.5, length: 20, breadth: 15, height: 10 };
const rateResponse = { status: true, serviceCode: [
  { serviceCode: 'P7X', serviceName: 'B2C PRIORITY', totalAmount: '246.61', tat: 2 },
  { serviceCode: 'D71', serviceName: 'B2C SMART EXPRESS', totalAmount: '166.38', tat: 1 },
  { serviceCode: 'V71', serviceName: 'B2C Premium', totalAmount: '421.26', tat: 1 },
  { serviceCode: 'G71', serviceName: 'B2C Ground Economy', totalAmount: '0.0', tat: 0 },
  { serviceCode: 'AC1', serviceName: 'COD', totalAmount: '0.0', tat: 0 },
] };
const consignment: DtdcConsignment = dtdcBookingPayload(order, items, parcel, 'GL25225', '7',
  'B2C PRIORITY', pickup).consignments[0];

it('converts only supported, positive DTDC service rates into comparable quotes', () => {
  expect(dtdcRates(rateResponse, 'AIR')).toEqual([
    { id: 2, name: 'B2C PRIORITY', charge: 246.61, days: 2, recommended: false, serviceCode: 'P7X', mode: 'AIR' },
    { id: 1, name: 'B2C SMART EXPRESS', charge: 166.38, days: 1, recommended: false, serviceCode: 'D71', mode: 'AIR' },
    { id: 3, name: 'B2C PREMIUM', charge: 421.26, days: 1, recommended: false, serviceCode: 'V71', mode: 'AIR' },
  ]);
  expect(dtdcBookingService(dtdcRates(rateResponse, 'AIR')[0])).toEqual({ code: 'P7X', name: 'B2C PRIORITY', mode: 'AIR' });
  expect(() => dtdcRates({ status: false, message: 'Unavailable' }, 'AIR')).toThrow('Unavailable');
});

it('builds a validated prepaid booking payload from the paid order and configured pickup', () => {
  const payload = dtdcBookingPayload(order, items, parcel, 'GL25225', '7', 'B2C PRIORITY', pickup);
  expect(payload).toEqual({ consignments: [{
    customer_code: 'GL25225', service_type_id: 'B2C PRIORITY', load_type: 'NON-DOCUMENT',
    consignment_type: 'Forward', description: 'Crochet flower', dimension_unit: 'cm',
    length: '20', width: '15', height: '10', weight_unit: 'kg', weight: '0.5',
    declared_value: '500', num_pieces: '1',
    origin_details: { name: 'Luvia', phone: '9876543210', alternate_phone: '', address_line_1: 'Pickup Road',
      address_line_2: '', pincode: '110001', city: 'Delhi', state: 'Delhi', latitude: '', longitude: '' },
    destination_details: { name: 'Buyer', phone: '9876543210', alternate_phone: '', address_line_1: '12 Test Street',
      address_line_2: '', pincode: '110002', city: 'Delhi', state: 'Delhi', latitude: '', longitude: '' },
    customer_reference_number: 'LUV-123', cod_collection_mode: '', cod_amount: '0',
    commodity_id: '7', is_risk_surcharge_applicable: false, reference_number: '',
  }] });
  expect(() => dtdcBookingPayload({ ...order, delivery_details: { ...order.delivery_details, phone: '123' } },
    items, parcel, 'GL25225', '7', 'B2C PRIORITY', pickup)).toThrow('valid DTDC pickup and delivery addresses');
});

it('distinguishes explicit provider rejection from an ambiguous booking response', () => {
  expect(() => dtdcBookingResult({ status: 'OK', data: [{ success: false, message: 'Insufficient Amount', reference_number: '',
    customer_reference_number: 'LUV-123' }] }, 'LUV-123')).toThrow('Insufficient Amount');
  expect(dtdcBookingResult({ status: 'OK', data: [{ success: true, reference_number: 'D76504485',
    customer_reference_number: 'LUV-123' }] }, 'LUV-123')).toBe('D76504485');
  expect(() => dtdcBookingResult({ status: 'OK', data: [] }, 'LUV-123')).toThrow('ambiguous');
});

it('uses only production booking, label and tracking APIs with the documented headers and payloads', async () => {
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ status: 'OK', data: [{ success: true, reference_number: 'D76504485',
      customer_reference_number: 'LUV-123' }] }))
    .mockResolvedValueOnce(new Response('%PDF-test'))
    .mockResolvedValueOnce(Response.json({ statusCode: 200, statusFlag: true, status: 'SUCCESS',
      trackHeader: { strShipmentNo: 'D76504485', strStatus: 'Delivered' } }));
  const api = createDtdcClient('api-key', 'tracking-token', request);
  expect(await api.book({ consignments: [consignment] })).toBe('D76504485');
  expect(await api.label('D76504485')).toHaveLength(9);
  expect(await api.track('D76504485')).toBe('DELIVERED');
  expect(request.mock.calls.map(([url]) => new URL(String(url)).hostname)).toEqual([
    'pxapi.dtdc.in', 'pxapi.dtdc.in', 'blktracksvc.dtdc.com',
  ]);
  expect(request.mock.calls[0][1]?.headers).toEqual({ 'Content-Type': 'application/json', 'api-key': 'api-key' });
  expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual({ consignments: [consignment] });
  expect(request.mock.calls[1][1]?.headers).toEqual({ 'api-key': 'api-key' });
  expect(new URL(String(request.mock.calls[1][0])).searchParams.get('reference_number')).toBe('D76504485');
  expect(request.mock.calls[2][1]?.headers).toEqual({ 'Content-Type': 'application/json', 'x-access-token': 'tracking-token' });
  expect(JSON.parse(String(request.mock.calls[2][1]?.body))).toEqual({
    trkType: 'cnno', strcnno: 'D76504485', addtnlDtl: 'Y',
  });
});
