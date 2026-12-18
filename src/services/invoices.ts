import { loadSupabase } from '../lib/supabaseConfig';
import type { CustomerOrder } from '../types/customer';
import { deliveryAddressText } from '../utils/customer';

export interface InvoiceItem {
  description: string;
  quantity: number;
  unitPaise: number;
}

export interface InvoiceOrderDetails {
  reference: string;
  orderDate: string;
  customerName: string;
  billingAddress: string;
  shippingAddress: string;
  items: InvoiceItem[];
  shippingPaise: number;
  discountPaise: number;
}

export interface InvoiceOrder {
  id: string;
  online_order_id: string | null;
  details: InvoiceOrderDetails;
  total_paise: number;
  created_at: string;
}

export interface InvoicePayment {
  method: string;
  reference: string;
  date: string;
}

export interface Invoice {
  id: string;
  number: number;
  order_id: string;
  kind: 'advance' | 'final';
  amount_paise: number;
  previous_advance_paise: number;
  seller: { name: string; address: string };
  payment: InvoicePayment;
  created_at: string;
}

export interface InvoiceSeller {
  name: string;
  address: string;
}

async function client() {
  const value = await loadSupabase();
  if (!value) throw new Error('Supabase is not configured.');
  return value;
}

export function invoiceOrderFromOnline(order: CustomerOrder): InvoiceOrderDetails {
  if (order.status !== 'paid' || !order.deliveryDetails) {
    throw new Error('The paid order must have delivery details before an invoice can be created.');
  }
  const address = deliveryAddressText(order.deliveryDetails);
  const dateParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(order.createdAt));
  const datePart = (type: Intl.DateTimeFormatPartTypes) => dateParts.find(part => part.type === type)?.value;
  const year = datePart('year');
  const month = datePart('month');
  const day = datePart('day');
  if (!year || !month || !day) throw new Error('The online order has an invalid order date.');
  return {
    reference: order.reference,
    orderDate: `${year}-${month}-${day}`,
    customerName: order.customerName,
    billingAddress: address,
    shippingAddress: address,
    items: order.items.map(item => ({
      description: `${item.productName}${item.variantName ? ` (${item.variantName})` : ''}`,
      quantity: item.quantity,
      unitPaise: Math.round(item.unitPrice * 100),
    })),
    shippingPaise: Math.round(order.shipping * 100),
    discountPaise: Math.round(order.discount * 100),
  };
}

export function invoiceTotal(details: InvoiceOrderDetails): number {
  return details.items.reduce((sum, item) => sum + item.unitPaise * item.quantity, 0)
    + details.shippingPaise - details.discountPaise;
}

export async function fetchInvoiceData(): Promise<{ seller: InvoiceSeller | null; orders: InvoiceOrder[]; invoices: Invoice[] }> {
  const supabase = await client();
  const seller = await supabase.from('invoice_seller_settings').select('name,address').eq('id', true).maybeSingle();
  if (seller.error) throw new Error(`Unable to load seller details: ${seller.error.message}`);
  const orders: InvoiceOrder[] = [];
  const invoices: Invoice[] = [];
  for (let offset = 0; ; offset += 500) {
    const result = await supabase.from('invoice_orders').select('*')
      .order('created_at', { ascending: false }).order('id').range(offset, offset + 499);
    if (result.error) throw new Error(`Unable to load invoice orders: ${result.error.message}`);
    if (!result.data) throw new Error('Unable to load invoice orders: missing response.');
    orders.push(...result.data);
    if (result.data.length < 500) break;
  }
  for (let offset = 0; ; offset += 500) {
    const result = await supabase.from('invoices').select('*')
      .order('number', { ascending: false }).range(offset, offset + 499);
    if (result.error) throw new Error(`Unable to load invoices: ${result.error.message}`);
    if (!result.data) throw new Error('Unable to load invoices: missing response.');
    invoices.push(...result.data);
    if (result.data.length < 500) break;
  }
  return { seller: seller.data, orders, invoices };
}

export async function saveInvoiceSeller(seller: InvoiceSeller): Promise<void> {
  if (!seller.name.trim() || !seller.address.trim()) throw new Error('Enter your seller name and address.');
  const supabase = await client();
  const { error } = await supabase.from('invoice_seller_settings').upsert({
    id: true, name: seller.name.trim(), address: seller.address.trim(),
  });
  if (error) throw new Error(`Unable to save seller details: ${error.message}`);
}

export async function createInvoiceOrder(id: string, details: InvoiceOrderDetails, onlineOrderId: string | null): Promise<string> {
  const supabase = await client();
  const { data, error } = await supabase.rpc('create_invoice_order', {
    p_id: id, p_online_order_id: onlineOrderId, p_details: details,
  });
  if (error) throw new Error(`Unable to create invoice order: ${error.message}`);
  if (typeof data !== 'string') throw new Error('Unable to confirm invoice order. Refresh before retrying.');
  return data;
}

export async function issueInvoice(id: string, orderId: string, kind: Invoice['kind'], amountPaise: number,
  payment: InvoicePayment): Promise<void> {
  const supabase = await client();
  const { data, error } = await supabase.rpc('issue_invoice', {
    p_id: id, p_order_id: orderId, p_kind: kind, p_amount_paise: amountPaise, p_payment: payment,
  });
  if (error) throw new Error(`Unable to issue document: ${error.message}`);
  if (data !== id) throw new Error('Unable to confirm issue. Refresh invoice history before retrying.');
}
