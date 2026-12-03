import { useEffect, useState, type FormEvent } from 'react';
import { fetchManagedProducts, type ManagedProduct } from '../../services/products';
import { fetchHamperDrafts, isHamperPricing, saveHamperDraft, type HamperDraft, type HamperItem, type HamperPricing } from '../../services/hamperDrafts';
import { formatINR } from '../../utils/currency';
import { getProductImageUrl } from '../../utils/productImageUrl';
import { getVariantPrice } from '../../utils/productPrice';
import { calculateHamperMargin, DEFAULT_HAMPER_PRICING, productCosts } from './hamperPricing';
import { DEFAULT_PRICE_DISCOVERY_DEFAULTS } from './priceDiscovery';

type PricingForm = { [K in keyof HamperPricing]: string };
const pricingFields: { key: keyof HamperPricing; label: string; optional?: boolean }[] = [
  { key: 'labourCost', label: 'Total labour cost (₹)', optional: true },
  { key: 'materialCost', label: 'Total material cost (₹)', optional: true },
  { key: 'packagingCost', label: 'Packaging cost (₹)', optional: true },
  { key: 'shippingCost', label: 'Shipping cost (₹)' },
  { key: 'gstPercent', label: 'GST (%)' },
  { key: 'gatewayFeePercent', label: 'Payment gateway fee (%)' },
  { key: 'gatewayFeeGstPercent', label: 'GST on gateway fee (%)' },
  { key: 'marketingPercent', label: 'Marketing (%)' },
  { key: 'returnsReservePercent', label: 'Returns reserve (%)' },
  { key: 'overheadPercent', label: 'Overheads (%)' },
];
const pricingToForm = (pricing: HamperPricing): PricingForm => ({
  labourCost: pricing.labourCost?.toString() ?? '', materialCost: pricing.materialCost?.toString() ?? '',
  packagingCost: pricing.packagingCost?.toString() ?? '', shippingCost: String(pricing.shippingCost),
  gstPercent: String(pricing.gstPercent), gatewayFeePercent: String(pricing.gatewayFeePercent),
  gatewayFeeGstPercent: String(pricing.gatewayFeeGstPercent), marketingPercent: String(pricing.marketingPercent),
  returnsReservePercent: String(pricing.returnsReservePercent), overheadPercent: String(pricing.overheadPercent),
});
const parsePricing = (form: PricingForm): HamperPricing | null => {
  const number = (key: keyof PricingForm) => form[key].trim() ? Number(form[key]) : null;
  const pricing = {
    labourCost: number('labourCost'), materialCost: number('materialCost'), packagingCost: number('packagingCost'),
    shippingCost: number('shippingCost'), gstPercent: number('gstPercent'),
    gatewayFeePercent: number('gatewayFeePercent'), gatewayFeeGstPercent: number('gatewayFeeGstPercent'),
    marketingPercent: number('marketingPercent'), returnsReservePercent: number('returnsReservePercent'),
    overheadPercent: number('overheadPercent'),
  };
  return isHamperPricing(pricing) ? pricing : null;
};

type Form = {
  id: string | null;
  revision: number | null;
  name: string;
  description: string;
  packagingLabel: string;
  packagingPrice: string;
  discountPercent: string;
  items: HamperItem[];
  pricing: PricingForm;
};

const blankForm = (): Form => ({
  id: null, revision: null, name: '', description: '', packagingLabel: '',
  packagingPrice: '0', discountPercent: '0', items: [], pricing: pricingToForm(DEFAULT_HAMPER_PRICING),
});
const toForm = (draft: HamperDraft): Form => ({
  ...draft, packagingPrice: String(draft.packagingPrice), discountPercent: String(draft.discountPercent), pricing: pricingToForm(draft.pricing),
});
const fieldClass = 'mt-1 min-h-11 w-full rounded-xl border border-cocoa/25 bg-white px-3 py-2';
const wholeNumber = (value: string, max: number) => /^\d+$/.test(value) && Number(value) <= max;

function HamperThumbnail({ image }: { image: string }) {
  return image
    ? <img src={getProductImageUrl(image, 160)} alt="" loading="lazy" className="h-14 w-14 shrink-0 rounded-lg object-cover" />
    : <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-cream text-center text-xs text-cocoa/70">No photo</span>;
}

