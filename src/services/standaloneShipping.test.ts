import { beforeEach, expect, it, vi } from 'vitest';
import { invokeShipping } from './orderShipping';
import { listStandaloneShipments, requestStandaloneShipping } from './standaloneShipping';

vi.mock('./orderShipping',() => ({ invokeShipping: vi.fn() }));
const state = {
  id: 'shipment',reference: 'LUV-S-123',address: { name: 'Buyer',phone: '9876543210',email: 'buyer@example.test',
    addressLine1: '12 Test Street',addressLine2: '',city: 'Delhi',state: 'Delhi',pincode: '110001' },
  items: [{ product_name: 'Toy',variant_id: 'TOY-1',quantity: 2,unit_price_paise: 12525,line_total_paise: 25050,
    seller_sales: [{ quantity: 2,gst_percent: 5 }] }],
  originPincode: '110001',subtotal: 250.5,parcel: { weight: 0.5,length: 20,breadth: 15,height: 10 },provider: 'dtdc',
  dtdcMode: 'AIR',commodityId: '37',quotes: [],quotedAt: null,courierName: null,shipmentId: null,
  providerOrderId: null,awb: null,labelUrl: null,busy: false,reviewRequired: false,lastError: null,
  createdAt: '2026-12-09T12:00:00Z',
};
beforeEach(() => vi.mocked(invokeShipping).mockReset());
it('sends authenticated actions and rejects mismatched stored item totals',async () => {
  vi.mocked(invokeShipping).mockResolvedValueOnce(state);
  await expect(requestStandaloneShipping('status','shipment',{ action: 'book',shipmentId: 'other' })).resolves.toEqual(state);
  expect(invokeShipping).toHaveBeenCalledWith({ action: 'standalone-status',shipmentId: 'shipment' });
  vi.mocked(invokeShipping).mockResolvedValueOnce({ ...state,subtotal: 300 });
  await expect(requestStandaloneShipping('status','shipment')).rejects.toThrow('Invalid standalone shipment response');
});
it('rejects malformed or incomplete shipment lists',async () => {
  vi.mocked(invokeShipping).mockResolvedValueOnce({ shipments: [{ id: 'bad' }] });
  await expect(listStandaloneShipments(0)).rejects.toThrow('Invalid standalone shipment list');
});
