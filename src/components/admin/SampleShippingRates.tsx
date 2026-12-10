import { useState } from 'react';
import { compareSampleShippingRates, type SampleRateResult, type ShippingQuote } from '../../services/orderShipping';
import { fetchManagedProducts, type ManagedProduct } from '../../services/products';
import { formatINRExact } from '../../utils/currency';
import { getVariantPrice } from '../../utils/productPrice';
import { packagingSuggestion } from './packagingSuggestions';

type SampleProduct = ManagedProduct;
type SampleItem = { product: SampleProduct; variantId: string; quantity: string };
export type SampleBookingDetails = {
  originPincode: string; destinationPincode: string;
  parcel: { weight: string; length: string; breadth: string; height: string };
  items: { name: string; sku: string; quantity: string; unitPrice: string; gstPercent: string }[];
};

function itemPrice(item: SampleItem) {
  const variant = item.product.variants.find(candidate => candidate.id === item.variantId);
  return getVariantPrice(item.product,variant);
}

function invoiceValue(items: SampleItem[]): string {
  if (!items.length) return '';
  let totalPaise = 0;
  for (const item of items) {
    const price = itemPrice(item);
    const quantity = Number(item.quantity);
    if (!/^[1-9]\d*$/.test(item.quantity) || !Number.isSafeInteger(quantity)
      || price === null || !Number.isFinite(price) || price <= 0) return '';
    const pricePaise = Math.round(price * 100);
    totalPaise += pricePaise * quantity;
    if (!Number.isSafeInteger(pricePaise) || !Number.isSafeInteger(totalPaise)) return '';
  }
  return String(totalPaise / 100);
}

function priceHighlight(charge: number, sortedCharges: number[]) {
  const rank = sortedCharges.indexOf(charge);
  if (rank === 0) return { label: 'Lowest rate', className: 'border-emerald-300 bg-emerald-50 text-emerald-900' };
  if (rank === sortedCharges.length - 1) return { label: 'Highest rate', className: 'border-rose-300 bg-rose-50 text-rose-900' };
  return { label: 'Mid-range', className: 'border-amber-300 bg-amber-50 text-amber-900' };
}

