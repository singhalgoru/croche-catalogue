import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { CustomerOrder } from '../../types/customer';
import { fetchManagedProducts, type ManagedProduct } from '../../services/products';
import {
  createInvoiceOrder, fetchInvoiceData, invoiceOrderFromOnline, invoiceTotal, issueInvoice, saveInvoiceSeller,
  type Invoice, type InvoiceOrder, type InvoiceOrderDetails, type InvoicePayment, type InvoiceSeller,
} from '../../services/invoices';
import { downloadInvoice } from '../../services/invoicePdf';
import { formatINRExact } from '../../utils/currency';
import { localDate } from '../../utils/date';
import { getVariantPrice } from '../../utils/productPrice';
import OrdersPanelHeader from './OrdersPanelHeader';

type LineDraft = { productId: string; variantId: string; quantity: string; price: string };
const emptyDetails = (): InvoiceOrderDetails => ({
  reference: '', orderDate: localDate(), customerName: '', billingAddress: '', shippingAddress: '',
  items: [], shippingPaise: 0, discountPaise: 0,
});
const emptyPayment = (): InvoicePayment => ({ method: '', reference: '', date: localDate() });
const input = 'mt-1 block min-h-11 w-full rounded-lg border border-cocoa/25 bg-white p-2';
const button = 'min-h-11 rounded-full border border-cocoa/30 px-4 py-2 text-sm font-semibold disabled:opacity-50';

function paise(value: string, label: string): number {
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(value.trim())) throw new Error(`Enter a valid ${label} with at most two decimal places.`);
  const [whole, fraction = ''] = value.trim().split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

