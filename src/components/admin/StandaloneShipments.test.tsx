import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import StandaloneShipments from './StandaloneShipments';
import { ShippingRequestError } from '../../services/orderShipping';
import { listShadowfaxOrigins, saveShadowfaxOrigin, listStandaloneShipments, requestStandaloneShipping, type StandaloneShipment } from '../../services/standaloneShipping';

vi.mock('../../services/standaloneShipping',() => ({ listShadowfaxOrigins: vi.fn(),saveShadowfaxOrigin: vi.fn(),
  listStandaloneShipments: vi.fn(),requestStandaloneShipping: vi.fn() }));
const state: StandaloneShipment = {
  id: 'shipment',reference: 'LUV-S-123',address: { name: 'Buyer',phone: '9876543210',email: 'buyer@example.test',
    addressLine1: '12 Test Street',addressLine2: '',city: 'Delhi',state: 'Delhi',pincode: '110001' },
  originPincode: '110001',subtotal: 250.5,parcel: { weight: 0.5,length: 20,breadth: 15,height: 10 },provider: 'dtdc',
  items: [{ product_name: 'Toy',variant_id: 'TOY-1',quantity: 2,unit_price_paise: 12525,line_total_paise: 25050,
    seller_sales: [{ quantity: 2,gst_percent: 5 }] }],
  dtdcMode: 'AIR',commodityId: '37',quotes: [],quotedAt: null,courierName: null,shipmentId: null,
  providerOrderId: null,awb: null,labelUrl: null,busy: false,reviewRequired: false,lastError: null,
  createdAt: new Date().toISOString(),
};
const quoted: StandaloneShipment = { ...state,quotedAt: new Date().toISOString(),
  quotes: [{ id: 1,name: 'SMART EXPRESS',charge: 166.38,days: null,recommended: false }] };