export default function SampleShippingRates({ onBook,onBookOrder }: {
  onBook?: (provider: SampleRateResult['provider'],quote: ShippingQuote,details: SampleBookingDetails) => void;
  onBookOrder?: (provider: SampleRateResult['provider'],quote: ShippingQuote) => void;
}) {
  const [values,setValues] = useState({ originPincode: '',pincode: '',invoiceValue: '',dtdcMode: 'AIR' as 'AIR' | 'SURFACE',
    weight: '',length: '',breadth: '',height: '' });
  const [products,setProducts] = useState<SampleProduct[] | null>(null);
  const [loadingProducts,setLoadingProducts] = useState(false);
  const [productError,setProductError] = useState('');
  const [productId,setProductId] = useState('');
  const [items,setItems] = useState<SampleItem[]>([]);
  const [suggestedWeight,setSuggestedWeight] = useState(false);
  const [weightConfirmed,setWeightConfirmed] = useState(false);
  const [results,setResults] = useState<SampleRateResult[] | null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const sortedCharges = [...new Set((results ?? []).flatMap(result =>
    result.error ? [] : result.quotes.map(quote => quote.charge)))].sort((a,b) => a-b);
  const validItems = items.every(item => /^[1-9]\d*$/.test(item.quantity) && Number.isSafeInteger(Number(item.quantity)));
  const suggestion = validItems ? packagingSuggestion(items.map(item => ({
    productName: item.product.name,quantity: Number(item.quantity),
  }))) : null;
  async function loadProducts() {
    setLoadingProducts(true); setProductError('');
    try { setProducts(await fetchManagedProducts()); }
    catch (failure) { setProductError(failure instanceof Error ? failure.message : 'Unable to load products.'); }
    finally { setLoadingProducts(false); }
  }
  function updateItems(next: SampleItem[],updateParcel = true) {
    const dimensions = packagingSuggestion(next.map(item => ({ productName: item.product.name,quantity: Number(item.quantity) })));
    setItems(next);
    setValues(current => ({ ...current,invoiceValue: invoiceValue(next),...(updateParcel ? {
      weight: dimensions ? '0.5' : '',length: dimensions ? String(dimensions.length) : '',
      breadth: dimensions ? String(dimensions.breadth) : '',height: dimensions?.height ? String(dimensions.height) : '',
    } : {}) }));
    if (updateParcel) { setSuggestedWeight(Boolean(dimensions)); setWeightConfirmed(false); }
    setResults(null); setError('');
  }
  async function compare() {
    setBusy(true); setError(''); setResults(null);
    try {
      setResults(await compareSampleShippingRates(values.pincode,{ weight: Number(values.weight),length: Number(values.length),
        breadth: Number(values.breadth),height: Number(values.height) },Number(values.invoiceValue),values.dtdcMode,values.originPincode));
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Unable to compare rates.'); }
    finally { setBusy(false); }
  }
  return <details aria-label="Shipping rate comparison" className="rounded-xl border border-cocoa/20 bg-white p-3"
    onToggle={event => { if (event.currentTarget.open && !products && !loadingProducts && !productError) void loadProducts(); }}>
    <summary className="cursor-pointer font-semibold">Compare sample shipping rates</summary>
    <p className="mt-2 text-xs">Compare prepaid estimates for a sample parcel. No order, shipment or pickup is created; actual charges can change. Transit times are estimates after courier pickup.</p>
    <p className="mt-1 text-xs">Shadowfax estimates use actual weight only; its rate API does not accept parcel dimensions. Confirm final charges with Shadowfax.</p>
    <form className="mt-3" onSubmit={event => { event.preventDefault(); void compare(); }}>
      <fieldset disabled={busy} className="mb-3">
        <label className="block text-sm">Sample product
          <select value={productId} disabled={loadingProducts || !products?.length}
            className="mt-1 block min-h-11 w-full rounded-lg border border-cocoa/25 bg-white p-2"
            onChange={event => setProductId(event.target.value)}>
            <option value="">{loadingProducts ? 'Loading products...' : 'Select a product (optional)'}</option>
            {products?.filter(product => !items.some(item => item.product.id === product.id)).map(product =>
              <option key={product.id} value={product.id}>{product.name}</option>)}
          </select>
        </label>
        <button type="button" disabled={!productId} className="mt-2 min-h-11 rounded-full border border-cocoa/25 px-4 py-2 text-sm font-semibold disabled:opacity-50"
          onClick={() => {
            const product = products?.find(candidate => candidate.id === productId);
            if (product) { updateItems([...items,{ product,variantId: product.variants[0]?.id ?? '',quantity: '1' }]); setProductId(''); }
          }}>Add product</button>
        {productError && <p role="alert" className="mt-2 text-sm text-red-700">{productError}{' '}
          <button type="button" className="underline" onClick={() => void loadProducts()}>Retry</button></p>}
        {products && !products.length && <p className="mt-2 text-sm">No products available. Enter parcel details manually.</p>}
        {items.map(item => <div key={item.product.id} className="mt-2 grid gap-3 rounded-xl border border-cocoa/15 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          <span className="min-w-0 break-words text-sm font-semibold">{item.product.name}</span>
          <div className="flex flex-wrap items-end gap-2">
          {item.product.variants.length > 1 && <label className="min-w-0 flex-1 text-sm">Option
            <select aria-label={`Option for ${item.product.name}`} value={item.variantId} className="mt-1 block min-h-11 w-full rounded-lg border border-cocoa/25 bg-white p-2"
              onChange={event => updateItems(items.map(current => current.product.id === item.product.id
                ? { ...current,variantId: event.target.value } : current),false)}>
              {item.product.variants.map(variant => <option key={variant.id} value={variant.id}>{variant.name}</option>)}
            </select>
          </label>}
          <label className="text-sm">Quantity
            <input aria-label={`Quantity for ${item.product.name}`} type="number" min="1" step="1" required value={item.quantity}
              className="mt-1 block min-h-11 w-24 rounded-lg border border-cocoa/25 p-2"
              onChange={event => updateItems(items.map(current => current.product.id === item.product.id
                ? { ...current,quantity: event.target.value } : current))} />
          </label>
          <button type="button" aria-label={`Remove ${item.product.name}`} className="min-h-11 rounded-full border border-cocoa/25 px-4 text-sm"
            onClick={() => updateItems(items.filter(current => current.product.id !== item.product.id))}>Remove</button>
          </div>
        </div>)}
      </fieldset>
      {items.length > 0 && <p className="mt-2 text-xs text-cocoa/70">
        {!validItems ? 'Enter a valid quantity for each product to calculate the invoice value.'
          : !invoiceValue(items) ? 'Unable to calculate the invoice value from these prices and quantities; enter it manually.'
            : 'Invoice value is calculated from selected product options and quantities. You can adjust it; changing items recalculates it.'}
      </p>}
      <fieldset disabled={busy} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="text-sm">Origin pincode<input required pattern="[1-9][0-9]{5}" inputMode="numeric"
          value={values.originPincode} className="mt-1 block min-h-11 w-full rounded-lg border border-cocoa/25 p-2"
          onChange={event => { setValues(current => ({ ...current,originPincode: event.target.value })); setResults(null); }} /></label>
        <label className="text-sm">Delivery pincode<input required pattern="[1-9][0-9]{5}" inputMode="numeric"
          value={values.pincode} className="mt-1 block min-h-11 w-full rounded-lg border border-cocoa/25 p-2"
          onChange={event => { setValues(current => ({ ...current,pincode: event.target.value })); setResults(null); }} /></label>
        <label className="text-sm">Declared invoice value (₹)<input required type="number" min="0.01" step="0.01"
          value={values.invoiceValue} className="mt-1 block min-h-11 w-full rounded-lg border border-cocoa/25 p-2"
          onChange={event => { setValues(current => ({ ...current,invoiceValue: event.target.value })); setResults(null); }} /></label>
        <label className="text-sm">DTDC transport mode<select value={values.dtdcMode}
          className="mt-1 block min-h-11 w-full rounded-lg border border-cocoa/25 bg-white p-2"
          onChange={event => { setValues(current => ({ ...current,dtdcMode: event.target.value as 'AIR' | 'SURFACE' })); setResults(null); }}>
          <option value="AIR">Air</option><option value="SURFACE">Surface</option>
        </select></label>
        {([['weight','Packed weight (kg)'],['length','Length (cm)'],['breadth','Width (cm)'],['height','Height (cm)']] as const).map(([key,label]) =>
          <label key={key} className="text-sm">{label}<input required type="number" min={key === 'weight' ? 0.001 : 0.5}
            max={key === 'weight' ? 50 : 200} step="0.001" value={values[key]}
            list={key === 'weight' ? 'sample-shipping-weights' : undefined}
            className="mt-1 block min-h-11 w-full rounded-lg border border-cocoa/25 p-2"
            onChange={event => { setValues(current => ({ ...current,[key]: event.target.value }));
              if (key === 'weight') { setSuggestedWeight(false); setWeightConfirmed(false); }
              setResults(null); }} /></label>)}
      </fieldset>
      <p className="mt-2 text-xs text-cocoa/70">Estimates use the entered origin pincode. Before booking, select a matching pickup address permitted by the courier; check fresh rates for the saved draft. Online orders use their configured pickup origin and are quoted again.</p>
      <datalist id="sample-shipping-weights"><option value="0.5" /><option value="1" /><option value="1.5" /><option value="2" /></datalist>
      {items.length > 0 && <p className="mt-2 text-xs text-cocoa/70">
        {suggestion ? 'Suggested outer-box dimensions use the largest listed dimension on each side plus 2 cm.'
          : 'No complete packaging suggestion is available for these products; enter the measured packed dimensions manually.'}
        {suggestion && !suggestion.height ? ' A product has only a pouch or sleeve size in the guide; enter the packed height.' : ''}
        {' '}Multiple items may need a larger box. Changing products or quantities resets the parcel fields. Measure the final packed parcel and weight for a reliable estimate.
      </p>}
      {suggestedWeight && <label className="mt-2 flex items-start gap-2 text-sm">
        <input type="checkbox" checked={weightConfirmed} disabled={busy} onChange={event => setWeightConfirmed(event.target.checked)} />
        0.5 kg is a starting guess, not a product weight. I verified the actual packed weight.
      </label>}
      <button type="submit" disabled={busy || !validItems || (suggestedWeight && !weightConfirmed)} className="mt-3 min-h-11 rounded-full border border-cocoa/25 px-4 py-2 text-sm font-semibold disabled:opacity-50">
        {busy ? 'Comparing...' : 'Compare rates'}</button>
    </form>
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    {sortedCharges.length > 1 && <p className="mt-3 text-xs text-cocoa/70">
      Price colors compare all available courier rates: green is lowest, amber is mid-range and red is highest.
    </p>}
    {results?.map(result => <div key={result.provider} className="mt-3 text-sm">
      <p className="font-semibold">{result.provider === 'shiprocket' ? 'Shiprocket'
        : result.provider === 'delhivery' ? 'Delhivery' : result.provider === 'shadowfax' ? 'Shadowfax' : 'DTDC'}</p>
      {result.error ? <p role="alert" className="text-red-700">Rates unavailable: {result.error}</p>
        : result.quotes.length ? <ul className="space-y-2">{result.quotes.map(quote => {
          const highlight = priceHighlight(quote.charge,sortedCharges);
          return <li key={quote.id} className={`flex flex-wrap items-center gap-2 rounded-lg border px-2 py-2 ${highlight.className}`}>
          <span className="font-semibold">{quote.name}: {formatINRExact(quote.charge)}</span>
          <span className="rounded-full border border-current px-2 py-1 text-xs font-semibold">{highlight.label}</span>
          <span>{quote.days ? `${quote.days} days` : 'Transit estimate unavailable'}</span>
          {quote.recommended ? ' · Shiprocket recommended' : ''}
          {onBook && <button type="button" className="ml-2 min-h-11 rounded-full border border-cocoa/25 px-4 text-sm font-semibold"
            aria-label={`Book ${quote.name} via ${result.provider}`}
            onClick={() => onBook(result.provider,quote,{
              originPincode: values.originPincode,destinationPincode: values.pincode,
              parcel: { weight: values.weight,length: values.length,breadth: values.breadth,height: values.height },
              items: items.map(item => {
                const variant = item.product.variants.find(candidate => candidate.id === item.variantId);
                const price = itemPrice(item);
                return { name: item.product.variants.length > 1 && variant ? `${item.product.name} (${variant.name})` : item.product.name,
                  sku: item.product.sku ?? '',quantity: item.quantity,unitPrice: price === null ? '' : String(price),
                  gstPercent: item.product.gstPercent == null ? '' : String(item.product.gstPercent) };
              }),
            })}>Book now</button>}
          {onBookOrder && <button type="button" className="ml-2 min-h-11 rounded-full border border-cocoa/25 px-4 text-sm"
            aria-label={`Book ${quote.name} for online order via ${result.provider}`}
            onClick={() => onBookOrder(result.provider,quote)}>Book for online order</button>}
        </li>;
        })}</ul> : <p>No available couriers for this parcel and pincode.</p>}
    </div>)}
  </details>;
}
