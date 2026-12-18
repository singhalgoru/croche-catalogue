import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import InvoiceManager from './InvoiceManager';
import { createInvoiceOrder, fetchInvoiceData, issueInvoice, type InvoiceOrder } from '../../services/invoices';
import { fetchManagedProducts } from '../../services/products';
import type { CustomerOrder } from '../../types/customer';
import { downloadInvoice } from '../../services/invoicePdf';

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
const online: CustomerOrder = {
  id: 'online', reference: 'ONLINE-1', status: 'paid', createdAt: '2026-12-01T00:00:00Z', paidAt: '2026-12-01T01:00:00Z',
  customerName: 'Online buyer', deliveryPincode: '110001', subtotal: 100, discount: 0, shipping: 0, total: 100,
  deliveryDetails: { name: 'Online buyer', phone: '9999999999', email: '', addressLine1: 'Street', addressLine2: '',
    city: 'Delhi', state: 'Delhi', pincode: '110001' },
  items: [{ id: 'line', productName: 'Rose', variantName: '', quantity: 1, unitPrice: 100, lineTotal: 100 }],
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
  render(<InvoiceManager />);
  fireEvent.click(screen.getByRole('button', { name: 'Offline invoices' }));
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
  render(<InvoiceManager />);
  fireEvent.click(screen.getByRole('button', { name: 'Offline invoices' }));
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
  render(<InvoiceManager onlineOrder={online} />);
  fireEvent.click(screen.getByRole('button', { name: 'Generate invoice' }));
  await screen.findByText('Invoice history');
  expect(screen.queryByLabelText('Saved invoice order')).toBeNull();
  expect(screen.queryByText('Create offline invoice order')).toBeNull();
  expect(screen.queryByLabelText('Advance received (₹)')).toBeNull();
  fireEvent.click(screen.getByLabelText('I have checked the document details.'));
  fireEvent.click(screen.getByRole('button', { name: 'Issue invoice' }));
  await waitFor(() => expect(issueInvoice).toHaveBeenCalledWith(expect.any(String), 'order', 'final', 0,
    { method: '', reference: '', date: '' }));
});

it('reuses the receipt request if the history refresh fails after issue', async () => {
  vi.mocked(fetchInvoiceData).mockReset()
    .mockResolvedValueOnce({ seller: { name: 'Seller', address: 'Address' }, orders: [order], invoices: [] })
    .mockRejectedValueOnce(new Error('History unavailable'))
    .mockResolvedValue({ seller: { name: 'Seller', address: 'Address' }, orders: [order], invoices: [] });
  render(<InvoiceManager />);
  fireEvent.click(screen.getByRole('button', { name: 'Offline invoices' }));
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

it('prepares and issues the current paid online order inline without loading the product catalogue', async () => {
  vi.mocked(fetchInvoiceData).mockResolvedValueOnce({ seller: { name: 'Seller', address: 'Address' }, orders: [], invoices: [] })
    .mockResolvedValue({ seller: { name: 'Seller', address: 'Address' }, orders: [{ ...order, online_order_id: 'online' }], invoices: [] });
  render(<InvoiceManager onlineOrder={online} />);
  expect(fetchInvoiceData).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Generate invoice' }));
  await screen.findByLabelText('Customer name');
  expect((screen.getByLabelText('Customer name') as HTMLInputElement).value).toBe('Online buyer');
  fireEvent.click(screen.getByLabelText('I have checked the document details.'));
  fireEvent.click(screen.getByRole('button', { name: 'Issue invoice' }));
  await waitFor(() => expect(createInvoiceOrder).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
    reference: 'ONLINE-1', items: [{ description: 'Rose', quantity: 1, unitPaise: 10000 }],
  }), 'online'));
  await waitFor(() => expect(issueInvoice).toHaveBeenCalledWith(expect.any(String), 'order', 'final', 0,
    { method: '', reference: '', date: '' }));
  expect(fetchManagedProducts).not.toHaveBeenCalled();
});

