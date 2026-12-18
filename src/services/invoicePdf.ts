import type { Content, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces';
import type { Invoice, InvoiceOrder } from './invoices';
import { formatINRExact } from '../utils/currency';

const money = (paise: number) => formatINRExact(paise / 100);
const small = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
  'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function underThousand(value: number): string {
  const hundred = Math.floor(value / 100);
  const rest = value % 100;
  return [hundred ? `${small[hundred]} Hundred` : '', rest < 20 ? small[rest] : `${tens[Math.floor(rest / 10)]} ${small[rest % 10]}`]
    .filter(Boolean).join(' ').trim();
}

export function amountInWords(paise: number): string {
  let rupees = Math.floor(paise / 100);
  const parts: string[] = [];
  for (const [unit, name] of [[10000000, 'Crore'], [100000, 'Lakh'], [1000, 'Thousand']] as const) {
    const value = Math.floor(rupees / unit);
    if (value) parts.push(`${underThousand(value)} ${name}`);
    rupees %= unit;
  }
  if (rupees) parts.push(underThousand(rupees));
  const fraction = paise % 100;
  return `Rupees ${parts.join(' ') || 'Zero'}${fraction ? ` and ${underThousand(fraction)} Paise` : ''} only`;
}

export function invoiceDefinition(invoice: Invoice, order: InvoiceOrder, allInvoices: Invoice[]): TDocumentDefinitions {
  const details = order.details;
  const advances = allInvoices.filter(item => item.order_id === order.id && item.kind === 'advance'
    && item.number < invoice.number).sort((a, b) => a.number - b.number);
  const received = invoice.previous_advance_paise + (invoice.kind === 'advance' ? invoice.amount_paise : 0);
  const onlinePaid = order.online_order_id !== null;
  const due = onlinePaid ? 0 : order.total_paise - received;
  const date = new Date(invoice.created_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' });
  const rows: TableCell[][] = [
    ['No.', 'Description', 'Unit price', 'Qty', 'Amount'].map(text => ({ text, bold: true, fillColor: '#dddddd' })),
    ...details.items.map((item, index) => [
      String(index + 1), item.description, money(item.unitPaise), String(item.quantity), money(item.unitPaise * item.quantity),
    ]),
    [{ text: 'Items subtotal', colSpan: 4, bold: true }, '', '', '',
      money(details.items.reduce((sum, item) => sum + item.unitPaise * item.quantity, 0))],
    [{ text: 'Shipping', colSpan: 4 }, '', '', '', money(details.shippingPaise)],
    [{ text: 'Discount', colSpan: 4 }, '', '', '', `-${money(details.discountPaise)}`],
    [{ text: 'Order total', colSpan: 4, bold: true }, '', '', '', { text: money(order.total_paise), bold: true }],
  ];
  return {
    pageSize: 'A4',
    pageMargins: [35, 40, 35, 40],
    defaultStyle: { fontSize: 9 },
    content: [
      { columns: [
        { text: 'LUVIA CREATIONS', fontSize: 19, bold: true },
        { text: invoice.kind === 'advance' ? 'Advance Payment Receipt\n(Original for Recipient)' : 'Invoice\n(Original for Recipient)',
          fontSize: 13, bold: true, alignment: 'right' },
      ], margin: [0, 0, 0, 28] },
      { columns: [
        { stack: [{ text: 'Sold By:', bold: true }, invoice.seller.name, invoice.seller.address] },
        { stack: [
          { text: 'Billing Address:', bold: true }, details.customerName, details.billingAddress,
          { text: '\nShipping Address:', bold: true }, details.customerName, details.shippingAddress,
        ], alignment: 'right' },
      ], columnGap: 25, margin: [0, 0, 0, 20] },
      { columns: [
        { stack: [`Order Number: ${details.reference || order.id}`, `Order Date: ${details.orderDate}`] },
        { stack: [`Document Number: LUV-${invoice.number}`, `Document Date: ${date}`], alignment: 'right' },
      ], margin: [0, 0, 0, 18] },
      { table: { headerRows: 1, widths: [23, '*', 65, 26, 70], body: rows } },
      { text: `Amount in words: ${amountInWords(invoice.kind === 'advance' ? invoice.amount_paise : order.total_paise)}`,
        bold: true, margin: [0, 10, 0, 8] },
      ...(advances.length ? [{ text: `Earlier advance receipts: ${advances.map(item => `LUV-${item.number} (${money(item.amount_paise)})`).join(', ')}`,
        margin: [0, 0, 0, 5] } satisfies Content] : []),
      { text: invoice.kind === 'advance'
        ? `Advance received on this receipt: ${money(invoice.amount_paise)}`
        : `Advance received: ${money(invoice.previous_advance_paise)}`, bold: true },
      { text: `Balance ${onlinePaid ? '(online payment received)' : 'remaining'}: ${money(due)}`, bold: true, margin: [0, 4, 0, 12] },
      { text: `Payment method: ${invoice.payment.method || 'Not recorded'}\nPayment reference: ${invoice.payment.reference || 'Not recorded'}\nPayment date: ${invoice.payment.date || 'Not recorded'}` },
      { text: `This is a computer-generated ${invoice.kind === 'advance' ? 'receipt' : 'invoice'} and does not require a signature.`,
        alignment: 'center', margin: [0, 20, 0, 0] },
      { text: 'No GST has been charged on this document.', margin: [0, 14, 0, 0] },
    ],
  };
}

export async function downloadInvoice(invoice: Invoice, order: InvoiceOrder, allInvoices: Invoice[]): Promise<void> {
  const [pdfModule, fonts] = await Promise.all([import('pdfmake/build/pdfmake'), import('pdfmake/build/vfs_fonts')]);
  const pdfMake = pdfModule.default;
  pdfMake.addVirtualFileSystem(fonts.default);
  const blob = await pdfMake.createPdf(invoiceDefinition(invoice, order, allInvoices)).getBlob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `LUV-${invoice.number}.pdf`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
