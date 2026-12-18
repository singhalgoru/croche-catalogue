import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import InvoiceManager from './InvoiceManager';
import { createInvoiceOrder, fetchInvoiceData, issueInvoice, type InvoiceOrder } from '../../services/invoices';
import { fetchManagedProducts } from '../../services/products';
import type { CustomerOrder } from '../../types/customer';

vi.mock('../../services/invoices', async original => ({
  ...await original<typeof import('../../services/invoices')>(),
  createInvoiceOrder: vi.fn(), fetchInvoiceData: vi.fn(), issueInvoice: vi.fn(), saveInvoiceSeller: vi.fn(),
}));
vi.mock('../../services/products', () => ({ fetchManagedProducts: vi.fn() }));
vi.mock('../../services/invoicePdf', () => ({ downloadInvoice: vi.fn() }));

const order: InvoiceOrder = {
  id: 'order', online_order_id: null, total_paise: 20000, created_at: '2026-12-01T00:00:00Z',
  details: { reference: 'OFF-1', orderDate: '2026-12-01', customerName: 'Buyer', billingAddress: 'Billing',
    shippingAddress: 'Shipping', items: [{ description: 'Rose (Pink)', quantity: 2, unitPaise: 10000 }],
    shippingPaise: 0, discountPaise: 0 },
};
beforeEach(() => {
  vi.mocked(fetchInvoiceData).mockResolvedValue({ seller: { name: 'Seller', address: 'Address' }, orders: [order], invoices: [] });
  vi.mocked(fetchManagedProducts).mockResolvedValue([{
    id: 'rose', name: 'Rose', category: 'Flowers', price: 100, description: '', color: '', inStock: true,
    image: '', imagePath: '', published: true, publishedAt: null, createdAt: '',
    variants: [{ id: 'pink', name: 'Pink', color: '', price: 110, inStock: true, availableQuantity: 2, image: '', imagePath: '', gallery: [] }],
  }]);
  vi.mocked(createInvoiceOrder).mockResolvedValue('order');
  vi.mocked(issueInvoice).mockResolvedValue();
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it('creates an offline invoice order from selected product and variant without recording a sale', async () => {
  render(<InvoiceManager onlineOrder={null} onClearOnline={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /Invoices/ }));
  await screen.findByText('Create offline invoice order');
  fireEvent.click(screen.getByText('Create offline invoice order'));
  fireEvent.change(screen.getByLabelText('Customer name'), { target: { value: 'Buyer' } });
  fireEvent.change(screen.getByLabelText('Billing address'), { target: { value: 'Billing' } });
  fireEvent.change(screen.getByLabelText('Shipping address'), { target: { value: 'Shipping' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add product' }));
  fireEvent.change(screen.getByLabelText('Product'), { target: { value: 'rose' } });
  fireEvent.change(screen.getByLabelText('Variant'), { target: { value: 'pink' } });
  fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '2' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save invoice order' }));
  await waitFor(() => expect(createInvoiceOrder).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
    customerName: 'Buyer', items: [{ description: 'Rose (Pink)', quantity: 2, unitPaise: 11000 }],
  }), null));
  expect(issueInvoice).not.toHaveBeenCalled();
});

it('rejects advances above the balance and issues an explicitly recorded receipt', async () => {
  render(<InvoiceManager onlineOrder={null} onClearOnline={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /Invoices/ }));
  await screen.findByRole('option', { name: /OFF-1/ });
  fireEvent.change(screen.getByLabelText('Saved invoice order'), { target: { value: 'order' } });
  fireEvent.change(screen.getByLabelText('Advance received (₹)'), { target: { value: '201' } });
  fireEvent.change(screen.getByLabelText('Payment method'), { target: { value: 'UPI' } });
  fireEvent.click(screen.getByLabelText('I have checked the document details.'));
  fireEvent.click(screen.getByRole('button', { name: 'Issue document' }));
  expect((await screen.findByRole('alert')).textContent).toContain('remaining balance');
  expect(issueInvoice).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Advance received (₹)'), { target: { value: '50.25' } });
  fireEvent.click(screen.getByRole('button', { name: 'Issue document' }));
  await waitFor(() => expect(issueInvoice).toHaveBeenCalledWith(expect.any(String), 'order', 'advance', 5025,
    expect.objectContaining({ method: 'UPI' })));
});

