import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import CustomerFunnel from './CustomerFunnel';
import type { Cart } from '../types/cart';
import { emptyDeliveryDetails, normalizeDeliveryDetails, validateDeliveryDetails } from '../utils/customer';
import { buildWhatsAppCartMessage, buildEmailCartBody } from '../utils/cartMessage';
import { fetchCustomerAddresses, fetchCustomerProfile } from '../services/customer';
vi.mock('../services/customer', () => ({ fetchCustomerProfile: vi.fn(), fetchCustomerAddresses: vi.fn() }));
const cart: Cart = { id: 'cart', reference: 'CRT-TEST', status: 'active', updatedAt: '', expiresAt: '',
  whatsappStartedAt: null, items: [] };
const details = { name: 'Test Buyer', phone: '9876543210', email: 'buyer@example.test',
  addressLine1: '12 Test Street', addressLine2: '', city: 'New Delhi', state: 'Delhi', pincode: '110001' };
afterEach(cleanup);
beforeEach(() => {
  vi.mocked(fetchCustomerProfile).mockReset().mockResolvedValue(null);
  vi.mocked(fetchCustomerAddresses).mockReset().mockResolvedValue([]);
});
async function enterAddress() {
  fireEvent.click(screen.getByRole('button', { name: 'Continue with delivery details' }));
  fireEvent.change(await screen.findByLabelText('Recipient name'), { target: { value: details.name } });
  fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: details.phone } });
  fireEvent.change(screen.getByLabelText('Contact email (optional)'), { target: { value: details.email } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue to address' }));
  for (const [label, value] of [['House / building and street', details.addressLine1],
    ['City', details.city], ['State', details.state], ['Pincode', details.pincode]]) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
}
it('supports guest contact → address → persisted review without requiring signup', async () => {
  const save = vi.fn().mockResolvedValue({ ...cart, deliveryDetails: details });
  render(<CustomerFunnel cart={cart} busy={false} onSave={save} />);
  await enterAddress();
  fireEvent.click(screen.getByRole('button', { name: 'Save and review' }));
  await waitFor(() => expect(screen.getByText('3. Review order request')).toBeTruthy());
  expect(save).toHaveBeenCalledWith(details);
  expect(screen.queryByRole('form', { name: 'Customer signup' })).toBeNull();
  expect(screen.getByText(/12 Test Street/)).toBeTruthy();
});
it('shows the courier transit window for the selected address pincode after dispatch', () => {
  const order: Cart = {
    ...cart,
    deliveryDetails: details,
    deliveryPinCode: details.pincode,
    deliveryEstimate: { provider: 'shiprocket', currency: 'INR', minCharge: 61, maxCharge: 90,
      minDays: 3, maxDays: 5, weightGrams: 500, itemCount: 1, checkedAt: '' },
    items: [{ id: 'item', productId: 'p1', variantId: 'v1', productName: 'Flower', variantName: '',
      image: '', unitPrice: 200, quantity: 1 }],
  };
  render(<CustomerFunnel cart={order} busy={false} onSave={vi.fn()} />);
  const deliveryWindow = screen.getByRole('region', { name: 'Delivery window' }).textContent ?? '';
  expect(deliveryWindow).toContain('Around');
  expect(deliveryWindow).toContain('For pincode 110001');
  expect(deliveryWindow).toContain('courier transit of 3–5 days after dispatch');
  expect(deliveryWindow).toContain('1–5 days for preparation and dispatch');
  expect(deliveryWindow).toContain('dates are approximate and not guaranteed');
  expect(deliveryWindow).toContain('Provisional estimate before courier selection');
  expect(deliveryWindow).toContain("selected courier's transit estimate");
});
it('explains when the selected address has no courier transit estimate', () => {
  render(<CustomerFunnel cart={{ ...cart, deliveryDetails: details, deliveryPinCode: details.pincode }}
    busy={false} onSave={vi.fn()} />);
  expect(screen.getByRole('region', { name: 'Delivery window' }).textContent)
    .toContain('A courier transit estimate is not available for pincode 110001 right now');
});
it('warns when postal lookup did not confirm the saved PIN area', () => {
  render(<CustomerFunnel cart={{ ...cart, deliveryDetails: { ...details, pincode: '122050' },
    deliveryPinCode: '122050', deliveryPinCheckedAt: '2026-10-14T12:00:00.000Z' }}
  busy={false} onSave={vi.fn()} />);
  expect(screen.getByRole('status').textContent).toContain('Luvia will confirm delivery availability');
});
it('does not overwrite a chosen saved address when the default profile arrives later', async () => {
  let resolveProfile!: (value: typeof details) => void;
  vi.mocked(fetchCustomerProfile).mockImplementation(() => new Promise(resolve => { resolveProfile = resolve; }));
  const office = { ...details, addressLine1: '5 Office Street', pincode: '411001' };
  vi.mocked(fetchCustomerAddresses).mockResolvedValue([{ id: 'office', isDefault: false, details: office }]);
  const save = vi.fn().mockResolvedValue({ ...cart, deliveryDetails: office });
  render(<CustomerFunnel cart={cart} pageStep="delivery" busy={false} onSave={save} />);
  fireEvent.change(await screen.findByLabelText('Deliver to saved address'), { target: { value: 'office' } });
  await waitFor(() => expect(save).toHaveBeenCalledWith(office));
  resolveProfile(details);
  await waitFor(() => expect(screen.getByText('5 Office Street, New Delhi, Delhi, 411001, India')).toBeTruthy());
  expect(save).toHaveBeenCalledTimes(1);
});
it('requires a contact email for live checkout and flags older saved addresses without one', async () => {
  render(<CustomerFunnel cart={{ ...cart, deliveryDetails: { ...details, email: '' } }} busy={false}
    onSave={vi.fn()} onlineCheckout />);
  expect(screen.getByRole('alert').textContent).toContain('add a contact email');
  fireEvent.click(screen.getByRole('button', { name: 'Edit details' }));
  expect((await screen.findByLabelText('Contact email') as HTMLInputElement).required).toBe(true);
});
it('keeps the address form open on persistence failure', async () => {
  const save = vi.fn().mockRejectedValue(new Error('Unable to save address.'));
  render(<CustomerFunnel cart={cart} busy={false} onSave={save} />);
  await enterAddress();
  fireEvent.click(screen.getByRole('button', { name: 'Save and review' }));
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Unable to save'));
  expect(screen.getByText('2. Delivery address')).toBeTruthy();
});
it('restores saved details and allows editing them', () => {
  render(<CustomerFunnel cart={{ ...cart, deliveryDetails: details }} busy={false} onSave={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Edit details' }));
  expect(screen.getByDisplayValue(details.name)).toBeTruthy();
});
it('normalizes and validates required contact and address fields', () => {
  expect(normalizeDeliveryDetails({ ...details, name: ' Buyer ', email: ' BUYER@EXAMPLE.TEST ' }))
    .toMatchObject({ name: 'Buyer', email: 'buyer@example.test' });
  expect(validateDeliveryDetails(details)).toBeNull();
  expect(validateDeliveryDetails(emptyDeliveryDetails())).toContain('name');
  for (const invalid of [{ phone: '123' }, { email: 'invalid' }, { pincode: '000000' },
    { addressLine1: 'a' }, { city: '' }, { state: '' }]) expect(validateDeliveryDetails({ ...details, ...invalid })).not.toBeNull();
});
it('rejects repeated placeholder phone and street text without rejecting normal addresses', () => {
  expect(validateDeliveryDetails({ ...details, phone: '9999999999' })).toContain('mobile');
  expect(validateDeliveryDetails({ ...details, addressLine1: 'testtesttesttesttesttest street' })).toContain('repeated');
  expect(validateDeliveryDetails({ ...details, addressLine1: '11 Test Street, Block A' })).toBeNull();
});
it('keeps obvious placeholder details from being saved', async () => {
  const save = vi.fn();
  render(<CustomerFunnel cart={cart} busy={false} onSave={save} />);
  fireEvent.click(screen.getByRole('button', { name: 'Continue with delivery details' }));
  fireEvent.change(await screen.findByLabelText('Recipient name'), { target: { value: details.name } });
  fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '9999999999' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue to address' }));
  expect(screen.getByRole('alert').textContent).toContain('mobile');
  fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: details.phone } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue to address' }));
  for (const [label, value] of [['House / building and street', 'testtesttesttesttesttest street'],
    ['City', details.city], ['State', details.state], ['Pincode', details.pincode]]) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
  fireEvent.click(screen.getByRole('button', { name: 'Save and review' }));
  expect(screen.getByRole('alert').textContent).toContain('repeated');
  expect(save).not.toHaveBeenCalled();
});
it('includes saved details and requested coupon in both enquiry channels when its terms are unknown', () => {
  const order = { ...cart, deliveryDetails: details, deliveryPinCode: details.pincode, welcomeCouponCode: 'WELCOME-TEST' };
  for (const message of [buildWhatsAppCartMessage(order), buildEmailCartBody(order)]) {
    expect(message).toContain(details.name);
    expect(message).toContain(details.phone);
    expect(message).toContain(details.addressLine1);
    expect(message).toContain('WELCOME-TEST');
    expect(message).toContain('please confirm eligibility and discount');
  }
});

it('keeps coupon entry out of the delivery review panel', () => {
  const order: Cart = { ...cart, deliveryDetails: details, welcomeCouponCode: 'ILOVELUVIA',
    coupon: { code: 'ILOVELUVIA', percent: 10, maxDiscountRupees: 100, minimumSubtotalRupees: 500 },
    items: [{ id: 'item', productId: 'product', variantId: 'variant', productName: 'Rose Charm',
      variantName: 'Pink', image: '', quantity: 1, unitPrice: 350 }] };
  render(<CustomerFunnel cart={order} busy={false} onSave={vi.fn()} />);
  expect(screen.queryByLabelText('Coupon code')).toBeNull();
});

it('goes straight to delivery details with a guest reward note and prefills a signed-in profile', async () => {
  vi.mocked(fetchCustomerProfile).mockResolvedValue({ name: 'Saved Buyer', phone: '9123456780', email: 'saved@example.test',
    addressLine1: '9 Saved Road', addressLine2: '', city: 'Pune', state: 'Maharashtra', pincode: '411001' });
  render(<CustomerFunnel cart={{ ...cart, deliveryPinCode: '411002' }} busy={false} onSave={vi.fn()} />);
  expect(screen.queryByText(/Guest orders do not receive the one-time welcome reward/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Create account' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Continue with delivery details' }));
  expect(await screen.findByDisplayValue('Saved Buyer')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Continue to address' }));
  expect(screen.getByDisplayValue('9 Saved Road')).toBeTruthy();
  expect(screen.getByDisplayValue('411002')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(screen.getByRole('button', { name: 'Continue with delivery details' })).toBeTruthy();
});

it('automatically applies a signed-in customer default address and opens review', async () => {
  const profile = { ...details, name: 'Saved Buyer' };
  vi.mocked(fetchCustomerProfile).mockResolvedValue(profile);
  const save = vi.fn().mockResolvedValue({ ...cart, deliveryDetails: profile, deliveryPinCode: profile.pincode });
  render(<CustomerFunnel cart={{ ...cart, deliveryPinCode: profile.pincode }} busy={false} onSave={save} />);
  expect(await screen.findByText('3. Review order request')).toBeTruthy();
  expect(save).toHaveBeenCalledWith(profile);
  expect(screen.getByText(/Saved Buyer/)).toBeTruthy();
  expect(screen.getByText(/12 Test Street/)).toBeTruthy();
});

it('lets a signed-in customer switch the order to another saved address', async () => {
  const office = { ...details, addressLine1: '5 Office Park', city: 'Pune', state: 'Maharashtra', pincode: '411001' };
  vi.mocked(fetchCustomerAddresses).mockResolvedValue([
    { id: 'home', isDefault: true, details }, { id: 'office', isDefault: false, details: office }]);
  const save = vi.fn().mockResolvedValue({ ...cart, deliveryDetails: office, deliveryPinCode: office.pincode });
  render(<CustomerFunnel cart={{ ...cart, deliveryDetails: details }} busy={false} onSave={save} />);
  const picker = await screen.findByLabelText('Deliver to saved address');
  expect((picker as HTMLSelectElement).value).toBe('home');
  fireEvent.change(picker, { target: { value: 'office' } });
  await waitFor(() => expect(save).toHaveBeenCalledWith(office));
});
it('offers saved addresses during delivery and saves the selected pincode before review', async () => {
  const office = { ...details, addressLine1: '5 Office Park', city: 'Pune', state: 'Maharashtra', pincode: '411001' };
  vi.mocked(fetchCustomerAddresses).mockResolvedValue([
    { id: 'home', isDefault: true, details }, { id: 'office', isDefault: false, details: office }]);
  const save = vi.fn().mockResolvedValue({ ...cart, deliveryDetails: office, deliveryPinCode: office.pincode });
  const review = vi.fn();
  render(<CustomerFunnel cart={{ ...cart, deliveryDetails: details }} busy={false} pageStep="delivery"
    onSave={save} onReview={review} onlineCheckout />);
  expect(screen.getByLabelText('Recipient name')).toBeTruthy();
  fireEvent.change(await screen.findByLabelText('Deliver to saved address'), { target: { value: 'office' } });
  await waitFor(() => expect(review).toHaveBeenCalledTimes(1));
  expect(save).toHaveBeenCalledWith(office);
});
it('keeps delivery open and reports failures when a saved address cannot be applied', async () => {
  vi.mocked(fetchCustomerAddresses).mockResolvedValue([{ id: 'home', isDefault: true, details }]);
  const review = vi.fn();
  render(<CustomerFunnel cart={cart} busy={false} pageStep="delivery"
    onSave={vi.fn().mockRejectedValue(new Error('Unable to calculate shipping.'))} onReview={review} />);
  fireEvent.change(await screen.findByLabelText('Deliver to saved address'), { target: { value: 'home' } });
  expect((await screen.findByRole('alert')).textContent).toContain('Unable to calculate shipping.');
  expect(review).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Recipient name')).toBeTruthy();
});
it('requires an email for a saved live-checkout address and retains it when supplied', async () => {
  vi.mocked(fetchCustomerAddresses).mockResolvedValue([{ id: 'home', isDefault: true, details: { ...details, email: '' } }]);
  const save = vi.fn().mockResolvedValue({ ...cart, deliveryDetails: details });
  render(<CustomerFunnel cart={cart} busy={false} pageStep="delivery" onlineCheckout
    onSave={save} />);
  const picker = await screen.findByLabelText('Deliver to saved address');
  fireEvent.change(picker, { target: { value: 'home' } });
  expect(screen.getByRole('alert').textContent).toContain('Add a contact email');
  expect(save).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Contact email'), { target: { value: details.email } });
  fireEvent.change(picker, { target: { value: 'home' } });
  await waitFor(() => expect(save).toHaveBeenCalledWith(details));
});
