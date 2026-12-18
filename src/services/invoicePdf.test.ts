import { describe, expect, it } from 'vitest';
import { amountInWords, invoiceDefinition } from './invoicePdf';
import { invoiceOrderFromOnline, invoiceTotal, type Invoice, type InvoiceOrder } from './invoices';
import type { CustomerOrder } from '../types/customer';

const order: InvoiceOrder = {
  id: 'order', online_order_id: null, total_paise: 19525, created_at: '2026-12-01T00:00:00Z',
  details: { reference: 'OFF-1', orderDate: '2026-12-01', customerName: 'Buyer',
    billingAddress: 'Billing', shippingAddress: 'Shipping', shippingPaise: 1800, discountPaise: 275,
    items: [{ description: 'Rose', quantity: 2, unitPaise: 9000 }] },
};
const receipt: Invoice = { id: 'receipt', number: 1, order_id: order.id, kind: 'advance', amount_paise: 5000,
  previous_advance_paise: 0, seller: { name: 'Seller', address: 'Address' },
  payment: { method: 'UPI', reference: 'abc', date: '2026-12-01' }, created_at: '2026-12-01T00:00:00Z' };

describe('invoice documents', () => {
  it('calculates totals in paise and converts rupees and paise to Indian words', () => {
    expect(invoiceTotal(order.details)).toBe(19525);
    expect(amountInWords(123456789)).toBe('Rupees Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven and Eighty Nine Paise only');
    expect(amountInWords(50)).toBe('Rupees Zero and Fifty Paise only');
  });
  it('keeps earlier receipt balances stable and links advances in the final invoice', () => {
    const later = { ...receipt, id: 'second', number: 2, amount_paise: 4000, previous_advance_paise: 5000 };
    const final = { ...receipt, id: 'final', number: 3, kind: 'final' as const, amount_paise: 10525, previous_advance_paise: 9000 };
    const firstPdf = JSON.stringify(invoiceDefinition(receipt, order, [receipt, later, final]));
    const finalPdf = JSON.stringify(invoiceDefinition(final, order, [receipt, later, final]));
    expect(firstPdf).toContain('Balance remaining: ₹145.25');
    expect(firstPdf).not.toContain('LUV-2');
    expect(finalPdf).toContain('LUV-1 (₹50.00), LUV-2 (₹40.00)');
    expect(finalPdf).toContain('Balance remaining: ₹105.25');
    expect(finalPdf).toContain('No GST has been charged');
  });
  it.each([
    ['advance', 'receipt'],
    ['final', 'invoice'],
  ] as const)('renders a computer-generated %s PDF without a signature block', async (kind, label) => {
    const [pdfModule, fonts] = await Promise.all([import('pdfmake/build/pdfmake'), import('pdfmake/build/vfs_fonts')]);
    pdfModule.default.addVirtualFileSystem(fonts.default);
    const definition = invoiceDefinition({ ...receipt, kind }, order, [receipt]);
    const content = JSON.stringify(definition);
    expect(content).toContain(`This is a computer-generated ${label} and does not require a signature.`);
    expect(content).not.toContain('Authorized Signatory');
    const blob = await pdfModule.default.createPdf(definition).getBlob();
    expect(blob.type).toBe('application/pdf');
    expect(blob.size).toBeGreaterThan(1000);
  });
  it('uses the paid order snapshot and requires delivery details', () => {
    const online: CustomerOrder = {
      id: 'id', reference: 'REF', status: 'paid', createdAt: '2026-11-30T20:00:00Z', paidAt: '2026-12-01T00:01:00Z',
      customerName: 'Buyer', deliveryPincode: '110001', subtotal: 100, discount: 10, shipping: 5, total: 95,
      deliveryDetails: { name: 'Buyer', phone: '9999999999', email: '', addressLine1: 'Street', addressLine2: '',
        city: 'Delhi', state: 'Delhi', pincode: '110001' },
      items: [{ id: 'item', productName: 'Rose', variantName: 'Pink', quantity: 2, unitPrice: 50, lineTotal: 100 }],
    };
    const snapshot = invoiceOrderFromOnline(online);
    expect(snapshot.items).toEqual([{ description: 'Rose (Pink)', quantity: 2, unitPaise: 5000 }]);
    expect(invoiceTotal(snapshot)).toBe(9500);
    expect(snapshot.orderDate).toBe('2026-12-01');
    expect(snapshot.billingAddress).toBe(snapshot.shippingAddress);
    expect(() => invoiceOrderFromOnline({ ...online, deliveryDetails: null })).toThrow('delivery details');
    expect(() => invoiceOrderFromOnline({ ...online, status: 'link_created' })).toThrow('paid order');
  });
});