export default function HamperDraftManager() {
  const [drafts, setDrafts] = useState<HamperDraft[]>([]);
  const [products, setProducts] = useState<ManagedProduct[]>([]);
  const [form, setForm] = useState<Form>(blankForm);
  const [baseline, setBaseline] = useState<Form>(blankForm);
  const [variantId, setVariantId] = useState('');
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const dirty = JSON.stringify(form) !== JSON.stringify(baseline);
  const options = products.flatMap(product => product.variants.map(variant => ({ product, variant })));
  const selectedOption = options.find(option => option.variant.id === variantId);
  const lines = form.items.map(item => {
    const option = options.find(value => value.variant.id === item.variantId);
    return { item, option, price: option ? getVariantPrice(option.product, option.variant) : null };
  });
  const pricingComplete = lines.length > 0 && wholeNumber(form.packagingPrice, 1000000)
    && wholeNumber(form.discountPercent, 100)
    && lines.every(({ item, price }) => Number.isInteger(item.quantity) && item.quantity >= 1 && item.quantity <= 99
      && price !== null && Number.isSafeInteger(price) && price > 0);
  const subtotal = lines.reduce((sum, { item, price }) => sum + (price ?? 0) * item.quantity, 0);
  const discount = Math.floor(subtotal * Number(form.discountPercent) / 100);
  const total = subtotal - discount + Number(form.packagingPrice);
  const pricing = parsePricing(form.pricing);
  const costs = lines.length ? productCosts(lines.map(({ item, option }) => ({ product: option?.product, quantity: item.quantity }))) : null;
  const margin = pricingComplete && pricing ? calculateHamperMargin(total, pricing, costs) : null;

  useEffect(() => {
    let active = true;
    void Promise.all([fetchHamperDrafts(), fetchManagedProducts()]).then(([saved, catalogue]) => {
      if (active) { setDrafts(saved); setProducts(catalogue); setError(''); setLoaded(true); setLoading(false); }
    }, failure => {
      if (active) { setError(failure instanceof Error ? failure.message : 'Unable to load hamper drafts.'); setLoading(false); }
    });
    return () => { active = false; };
  }, [reloadKey]);

  const selectDraft = (id: string) => {
    if (dirty && !window.confirm('Discard unsaved hamper changes?')) return;
    const selected = drafts.find(draft => draft.id === id);
    const next = selected ? toForm(selected) : blankForm();
    setForm(next); setBaseline(next); setVariantId(''); setError(''); setMessage('');
  };
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form.name.trim() || !wholeNumber(form.packagingPrice, 1000000) || !wholeNumber(form.discountPercent, 100) || !pricing
      || form.items.some(item => !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99)) {
      setError('Enter a name, valid prices, discounts and margin inputs, and item quantities from 1 to 99.');
      return;
    }
    setBusy(true); setError(''); setMessage('');
    try {
      const saved = await saveHamperDraft({
        ...form, packagingPrice: Number(form.packagingPrice), discountPercent: Number(form.discountPercent), pricing,
      });
      setDrafts(current => [saved, ...current.filter(draft => draft.id !== saved.id)]);
      const next = toForm(saved);
      setForm(next); setBaseline(next); setMessage('Draft saved. It is not visible to customers.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to save hamper draft.');
    } finally { setBusy(false); }
  };

  return <section aria-label="Hamper drafts" className="rounded-2xl bg-white p-4 text-cocoa shadow-sm sm:p-5">
    <h2 className="font-heading text-2xl font-bold">Hamper drafts</h2>
    <p className="mt-1 text-sm text-cocoa/75">Prepare ready-made hamper ideas here. Drafts are private: customer ordering, final pricing and stock reservation are not available yet.</p>
    {loading && <p className="mt-4">Loading hamper drafts…</p>}
    {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    {!loading && !loaded && <button type="button" className="mt-3 min-h-11 rounded-xl border border-cocoa/30 px-4 font-semibold"
      onClick={() => { setError(''); setLoading(true); setReloadKey(value => value + 1); }}>Retry loading</button>}
    {loaded && <>
      <label className="mt-4 block text-sm font-semibold">Choose a draft
        <select className={fieldClass} value={form.id ?? ''} disabled={busy} onChange={event => selectDraft(event.target.value)}>
          <option value="">New hamper draft</option>
          {drafts.map(draft => <option key={draft.id} value={draft.id}>{draft.name}</option>)}
        </select>
      </label>
      <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={event => void save(event)}>
        <label className="text-sm font-semibold sm:col-span-2">Hamper name
          <input required maxLength={100} className={fieldClass} value={form.name} disabled={busy}
            onChange={event => setForm({ ...form, name: event.target.value })} />
        </label>
        <label className="text-sm font-semibold sm:col-span-2">Description
          <textarea maxLength={600} rows={3} className={fieldClass} value={form.description} disabled={busy}
            onChange={event => setForm({ ...form, description: event.target.value })} />
        </label>
        <label className="text-sm font-semibold">Packaging
          <input maxLength={80} className={fieldClass} placeholder="e.g. gift box" value={form.packagingLabel} disabled={busy}
            onChange={event => setForm({ ...form, packagingLabel: event.target.value })} />
        </label>
        <label className="text-sm font-semibold">Packaging price (₹)
          <input type="number" min="0" max="1000000" step="1" required className={fieldClass} value={form.packagingPrice} disabled={busy}
            onChange={event => setForm({ ...form, packagingPrice: event.target.value })} />
        </label>
        <label className="text-sm font-semibold">Item discount (%)
          <input type="number" min="0" max="100" step="1" required className={fieldClass} value={form.discountPercent} disabled={busy}
            onChange={event => setForm({ ...form, discountPercent: event.target.value })} />
        </label>
        <div className="sm:col-span-2">
          <label className="block text-sm font-semibold">Add a product variant
            <select className={fieldClass} value={variantId} disabled={busy} onChange={event => setVariantId(event.target.value)}>
              <option value="">Select a variant</option>
              {options.filter(option => !form.items.some(item => item.variantId === option.variant.id)).map(({ product, variant }) =>
                <option key={variant.id} value={variant.id}>{product.name} — {variant.name}{!product.published || !variant.inStock ? ' (unavailable)' : ''}</option>)}
            </select>
          </label>
          {selectedOption && <div className="mt-2 flex items-center gap-3">
            <HamperThumbnail image={selectedOption.variant.image || selectedOption.product.image} />
            <span className="text-sm font-semibold">{selectedOption.product.name} — {selectedOption.variant.name}</span>
          </div>}
          <button type="button" disabled={!variantId || busy || form.items.length >= 50} className="mt-2 min-h-11 rounded-xl border border-cocoa/30 px-4 font-semibold disabled:opacity-40"
            onClick={() => { setForm({ ...form, items: [...form.items, { variantId, quantity: 1 }] }); setVariantId(''); }}>Add variant</button>
        </div>
        {lines.map(({ item, option: found, price }) => {
          const label = found ? `${found.product.name} — ${found.variant.name}` : 'Removed variant';
          return <div key={item.variantId} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3 rounded-xl border border-cocoa/15 p-3 sm:col-span-2 sm:grid-cols-[minmax(0,1fr)_6rem_auto] sm:items-center">
            <div className="col-span-2 flex min-w-0 items-start gap-3 sm:col-span-1">
              <HamperThumbnail image={found ? found.variant.image || found.product.image : ''} />
              <div className="min-w-0 break-words"><p className="font-semibold">{label}</p>
                {price !== null && Number.isSafeInteger(price) && price > 0
                  ? <p className="text-sm text-cocoa/70">{formatINR(price)} each</p>
                  : <p className="text-sm text-amber-800">Price unavailable.</p>}
                {(!found || !found.product.published || !found.variant.inStock) && <p className="text-sm text-amber-800">Unavailable in the catalogue; review before launch.</p>}
              </div>
            </div>
            <label className="w-24 max-w-full text-sm font-semibold">Quantity
              <input type="number" min="1" max="99" step="1" required aria-label={`Quantity for ${label}`} className={fieldClass} value={item.quantity} disabled={busy}
                onChange={event => setForm({ ...form, items: form.items.map(value => value.variantId === item.variantId ? { ...value, quantity: Number(event.target.value) } : value) })} />
            </label>
            <button type="button" disabled={busy} aria-label={`Remove ${label}`} className="min-h-11 px-2 text-sm font-semibold underline"
              onClick={() => setForm({ ...form, items: form.items.filter(value => value.variantId !== item.variantId) })}>Remove</button>
          </div>;
        })}
        <section aria-label="Hamper price estimate" className="rounded-xl bg-cream/70 p-4 sm:col-span-2">
          <h3 className="font-semibold">Price estimate</h3>
          {pricingComplete ? <>
            <dl className="mt-2 space-y-1 text-sm">
              <div className="flex justify-between gap-3"><dt>Items</dt><dd>{formatINR(subtotal)}</dd></div>
              {Number(form.discountPercent) > 0 && <div className="flex justify-between gap-3">
                <dt>Hamper discount ({form.discountPercent}%)</dt><dd>−{formatINR(discount)}</dd>
              </div>}
              <div className="flex justify-between gap-3"><dt>Packaging</dt><dd>{formatINR(Number(form.packagingPrice))}</dd></div>
              <div className="flex justify-between gap-3 border-t border-cocoa/15 pt-2 font-bold">
                <dt>Estimated total</dt><dd>{formatINR(total)}</dd>
              </div>
            </dl>
            <p className="mt-2 text-xs text-cocoa/70">Excludes delivery. Based on catalogue prices loaded when this screen opened; refresh for current prices. The discount applies to items and is rounded down to whole rupees. This is not a checkout quote.</p>
          </> : <p className="mt-2 text-sm text-cocoa/70">
            {lines.length === 0 ? 'Add a variant to see an estimate.' : 'Enter valid quantities, discount and packaging price, and set a price for every selected variant.'}
          </p>}
        </section>
        <section aria-label="Hamper profit estimate" className="rounded-xl border border-cocoa/15 p-4 sm:col-span-2">
          <h3 className="font-semibold">Estimated profit margin</h3>
          <p className="mt-1 text-xs text-cocoa/70">Adjust the assumptions for this hamper. Labour and materials use saved product price-discovery costs unless overridden. Packaging cost is separate from the packaging price charged.</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {pricingFields.map(({ key, label, optional }) => <label key={key} className="text-sm font-semibold">{label}
              <input type="number" min="0" max={key.endsWith('Percent') ? 100 : 1000000} step="0.01"
                placeholder={key === 'labourCost' ? (costs ? `Product total: ${costs.labourCost}` : 'Use saved product costs')
                  : key === 'materialCost' ? (costs ? `Product total: ${costs.materialCost}` : 'Use saved product costs')
                    : optional ? 'Enter actual cost' : undefined}
                className={fieldClass} value={form.pricing[key]} disabled={busy}
                onChange={event => setForm({ ...form, pricing: { ...form.pricing, [key]: event.target.value } })} />
            </label>)}
          </div>
          {margin ? <>
            <dl className="mt-4 space-y-1 text-sm">
              <div className="flex justify-between gap-3"><dt>Estimated profit</dt><dd>{formatINR(margin.profit)}</dd></div>
              <div className="flex justify-between gap-3 font-bold"><dt>Estimated margin</dt><dd>{margin.margin.toFixed(1)}%</dd></div>
            </dl>
            <p className="mt-2 text-xs text-cocoa/70">Calculated after the hamper discount, GST, gateway fees, shipping, packaging and allowances. Margin is profit divided by sales excluding GST. Uses the default ₹{DEFAULT_PRICE_DISCOVERY_DEFAULTS.labourRate}/hour where a product has no saved labour rate. Estimates are not actual settlement or tax advice.</p>
          </> : <p className="mt-3 text-sm text-cocoa/70">
            {!pricing ? 'Enter valid margin inputs.' : !pricingComplete ? 'Complete the price estimate first.'
              : total <= 0 ? 'Margin is unavailable when the total is zero.'
                : 'Enter packaging cost and save product labour and material costs, or enter totals above.'}
          </p>}
        </section>
        <button type="submit" disabled={busy || !dirty} className="min-h-11 justify-self-start rounded-xl bg-cocoa px-5 font-semibold text-cream disabled:opacity-40">
          {busy ? 'Saving…' : 'Save draft'}
        </button>
      </form>
      {message && <p role="status" className="mt-3 text-sm text-green-800">{message}</p>}
    </>}
  </section>;
}