beforeEach(() => {
  vi.mocked(listStandaloneShipments).mockReset().mockResolvedValue([]);
  vi.mocked(listShadowfaxOrigins).mockReset().mockResolvedValue([]);
  vi.mocked(saveShadowfaxOrigin).mockReset();
  vi.mocked(requestStandaloneShipping).mockReset();
});
it('adds a named Shadowfax pickup and return address and uses its pincode',async () => {
  vi.mocked(saveShadowfaxOrigin).mockImplementation(async origin => origin);
  render(<StandaloneShipments initialSelection={{ provider: 'shadowfax',courierId: 1 }} />);
  await waitFor(() => expect(listShadowfaxOrigins).toHaveBeenCalled());
  fireEvent.click(screen.getByRole('button',{ name: 'Add Shadowfax pickup address' }));
  expect(screen.getByText(/not registered in the Shadowfax portal/i)).toBeTruthy();
  for (const [label,value] of [['Pickup nickname','Workshop'],['Pickup contact name','Seller'],
    ['Pickup phone','9876543210'],['Pickup address','Test Road'],['Pickup city','Delhi'],['Pickup pincode','122001']]) {
    fireEvent.change(screen.getByLabelText(label),{ target: { value } });
  }
  fireEvent.click(screen.getByRole('button',{ name: 'Save pickup address' }));
  await screen.findByRole('option',{ name: /Workshop · Seller/ });
  expect((screen.getByLabelText('Origin pincode') as HTMLInputElement).value).toBe('122001');
  expect((screen.getByLabelText('Origin pincode') as HTMLInputElement).readOnly).toBe(true);
});
afterEach(cleanup);
function fillDraft() {
  for (const [label,value] of [
    ['Shipment commodity','37'],['Recipient name','Buyer'],['Recipient phone','9876543210'],['Recipient email','buyer@example.test'],
    ['Address line 1','12 Test Street'],['City','Delhi'],['State','Delhi'],['Origin pincode','110001'],['Delivery pincode','110001'],
    ['Packed weight (kg)','0.5'],['Length (cm)','20'],['Width (cm)','15'],['Height (cm)','10'],
    ['Product name for item 1','Toy'],['SKU for item 1','TOY-1'],['Quantity for item 1','2'],
    ['Unit price (₹) for item 1','125.25'],['GST (%) for item 1','5'],
  ]) fireEvent.change(screen.getByLabelText(label),{ target: { value } });
}
it('saves a standalone draft, requotes the chosen courier and requires approval before booking',async () => {
  vi.mocked(requestStandaloneShipping).mockResolvedValueOnce(state).mockResolvedValueOnce(quoted)
    .mockResolvedValueOnce({ ...quoted,awb: 'AWB123',courierName: 'SMART EXPRESS' })
    .mockResolvedValueOnce({ ...quoted,awb: 'AWB123',courierName: 'SMART EXPRESS',labelPdf: btoa('%PDF-test') });
  render(<StandaloneShipments initialSelection={{ provider: 'dtdc',courierId: 1,mode: 'AIR' }} />);
  fillDraft();
  expect(screen.getByText('Declared invoice value: ₹250.50')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{ name: 'Save draft' }));
  await screen.findByText(/LUV-S-123/);
  expect(screen.getByText(/Toy · SKU TOY-1 · 2 × ₹125.25/)).toBeTruthy();
  expect(requestStandaloneShipping).toHaveBeenNthCalledWith(1,'create',expect.any(String),expect.objectContaining({
    provider: 'dtdc',originPincode: '110001',commodityId: '37',items: [{ name: 'Toy',sku: 'TOY-1',quantity: 2,unitPrice: 125.25,gstPercent: 5 }],
  }));
  fireEvent.click(screen.getByRole('button',{ name: 'Check available couriers' }));
  await screen.findByRole('option',{ name: /SMART EXPRESS · ₹166\.38/ });
  const book = screen.getByRole('button',{ name: /Book SMART EXPRESS · ₹166\.38/ });
  expect(book.hasAttribute('disabled')).toBe(true);
  fireEvent.click(screen.getByRole('checkbox',{ name: /I approve this courier/ }));
  fireEvent.click(book);
  await screen.findByText(/AWB: AWB123/);
  expect(requestStandaloneShipping).toHaveBeenNthCalledWith(3,'book','shipment',{
    courierId: 1,quotedAt: quoted.quotedAt,readyToShip: true,
  });
  fireEvent.click(screen.getByRole('button',{ name: 'Generate waybill' }));
  expect(await screen.findByRole('button',{ name: 'Download waybill PDF' })).toBeTruthy();
});
it('retries a lost draft response using the same immutable draft ID and data',async () => {
  vi.mocked(requestStandaloneShipping).mockRejectedValueOnce(new Error('Network unavailable')).mockResolvedValueOnce(state);
  render(<StandaloneShipments initialSelection={{ provider: 'dtdc',courierId: 1 }} />);
  fillDraft();
  fireEvent.click(screen.getByRole('button',{ name: 'Save draft' }));
  await screen.findByText('Network unavailable');
  expect(screen.getByLabelText('Recipient name').matches(':disabled')).toBe(true);
  fireEvent.click(screen.getByRole('button',{ name: 'Retry saving draft' }));
  await screen.findByText(/LUV-S-123/);
  const first = vi.mocked(requestStandaloneShipping).mock.calls[0];
  const second = vi.mocked(requestStandaloneShipping).mock.calls[1];
  expect(second).toEqual(first);
});
it('blocks repeat booking and requires verified reconciliation after an ambiguous failure',async () => {
  vi.mocked(requestStandaloneShipping).mockResolvedValueOnce(state).mockResolvedValueOnce(quoted)
    .mockRejectedValueOnce(new ShippingRequestError('Provider timed out',true))
    .mockResolvedValueOnce({ ...state,reviewRequired: false });
  render(<StandaloneShipments initialSelection={{ provider: 'dtdc',courierId: 1 }} />);
  fillDraft();
  fireEvent.click(screen.getByRole('button',{ name: 'Save draft' }));
  await screen.findByText(/LUV-S-123/);
  fireEvent.click(screen.getByRole('button',{ name: 'Check available couriers' }));
  await screen.findByRole('option',{ name: /SMART EXPRESS/ });
  fireEvent.click(screen.getByRole('checkbox',{ name: /I approve this courier/ }));
  fireEvent.click(screen.getByRole('button',{ name: /Book SMART EXPRESS/ }));
  await screen.findByText(/Booking may already exist/);
  expect(screen.getByRole('button',{ name: 'Check available couriers' }).hasAttribute('disabled')).toBe(true);
  fireEvent.change(screen.getByLabelText('Verification note'),{ target: { value: 'Checked provider portal' } });
  fireEvent.click(screen.getByRole('checkbox',{ name: /I checked the provider/ }));
  fireEvent.click(screen.getByRole('button',{ name: 'Save verified outcome' }));
  await waitFor(() => expect(requestStandaloneShipping).toHaveBeenLastCalledWith('resolve','shipment',{
    confirmed: true,outcome: 'not_created',note: 'Checked provider portal',
  }));
});