it('keeps online orders out of the offline invoice selector', async () => {
  vi.mocked(fetchInvoiceData).mockResolvedValue({
    seller: { name: 'Seller', address: 'Address' },
    orders: [order, { ...order, id: 'other', online_order_id: 'online', details: { ...order.details, reference: 'ONLINE-1' } }],
    invoices: [],
  });
  render(<InvoiceManager />);
  fireEvent.click(screen.getByRole('button', { name: 'Offline invoices' }));
  await screen.findByRole('option', { name: /OFF-1/ });
  expect(screen.queryByRole('option', { name: /ONLINE-1/ })).toBeNull();
});

it('shows and downloads only the existing invoice belonging to the current online order', async () => {
  const invoice = { id: 'invoice', number: 7, order_id: 'order', kind: 'final' as const, amount_paise: 20000,
    previous_advance_paise: 0, seller: { name: 'Seller', address: 'Address' },
    payment: { method: 'UPI', reference: 'paid', date: '2026-12-01' }, created_at: '2026-12-01T00:00:00Z' };
  const currentOrder = { ...order, online_order_id: 'online' };
  vi.mocked(fetchInvoiceData).mockResolvedValue({
    seller: invoice.seller, orders: [currentOrder, { ...order, id: 'other', online_order_id: 'different' }],
    invoices: [invoice, { ...invoice, id: 'other-invoice', number: 8, order_id: 'other' }],
  });
  render(<InvoiceManager onlineOrder={online} />);
  fireEvent.click(screen.getByRole('button', { name: 'Generate invoice' }));
  await screen.findByText(/LUV-7/);
  expect(screen.queryByText(/LUV-8/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Issue invoice' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
  await waitFor(() => expect(downloadInvoice).toHaveBeenCalledWith(invoice, currentOrder, expect.any(Array)));
  expect(createInvoiceOrder).not.toHaveBeenCalled();
  expect(issueInvoice).not.toHaveBeenCalled();
});

it('reuses online order and invoice request IDs after a failed history refresh', async () => {
  vi.mocked(fetchInvoiceData).mockReset()
    .mockResolvedValueOnce({ seller: { name: 'Seller', address: 'Address' }, orders: [], invoices: [] })
    .mockRejectedValueOnce(new Error('History unavailable'))
    .mockResolvedValue({ seller: { name: 'Seller', address: 'Address' }, orders: [], invoices: [] });
  render(<InvoiceManager onlineOrder={online} />);
  fireEvent.click(screen.getByRole('button', { name: 'Generate invoice' }));
  await screen.findByLabelText('Customer name');
  fireEvent.click(screen.getByLabelText('I have checked the document details.'));
  fireEvent.click(screen.getByRole('button', { name: 'Issue invoice' }));
  expect((await screen.findByRole('alert')).textContent).toContain('History unavailable');
  fireEvent.click(screen.getByRole('button', { name: 'Issue invoice' }));
  await waitFor(() => expect(issueInvoice).toHaveBeenCalledTimes(2));
  expect(vi.mocked(createInvoiceOrder).mock.calls[0][0]).toBe(vi.mocked(createInvoiceOrder).mock.calls[1][0]);
  expect(vi.mocked(issueInvoice).mock.calls[0][0]).toBe(vi.mocked(issueInvoice).mock.calls[1][0]);
});

it('preserves an unsaved online billing address when its invoice panel is reopened', async () => {
  vi.mocked(fetchInvoiceData).mockResolvedValue({ seller: { name: 'Seller', address: 'Address' }, orders: [], invoices: [] });
  render(<InvoiceManager onlineOrder={online} />);
  fireEvent.click(screen.getByRole('button', { name: 'Generate invoice' }));
  await screen.findByLabelText('Billing address');
  fireEvent.change(screen.getByLabelText('Billing address'), { target: { value: 'Corrected billing address' } });
  fireEvent.click(screen.getByRole('button', { name: 'Generate invoice' }));
  fireEvent.click(screen.getByRole('button', { name: 'Generate invoice' }));
  expect((await screen.findByLabelText('Billing address') as HTMLTextAreaElement).value).toBe('Corrected billing address');
  expect(createInvoiceOrder).not.toHaveBeenCalled();
});
