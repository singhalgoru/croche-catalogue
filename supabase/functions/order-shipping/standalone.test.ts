import { expect, it } from 'vitest';
import { standaloneDraft } from './standalone';

const draft = {
  address: { name: 'Buyer',phone: '9876543210',email: 'buyer@example.test',addressLine1: '12 Test Street',
    addressLine2: '',city: 'Delhi',state: 'Delhi',pincode: '110001' },
  items: [{ name: 'Toy',sku: 'TOY-1',quantity: 2,unitPrice: 125.25,gstPercent: 5 }],
  parcel: { weight: 0.5,length: 20,breadth: 15,height: 10 },
  provider: 'dtdc',originPincode: '110001',dtdcMode: 'AIR',commodityId: '37',
};
it('derives a standalone invoice from item prices without fabricating a paid order',() => {
  expect(standaloneDraft(draft)).toMatchObject({ subtotal: 25050,provider: 'dtdc',mode: 'AIR',commodity: '37',
    items: [{ variant_id: 'TOY-1',quantity: 2,unit_price_paise: 12525,line_total_paise: 25050,
      seller_sales: [{ quantity: 2,gst_percent: 5 }] }] });
});
it('rejects invalid addresses, fractional paise and invalid DTDC commodity',() => {
  expect(() => standaloneDraft({ ...draft,address: { ...draft.address,phone: '123' } })).toThrow(/phone/);
  expect(() => standaloneDraft({ ...draft,originPincode: '123' })).toThrow(/origin pincode/);
  expect(() => standaloneDraft({ ...draft,items: [{ ...draft.items[0],unitPrice: 1.001 }] })).toThrow(/prices/);
  expect(() => standaloneDraft({ ...draft,commodityId: 'invalid' })).toThrow(/commodity/);
});
it('requires explicit GST for Shadowfax but permits unknown GST for other couriers',() => {
  const items = [{ ...draft.items[0],gstPercent: null }];
  expect(() => standaloneDraft({ ...draft,provider: 'shadowfax',items })).toThrow(/GST/);
  expect(standaloneDraft({ ...draft,items }).items[0].seller_sales).toEqual([]);
});