export default function InvoiceManager({ onlineOrder }: { onlineOrder?: CustomerOrder } = {}) {
  const contentId = useId();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [seller, setSeller] = useState<InvoiceSeller>({ name: '', address: '' });
  const [orders, setOrders] = useState<InvoiceOrder[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [products, setProducts] = useState<ManagedProduct[]>([]);
  const [details, setDetails] = useState<InvoiceOrderDetails>(emptyDetails);
  const [lines, setLines] = useState<LineDraft[]>([]);
  const [shipping, setShipping] = useState('0');
  const [discount, setDiscount] = useState('0');
  const [selectedId, setSelectedId] = useState('');
  const [kind, setKind] = useState<Invoice['kind']>('advance');
  const [amount, setAmount] = useState('');
  const [payment, setPayment] = useState<InvoicePayment>(emptyPayment);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const orderRequest = useRef(crypto.randomUUID());
  const issueRequests = useRef<Record<string, string>>({});

  async function refresh() {
    const data = await fetchInvoiceData();
    setSeller(data.seller ?? { name: '', address: '' });
    setOrders(data.orders);
    setInvoices(data.invoices);
    if (onlineOrder && !data.orders.some(order => order.online_order_id === onlineOrder.id) && !details.items.length) {
      setDetails(invoiceOrderFromOnline(onlineOrder));
      setShipping(String(onlineOrder.shipping)); setDiscount(String(onlineOrder.discount));
    }
    for (const [key, id] of Object.entries(issueRequests.current)) {
      if (data.invoices.some(invoice => invoice.id === id)) delete issueRequests.current[key];
    }
  }
  useEffect(() => {
    if (!open) return;
    let active = true;
    void Promise.all([fetchInvoiceData(), onlineOrder ? Promise.resolve([]) : fetchManagedProducts()]).then(([data, productData]) => {
      if (!active) return;
      setSeller(data.seller ?? { name: '', address: '' });
      setOrders(data.orders); setInvoices(data.invoices); setProducts(productData);
      if (onlineOrder && !data.orders.some(order => order.online_order_id === onlineOrder.id)) {
        const snapshot = invoiceOrderFromOnline(onlineOrder);
        setDetails(current => current.items.length ? current : snapshot);
        setShipping(String(onlineOrder.shipping)); setDiscount(String(onlineOrder.discount));
      }
      for (const [key, id] of Object.entries(issueRequests.current)) {
        if (data.invoices.some(invoice => invoice.id === id)) delete issueRequests.current[key];
      }
    }).catch(failure => { if (active) setError(failure instanceof Error ? failure.message : 'Unable to load invoices.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, onlineOrder]);
  const scopedOrders = orders.filter(order => onlineOrder
    ? order.online_order_id === onlineOrder.id : order.online_order_id === null);
  const selected = onlineOrder ? scopedOrders[0] : scopedOrders.find(order => order.id === selectedId);
  const selectedInvoices = invoices.filter(invoice => invoice.order_id === selected?.id);
  const advance = selectedInvoices.filter(invoice => invoice.kind === 'advance')
    .reduce((sum, invoice) => sum + invoice.amount_paise, 0);
  const final = selectedInvoices.some(invoice => invoice.kind === 'final');
  const updateLine = (index: number, patch: Partial<LineDraft>) =>
    setLines(current => current.map((line, i) => i === index ? { ...line, ...patch } : line));
  const changeProduct = (index: number, productId: string, variantId = '') => {
    const product = products.find(item => item.id === productId);
    const variant = product?.variants.find(item => item.id === variantId);
    updateLine(index, { productId, variantId, price: product ? String(getVariantPrice(product, variant) ?? '') : '' });
  };
  async function run(action: () => Promise<void>) {
    setBusy(true); setError(''); setMessage('');
    try { await action(); } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to complete invoice action.');
    } finally { setBusy(false); }
  }
  const resetDraft = () => {
    setDetails(emptyDetails()); setLines([]); setShipping('0'); setDiscount('0');
    orderRequest.current = crypto.randomUUID();
  };
  const saveOrder = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      if (onlineOrder && !confirmed) throw new Error('Confirm the document details before issuing.');
      const items = onlineOrder ? details.items : lines.map(line => {
        const product = products.find(item => item.id === line.productId);
        const variant = product?.variants.find(item => item.id === line.variantId);
        const quantity = Number(line.quantity);
        if (!product || !Number.isInteger(quantity) || quantity < 1 || quantity > 100000) {
          throw new Error('Choose a product and enter a whole quantity from 1 to 100,000.');
        }
        const unitPaise = paise(line.price, 'unit price');
        if (!unitPaise) throw new Error('Unit price must be greater than zero.');
        return { description: `${product.name}${variant ? ` (${variant.name})` : ''}`, quantity, unitPaise };
      });
      if (!items.length) throw new Error('Add at least one product.');
      const next = { ...details, items, shippingPaise: paise(shipping, 'shipping'), discountPaise: paise(discount, 'discount') };
      if (invoiceTotal(next) <= 0) throw new Error('The order total must be greater than zero.');
      const id = await createInvoiceOrder(orderRequest.current, next, onlineOrder?.id ?? null);
      if (onlineOrder) {
        await issueSavedInvoice(id, 'final', 0, { method: '', reference: '', date: '' });
      } else {
        await refresh();
        setSelectedId(id); resetDraft();
        setMessage('Invoice order saved. Choose an advance receipt or final invoice below.');
      }
    });
  };
  async function issueSavedInvoice(orderId: string, documentKind: Invoice['kind'], value: number, documentPayment: InvoicePayment) {
    const requestKey = `${orderId}:${documentKind}`;
    const requestId = issueRequests.current[requestKey] ?? crypto.randomUUID();
    issueRequests.current[requestKey] = requestId;
    await issueInvoice(requestId, orderId, documentKind, value, documentPayment);
    await refresh();
    delete issueRequests.current[requestKey];
    setAmount(''); setPayment(emptyPayment()); setConfirmed(false);
    setMessage('Document issued and saved. Download it from invoice history.');
  }
  const submitInvoice = (event: FormEvent) => {
    event.preventDefault();
    if (!selected) return;
    void run(async () => {
      const documentKind = selected.online_order_id ? 'final' : kind;
      const value = documentKind === 'advance' ? paise(amount, 'advance amount') : 0;
      if (documentKind === 'advance' && (!value || value > selected.total_paise - advance)) {
        throw new Error('Advance must be greater than zero and no more than the remaining balance.');
      }
      if (documentKind === 'advance' && (!payment.method.trim() || !payment.date)) throw new Error('Enter the payment method and date.');
      if (!confirmed) throw new Error('Confirm the document details before issuing.');
      const documentPayment = documentKind === 'advance' ? payment : { method: '', reference: '', date: '' };
      await issueSavedInvoice(selected.id, documentKind, value, documentPayment);
    });
  };
  const update = (key: keyof InvoiceOrderDetails, value: string) => setDetails(current => ({ ...current, [key]: value }));
  const toggle = () => {
    if (!open) { setLoading(true); setError(''); }
    setOpen(current => !current);
  };
  const refreshButton = <button type="button" className={button} disabled={busy || loading}
    aria-label="Refresh invoice history" onClick={() => void run(async () => {
      await refresh(); setMessage('Invoice history refreshed. Check it before retrying an uncertain issue.');
    })}>Refresh</button>;

  return <section aria-label={onlineOrder ? `Invoice for ${onlineOrder.reference}` : 'Offline invoices'}
    className={onlineOrder ? 'mt-4 rounded-xl border border-mustard/40 bg-white p-4'
      : 'mb-8 rounded-2xl border border-mustard/40 bg-white p-5 shadow-sm'}>
    {onlineOrder ? <div className="flex flex-wrap items-center justify-between gap-2">
      <button type="button" className={button} aria-expanded={open} aria-controls={contentId} onClick={toggle}>
        {final ? 'View invoice' : 'Generate invoice'}
      </button>
      {open && refreshButton}
    </div> : <OrdersPanelHeader title="Offline invoices"
      description="Create offline orders, record advance receipts and download invoices."
      expanded={open} controls={contentId} onToggle={toggle} actions={open ? refreshButton : undefined} />}
    {open && <div id={contentId} className="mt-4 space-y-6">
      <p className="text-sm">Non-GST documents only. Invoice orders do not update inventory, payments, or the sales ledger.
        Issued documents and order details cannot be edited; verify them before issuing.
        {!onlineOrder && ' Record all received offline payments as advance receipts before issuing the final invoice; no further receipts can be added afterward.'}</p>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-700">{error}</p>}
      {message && <p role="status" className="rounded-lg bg-green-50 p-3">{message}</p>}
      {loading ? <p role="status">Loading invoice details...</p> : <>
      <details open={!seller.name || !seller.address || undefined}>
        <summary className="cursor-pointer font-semibold">Seller details</summary>
        <form className="mt-3 space-y-3" onSubmit={event => {
          event.preventDefault();
          void run(async () => { await saveInvoiceSeller(seller); setMessage('Seller details saved for future documents.'); });
        }}>
          <label className="block">Seller name<input className={input} required maxLength={150} value={seller.name}
            onChange={event => setSeller({ ...seller, name: event.target.value })} /></label>
          <label className="block">Seller address<textarea className={input} required maxLength={1000} value={seller.address}
            onChange={event => setSeller({ ...seller, address: event.target.value })} /></label>
          <button className={button} disabled={busy}>Save seller details</button>
        </form>
      </details>
      {(!onlineOrder || !selected) && <details open={Boolean(onlineOrder) || undefined}>
        <summary className="cursor-pointer font-semibold">{onlineOrder ? `Invoice details for ${onlineOrder.reference}` : 'Create offline invoice order'}</summary>
        <form onSubmit={saveOrder} className="mt-3 space-y-3">
          {onlineOrder && <p className="text-sm">Order items and prices are from this paid online order. Billing defaults to the delivery address; correct it if needed.</p>}
          <label className="block">Order reference<input className={input} maxLength={150} value={details.reference} readOnly={Boolean(onlineOrder)}
            onChange={event => update('reference', event.target.value)} /></label>
          <label className="block">Order date<input className={input} type="date" required value={details.orderDate}
            readOnly={Boolean(onlineOrder)} onChange={event => update('orderDate', event.target.value)} /></label>
          <label className="block">Customer name<input className={input} required maxLength={150} value={details.customerName}
            onChange={event => update('customerName', event.target.value)} /></label>
          <label className="block">Billing address<textarea className={input} required maxLength={1000} value={details.billingAddress}
            onChange={event => update('billingAddress', event.target.value)} /></label>
          <label className="block">Shipping address<textarea className={input} required maxLength={1000} value={details.shippingAddress}
            onChange={event => update('shippingAddress', event.target.value)} /></label>
          {onlineOrder ? <ul>{details.items.map((item, index) => <li key={index}>{item.description} · {item.quantity} × {formatINRExact(item.unitPaise / 100)}</li>)}</ul>
            : <div className="space-y-3">
              {lines.map((line, index) => {
                const product = products.find(item => item.id === line.productId);
                return <fieldset key={index} className="rounded-xl border p-3">
                  <legend>Product {index + 1}</legend>
                  <label className="block">Product<select className={input} required value={line.productId}
                    onChange={event => changeProduct(index, event.target.value)}><option value="">Select product</option>
                    {products.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
                  {product && product.variants.length > 0 && <label className="block">Variant<select className={input} value={line.variantId}
                    onChange={event => changeProduct(index, line.productId, event.target.value)}><option value="">No variant</option>
                    {product.variants.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
                  <label className="block">Quantity<input className={input} type="number" min="1" max="100000" step="1" required
                    value={line.quantity} onChange={event => updateLine(index, { quantity: event.target.value })} /></label>
                  <label className="block">Unit price (₹)<input className={input} type="number" min="0.01" step="0.01" required
                    value={line.price} onChange={event => updateLine(index, { price: event.target.value })} /></label>
                  <button type="button" className="mt-2 min-h-11 text-red-700 underline" onClick={() => setLines(current => current.filter((_, i) => i !== index))}>Remove product {index + 1}</button>
                </fieldset>;
              })}
              <button type="button" className={button} onClick={() => setLines(current => [...current, { productId: '', variantId: '', quantity: '1', price: '' }])}>Add product</button>
            </div>}
          <label className="block">Shipping charged (₹)<input className={input} type="number" min="0" step="0.01" required
            readOnly={Boolean(onlineOrder)} value={shipping} onChange={event => setShipping(event.target.value)} /></label>
          <label className="block">Discount (₹)<input className={input} type="number" min="0" step="0.01" required
            readOnly={Boolean(onlineOrder)} value={discount} onChange={event => setDiscount(event.target.value)} /></label>
          {onlineOrder && <>
            <p className="text-sm">Issuing is permanent. Confirm seller, customer, products and payment details before continuing.</p>
            <label className="flex items-center gap-2"><input type="checkbox" required checked={confirmed}
              onChange={event => setConfirmed(event.target.checked)} /> I have checked the document details.</label>
          </>}
          <button className={button} disabled={busy}>{onlineOrder ? 'Issue invoice' : 'Save invoice order'}</button>
        </form>
      </details>}
      <div>
        {!onlineOrder && <label className="block font-semibold">Saved invoice order<select className={input} value={selectedId} onChange={event => {
          setSelectedId(event.target.value); setKind('advance'); setAmount(''); setPayment(emptyPayment()); setConfirmed(false);
        }}><option value="">Select an invoice order</option>
          {scopedOrders.map(order => <option key={order.id} value={order.id}>{order.details.reference || order.id} · {order.details.customerName} · {formatINRExact(order.total_paise / 100)}</option>)}
        </select></label>}
        {selected && <div className="mt-3 space-y-3">
          <p>Order total: {formatINRExact(selected.total_paise / 100)} · Advance received: {formatINRExact(advance / 100)}
            {' '}· {selected.online_order_id ? 'Online payment received' : `Remaining: ${formatINRExact((selected.total_paise - advance) / 100)}`}</p>
          <ul className="text-sm">{selected.details.items.map((item, index) =>
            <li key={index}>{item.description} · {item.quantity} × {formatINRExact(item.unitPaise / 100)}</li>)}</ul>
          <div className="whitespace-pre-line text-sm">
            <p>Seller: {seller.name || 'Not set'} · {seller.address || 'Not set'}</p>
            <p>Customer: {selected.details.customerName}</p>
            <p>Billing: {selected.details.billingAddress}</p>
            <p>Shipping: {selected.details.shippingAddress}</p>
            <p>Order date: {selected.details.orderDate} · Shipping charged: {formatINRExact(selected.details.shippingPaise / 100)}
              {' '}· Discount: {formatINRExact(selected.details.discountPaise / 100)}</p>
          </div>
          {!final && <form className="space-y-3" onSubmit={submitInvoice}>
            {!onlineOrder && <label className="block">Document type<select className={input} value={selected.online_order_id ? 'final' : kind}
              onChange={event => { setKind(event.target.value === 'final' ? 'final' : 'advance'); setConfirmed(false); }}>
              {!selected.online_order_id && <option value="advance">Advance payment receipt</option>}
              <option value="final">Final invoice</option>
            </select></label>}
            {!selected.online_order_id && kind === 'advance' && <>
              <label className="block">Advance received (₹)<input className={input} type="number" min="0.01" step="0.01" required
                value={amount} onChange={event => setAmount(event.target.value)} /></label>
              <label className="block">Payment method<input className={input} required maxLength={150} value={payment.method}
                onChange={event => setPayment({ ...payment, method: event.target.value })} /></label>
              <label className="block">Payment date<input className={input} type="date" required value={payment.date}
                onChange={event => setPayment({ ...payment, date: event.target.value })} /></label>
              <label className="block">Payment reference (optional)<input className={input} maxLength={150} value={payment.reference}
                onChange={event => setPayment({ ...payment, reference: event.target.value })} /></label>
            </>}
            <p className="text-sm">Issuing is permanent. Confirm seller, customer, products and payment details before continuing.</p>
            <label className="flex items-center gap-2"><input type="checkbox" required checked={confirmed}
              onChange={event => setConfirmed(event.target.checked)} /> I have checked the document details.</label>
            <button className={button} disabled={busy}>{onlineOrder ? 'Issue invoice' : 'Issue document'}</button>
          </form>}
          {final && <p className="text-sm">{onlineOrder ? 'Invoice issued. Download it below.' : 'Final invoice issued. No further advance receipts can be added.'}</p>}
          <h3 className="font-semibold">Invoice history</h3>
          {selectedInvoices.length === 0 && <p>No documents issued yet.</p>}
          <ul className="space-y-2">{selectedInvoices.map(invoice => <li key={invoice.id} className="flex flex-wrap items-center gap-3">
            <span>LUV-{invoice.number} · {invoice.kind === 'advance' ? 'Advance receipt' : 'Final invoice'} · {new Date(invoice.created_at).toLocaleDateString('en-IN')}</span>
            <button type="button" className={button} disabled={busy} onClick={() => void run(() => downloadInvoice(invoice, selected, invoices))}>Download PDF</button>
          </li>)}</ul>
        </div>}
      </div>
      </>}
    </div>}
  </section>;
}