it('issues a final invoice for an online paid order instead of an advance receipt', async () => {
  vi.mocked(fetchInvoiceData).mockResolvedValue({
    seller: { name: 'Seller', address: 'Address' }, orders: [{ ...order, online_order_id: 'online' }], invoices: [],
  });
  render(<InvoiceManager onlineOrder={null} onClearOnline={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /Invoices/ }));
  await screen.findByRole('option', { name: /OFF-1/ });
  fireEvent.change(screen.getByLabelText('Saved invoice order'), { target: { value: 'order' } });
  expect(screen.queryByLabelText('Advance received (₹)')).toBeNull();
  fireEvent.click(screen.getByLabelText('I have checked the document details.'));
  fireEvent.click(screen.getByRole('button', { name: 'Issue document' }));
  await waitFor(() => expect(issueInvoice).toHaveBeenCalledWith(expect.any(String), 'order', 'final', 0,
    { method: '', reference: '', date: '' }));
});

it('reuses the receipt request if the history refresh fails after issue', async () => {
  vi.mocked(fetchInvoiceData).mockReset()
    .mockResolvedValueOnce({ seller: { name: 'Seller', address: 'Address' }, orders: [order], invoices: [] })
    .mockRejectedValueOnce(new Error('History unavailable'))
    .mockResolvedValue({ seller: { name: 'Seller', address: 'Address' }, orders: [order], invoices: [] });
  render(<InvoiceManager onlineOrder={null} onClearOnline={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /Invoices/ }));
  await screen.findByRole('option', { name: /OFF-1/ });
  fireEvent.change(screen.getByLabelText('Saved invoice order'), { target: { value: 'order' } });
  fireEvent.change(screen.getByLabelText('Advance received (₹)'), { target: { value: '50' } });
  fireEvent.change(screen.getByLabelText('Payment method'), { target: { value: 'UPI' } });
  fireEvent.click(screen.getByLabelText('I have checked the document details.'));
  fireEvent.click(screen.getByRole('button', { name: 'Issue document' }));
  expect((await screen.findByRole('alert')).textContent).toContain('History unavailable');
  fireEvent.click(screen.getByRole('button', { name: 'Issue document' }));
  await waitFor(() => expect(issueInvoice).toHaveBeenCalledTimes(2));
  expect(vi.mocked(issueInvoice).mock.calls[0][0]).toBe(vi.mocked(issueInvoice).mock.calls[1][0]);
});

it('asks before replacing an offline draft with a paid online order', async () => {
  const online: CustomerOrder = {
    id: 'online', reference: 'ONLINE-1', status: 'paid', createdAt: '2026-12-01T00:00:00Z', paidAt: '2026-12-01T01:00:00Z',
    customerName: 'Online buyer', deliveryPincode: '110001', subtotal: 100, discount: 0, shipping: 0, total: 100,
    deliveryDetails: { name: 'Online buyer', phone: '9999999999', email: '', addressLine1: 'Street', addressLine2: '',
      city: 'Delhi', state: 'Delhi', pincode: '110001' },
    items: [{ id: 'line', productName: 'Rose', variantName: '', quantity: 1, unitPrice: 100, lineTotal: 100 }],
  };
  const clear = vi.fn();
  const view = render(<InvoiceManager onlineOrder={null} onClearOnline={clear} />);
  fireEvent.click(screen.getByRole('button', { name: /Invoices/ }));
  await screen.findByText('Create offline invoice order');
  fireEvent.click(screen.getByText('Create offline invoice order'));
  fireEvent.change(screen.getByLabelText('Customer name'), { target: { value: 'Offline draft' } });
  view.rerender(<InvoiceManager onlineOrder={online} onClearOnline={clear} />);
  expect((screen.getByLabelText('Customer name') as HTMLInputElement).value).toBe('Offline draft');
  fireEvent.click(screen.getByRole('button', { name: 'Use online order' }));
  expect((screen.getByLabelText('Customer name') as HTMLInputElement).value).toBe('Online buyer');
  fireEvent.click(screen.getByRole('button', { name: 'Save invoice order' }));
  await waitFor(() => expect(createInvoiceOrder).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
    reference: 'ONLINE-1', items: [{ description: 'Rose', quantity: 1, unitPaise: 10000 }],
  }), 'online'));
});
