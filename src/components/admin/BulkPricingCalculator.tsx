import { useEffect, useId, useState, type ReactNode } from 'react';
import { fetchManagedProducts, type ManagedProduct } from '../../services/products';
import type { ProductPricingInputs, ProductVariant } from '../../types/product';
import { formatINRExact } from '../../utils/currency';
import { getVariantPrice } from '../../utils/productPrice';
import { resolveVariantPricingInputs } from '../../utils/variantPricing';
import { calculateLabourCost, calculatePriceAtSellingPrice, DEFAULT_PRICE_DISCOVERY_DEFAULTS } from './priceDiscovery';
import { DEFAULT_BULK_RULES, evaluateBulkPricing, type BulkCost, type BulkCostBasis, type BulkRules } from './bulkPricing';

type CostForm = Omit<BulkCost, 'amount' | 'basis'> & {
  id: string; amount: string; basis: BulkCostBasis | 'gatewayPercent';
};
type RulesForm = { [K in keyof BulkRules]: string };

const blankInputs: ProductPricingInputs = {
  timeSpent: '', timeUnit: 'hours', materialCost: '', shippingCost: '',
  packagingCost: '', gstPercent: '', targetMarginPercent: '',
};
const fieldClass = 'mt-1 min-h-11 w-full rounded-xl border border-cocoa/25 bg-white px-3 py-2';
const defaults = DEFAULT_PRICE_DISCOVERY_DEFAULTS;
const numberValue = (value: string) => value.trim() ? Number(value) : NaN;
const makeRules = (): RulesForm => ({
  goodContribution: String(DEFAULT_BULK_RULES.goodContribution),
  acceptableContribution: String(DEFAULT_BULK_RULES.acceptableContribution),
  minimumMargin: String(DEFAULT_BULK_RULES.minimumMargin),
  minimumProfit: String(DEFAULT_BULK_RULES.minimumProfit),
  maximumRetailGap: String(DEFAULT_BULK_RULES.maximumRetailGap),
});
const ruleFields: { key: keyof BulkRules; label: string; help: string }[] = [
  { key: 'goodContribution', label: 'Good contribution (%)', help: 'Minimum contribution margin for a good verdict. Contribution is sales excluding GST minus order costs, before overheads, divided by sales excluding GST.' },
  { key: 'acceptableContribution', label: 'Acceptable contribution (%)', help: 'Minimum contribution margin for a negotiate verdict. It cannot exceed the good contribution target; the order must also have positive contribution and non-negative fully loaded profit.' },
  { key: 'minimumMargin', label: 'Minimum fully loaded margin (%)', help: 'Minimum fully loaded profit as a percentage of sales excluding GST for a good verdict. This includes the overhead allocation.' },
  { key: 'minimumProfit', label: 'Minimum order profit (₹)', help: 'Minimum fully loaded profit in rupees for the whole order to receive a good verdict.' },
  { key: 'maximumRetailGap', label: 'Maximum gap below retail (points)', help: 'Maximum difference in percentage points between the normal retail margin and this order’s fully loaded margin for a good verdict. Ignored when the retail margin is unavailable.' },
];

const costHelp: Record<string, string> = {
  labour: 'Labour cost starts from saved making time and hourly rate for one unit.',
  material: 'Materials cost starts from the saved cost for one unit.',
  packaging: 'Packaging starts from the saved cost for one unit. Change the amount and basis for bulk packaging.',
  shipping: 'Shipping starts from the saved cost for one unit. Change the amount and basis if you have a total freight quote.',
  marketing: 'Marketing starts at 20% of the normal retail marketing allowance, as a percentage of sales excluding GST.',
  returns: 'Returns reserve allows for expected returns as a percentage of sales excluding GST.',
  gateway: 'Gateway fee is a percentage of the invoice including GST. Remove this head for bank transfer.',
  'gateway-gst': 'GST is a percentage of the gateway fee, not of the invoice. It adjusts automatically when the fee changes and becomes zero if the fee is zero or removed.',
  overhead: 'Overheads allocate a share of running costs as a percentage of sales excluding GST.',
};

function Field({ label, help, children, checkbox = false }: {
  label: string;
  help: string;
  children: (id: string, helpId: string) => ReactNode;
  checkbox?: boolean;
}) {
  const id = useId();
  const helpId = `${id}-help`;
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  const open = pinned || hovered;
  return <div className={`relative min-w-0 ${checkbox ? 'mt-3' : ''}`}>
    <div className="flex items-center gap-2">
      {checkbox && children(id, helpId)}
      <label htmlFor={id} className={checkbox ? 'text-sm' : 'text-sm font-semibold'}>{label}</label>
      <button type="button" aria-label={`Help for ${label}`} aria-describedby={helpId} aria-expanded={open}
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-cocoa/40 text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cocoa"
        onPointerEnter={event => { if (event.pointerType === 'mouse') setHovered(true); }}
        onPointerLeave={() => setHovered(false)}
        onClick={() => setPinned(value => !value)}
        onBlur={() => setPinned(false)}
        onKeyDown={event => { if (event.key === 'Escape') { setPinned(false); setHovered(false); } }}>?</button>
    </div>
    <div id={helpId} role="tooltip" hidden={!open}
      className="absolute left-0 right-0 top-12 z-20 rounded-lg border border-cocoa/20 bg-white p-3 text-xs font-normal text-cocoa shadow-lg">
      {help}
    </div>
    {!checkbox && children(id, helpId)}
  </div>;
}

function savedInputs(product: ManagedProduct, variant?: ProductVariant) {
  const main = product.priceDiscoveryInputs ?? {
    ...blankInputs, gstPercent: product.gstPercent == null ? '' : String(product.gstPercent),
  };
  return resolveVariantPricingInputs(main, variant?.priceDiscoveryInputs);
}

function initialCosts(inputs: ProductPricingInputs): CostForm[] {
  const labour = calculateLabourCost(inputs);
  return [
    { id: 'labour', name: 'Labour', amount: labour === null ? '' : String(labour), basis: 'unit', allocation: 'variable' },
    { id: 'material', name: 'Materials', amount: inputs.materialCost, basis: 'unit', allocation: 'variable' },
    { id: 'packaging', name: 'Packaging', amount: inputs.packagingCost, basis: 'unit', allocation: 'variable' },
    { id: 'shipping', name: 'Shipping', amount: inputs.shippingCost, basis: 'unit', allocation: 'variable' },
    { id: 'marketing', name: 'Marketing', amount: String(defaults.marketingPercent * 0.2), basis: 'netPercent', allocation: 'variable' },
    { id: 'returns', name: 'Returns reserve', amount: String(defaults.returnsReservePercent), basis: 'netPercent', allocation: 'variable' },
    { id: 'gateway', name: 'Gateway fee', amount: String(defaults.gatewayFeePercent), basis: 'grossPercent', allocation: 'variable' },
    { id: 'gateway-gst', name: 'GST on gateway fee', amount: String(defaults.gatewayFeeGstPercent), basis: 'gatewayPercent', allocation: 'variable' },
    { id: 'overhead', name: 'Overheads', amount: String(defaults.overheadPercent), basis: 'netPercent', allocation: 'overhead' },
  ];
}

export default function BulkPricingCalculator({ refreshKey }: { refreshKey: number }) {
  const [products, setProducts] = useState<ManagedProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [productId, setProductId] = useState('');
  const [variantId, setVariantId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [price, setPrice] = useState('');
  const [priceIncludesGst, setPriceIncludesGst] = useState(true);
  const [gst, setGst] = useState('');
  const [costs, setCosts] = useState<CostForm[]>([]);
  const [rules, setRules] = useState<RulesForm>(makeRules);
  const [nextId, setNextId] = useState(0);
  useEffect(() => {
    let active = true;
    void fetchManagedProducts().then(result => {
      if (active) { setProducts(result); setError(''); }
    }, failure => {
      if (active) setError(failure instanceof Error ? failure.message : 'Unable to load products.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refreshKey, retry]);

  const product = products.find(item => item.id === productId);
  const variant = product?.variants.find(item => item.id === variantId);
  const inputs = product ? savedInputs(product, variant) : null;
  const retailPrice = product ? variant ? getVariantPrice(product, variant) : product.price : null;
  const retail = inputs && retailPrice !== null
    ? calculatePriceAtSellingPrice(inputs, defaults, String(retailPrice)) : null;
  const gateway = costs.find(cost => cost.id === 'gateway');
  const numericCosts: BulkCost[] = costs.map(({ name, amount, basis, allocation }) => {
    if (basis !== 'gatewayPercent') return { name, amount: numberValue(amount), basis, allocation };
    const taxRate = numberValue(amount);
    return {
      name, amount: taxRate >= 0 ? taxRate * (gateway ? numberValue(gateway.amount) : 0) / 100 : NaN,
      basis: gateway && gateway.basis !== 'gatewayPercent' ? gateway.basis : 'order', allocation,
    };
  });
  const numericRules: BulkRules = {
    goodContribution: numberValue(rules.goodContribution),
    acceptableContribution: numberValue(rules.acceptableContribution),
    minimumMargin: numberValue(rules.minimumMargin),
    minimumProfit: numberValue(rules.minimumProfit),
    maximumRetailGap: numberValue(rules.maximumRetailGap),
  };
  const result = product ? evaluateBulkPricing(numberValue(quantity), numberValue(price), priceIncludesGst,
    numberValue(gst), numericCosts, numericRules, retail?.profitMarginPercent ?? null) : null;

  const select = (selected?: ManagedProduct, selectedVariant?: ProductVariant) => {
    setProductId(selected?.id ?? '');
    setVariantId(selectedVariant?.id ?? '');
    if (!selected) { setCosts([]); setGst(''); setPrice(''); return; }
    const selectedInputs = savedInputs(selected, selectedVariant);
    const selectedPrice = selectedVariant ? getVariantPrice(selected, selectedVariant) : selected.price;
    setCosts(initialCosts(selectedInputs));
    setGst(selectedInputs.gstPercent);
    setPrice(selectedPrice === null ? '' : String(selectedPrice));
    setPriceIncludesGst(true);
  };
  const updateCost = (id: string, change: Partial<CostForm>) =>
    setCosts(current => current.map(cost => cost.id === id ? { ...cost, ...change } : cost));
  const money = (value: number | null) => value === null ? 'Not achievable with these rates' : formatINRExact(value);

  return <section className="rounded-2xl border border-mustard/40 bg-white p-5 text-cocoa shadow-sm">
    <h2 className="font-heading text-2xl font-bold">Bulk pricing calculator</h2>
    <p className="mt-2 text-sm">Estimate one product or variant at a time. Changes here do not update product prices or saved costs; the quote is not saved.</p>
    {error && <p role="alert" className="mt-3 text-red-700">{error} <button type="button" className="underline" onClick={() => { setLoading(true); setRetry(value => value + 1); }}>Retry</button></p>}
    {loading ? <p className="mt-3">Loading products...</p> : !error && <>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Field label="Bulk product" help="Choose the product to quote. Its saved price and cost inputs are loaded into the calculator; selecting another product resets the quote costs.">
          {(id, helpId) => <select id={id} aria-describedby={helpId} className={fieldClass} value={productId} onChange={event => select(products.find(item => item.id === event.target.value))}>
            <option value="">Select a product</option>
            {products.map(item => <option key={item.id} value={item.id}>{item.name}{!item.published ? ' (hidden)' : ''}</option>)}
          </select>}
        </Field>
        {product && product.variants.length > 0 && <Field label="Variant" help="Choose a variant to use its price and saved cost overrides. Main product uses the product's own price and costs. Changing the selection resets the quote costs.">
          {(id, helpId) => <select id={id} aria-describedby={helpId} className={fieldClass} value={variantId} onChange={event => select(product, product.variants.find(item => item.id === event.target.value))}>
            <option value="">Main product</option>
            {product.variants.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>}
        </Field>}
      </div>
      {product && <>
        <p className="mt-3 text-xs text-cocoa/70">Selecting another product or variant resets the costs to its saved inputs. Blank saved costs must be entered before calculating. Labour uses the saved rate or the price-discovery default of ₹{defaults.labourRate}/hour.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <Field label="Bulk quantity" help="Enter the number of units in this order as a positive whole number.">
            {(id, helpId) => <input id={id} aria-describedby={helpId} className={fieldClass} type="number" min="1" step="1" value={quantity} onChange={event => setQuantity(event.target.value)} />}
          </Field>
          <Field label="Offered price per unit (₹)" help="Enter the buyer's offered price for one unit, not the total order. The saved retail price is filled in initially.">
            {(id, helpId) => <input id={id} aria-describedby={helpId} className={fieldClass} type="number" min="0" step="any" value={price} onChange={event => setPrice(event.target.value)} />}
          </Field>
          <Field label="Product GST (%)" help="Product GST rate used to calculate the tax-inclusive invoice and sales excluding GST. Set to zero only when appropriate for the order.">
            {(id, helpId) => <input id={id} aria-describedby={helpId} className={fieldClass} type="number" min="0" max="100" step="any" value={gst} onChange={event => setGst(event.target.value)} />}
          </Field>
        </div>
        <Field checkbox label="Offered price includes product GST" help="Check if the offered unit price already includes product GST. Uncheck if GST will be added to that price. Changing this does not convert the entered price.">
          {(id, helpId) => <input id={id} aria-describedby={helpId} type="checkbox" checked={priceIncludesGst} onChange={event => setPriceIncludesGst(event.target.checked)} />}
        </Field>
        <p className="mt-2 text-xs text-cocoa/70">Set product GST to 0 only when appropriate. Gateway-fee GST is a separate cost head. Costs should reflect any applicable input tax credits; confirm tax treatment with your accountant.</p>
        <h3 className="mt-5 text-lg font-bold">Cost heads</h3>
        <p className="mt-1 text-xs text-cocoa/70">Marketing starts at 20% of the normal {defaults.marketingPercent}% allowance. Gateway GST is calculated on the gateway fee and adjusts automatically when that fee changes or is removed. Overheads are excluded from contribution but included in fully loaded profit.</p>
        <div className="mt-3 space-y-3">
          {costs.map((cost, index) => <div key={cost.id} className="grid gap-2 rounded-xl border border-cocoa/15 p-3 sm:grid-cols-2 lg:grid-cols-5">
            <Field label={`Cost name ${index + 1}`} help="Name this cost head so it is identifiable in the cost breakdown.">
              {(id, helpId) => <input id={id} aria-describedby={helpId} className={fieldClass} value={cost.name} onChange={event => updateCost(cost.id, { name: event.target.value })} />}
            </Field>
            <Field label={`Amount for ${cost.name || `cost ${index + 1}`}`} help={`${costHelp[cost.id] ?? 'Enter the amount for this custom cost head.'} The selected basis determines whether the amount is rupees or a percentage.`}>
              {(id, helpId) => <input id={id} aria-describedby={helpId} className={fieldClass} type="number" min="0" step="any" value={cost.amount} onChange={event => updateCost(cost.id, { amount: event.target.value })} />}
            </Field>
            <Field label={`Basis for ${cost.name || `cost ${index + 1}`}`} help={cost.id === 'gateway-gst'
              ? 'The gateway GST rate is applied to the gateway fee. If the fee is removed, gateway GST is zero.'
              : 'Choose whether the amount applies per unit, once per order, as a percentage of sales excluding GST, or as a percentage of the invoice including GST. Changing the basis does not convert the amount.'}>
              {(id, helpId) => <select id={id} aria-describedby={helpId} className={fieldClass} value={cost.basis} onChange={event => {
                if (cost.id !== 'gateway-gst') updateCost(cost.id, { basis: event.target.value as BulkCostBasis });
              }}>
                {cost.id === 'gateway-gst' ? <option value="gatewayPercent">% of gateway fee</option> : <>
                  <option value="unit">₹ per unit</option><option value="order">₹ per order</option>
                  <option value="netPercent">% of sales ex-GST</option><option value="grossPercent">% of invoice incl. GST</option>
                </>}
              </select>}
            </Field>
            <Field label={`Type for ${cost.name || `cost ${index + 1}`}`} help="Order costs are deducted from contribution and fully loaded profit. Overhead allocations are deducted only from fully loaded profit.">
              {(id, helpId) => <select id={id} aria-describedby={helpId} className={fieldClass} value={cost.allocation} onChange={event => updateCost(cost.id, { allocation: event.target.value === 'overhead' ? 'overhead' : 'variable' })}>
                <option value="variable">Order cost</option><option value="overhead">Overhead allocation</option>
              </select>}
            </Field>
            <button type="button" className="min-h-11 self-end rounded-xl border border-cocoa/30 px-3 font-semibold" onClick={() => setCosts(current => current.filter(item => item.id !== cost.id))}>Remove {cost.name || `cost ${index + 1}`}</button>
          </div>)}
        </div>
        <button type="button" className="mt-3 min-h-11 rounded-xl border border-cocoa/30 px-4 font-semibold" onClick={() => {
          setCosts(current => [...current, { id: `custom-${nextId}`, name: '', amount: '', basis: 'order', allocation: 'variable' }]);
          setNextId(value => value + 1);
        }}>Add cost head</button>
        <details className="mt-5 rounded-xl border border-cocoa/15 p-3">
          <summary className="cursor-pointer font-semibold">Deal thresholds</summary>
          <p className="mt-2 text-xs text-cocoa/70">Adjust these for this quote; they are not saved as admin settings.</p>
          <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{ruleFields.map(field => <Field key={field.key} label={field.label} help={field.help}>
            {(id, helpId) => <input id={id} aria-describedby={helpId} className={fieldClass} type="number" min="0" step="any" value={rules[field.key]} onChange={event => setRules(current => ({ ...current, [field.key]: event.target.value }))} />}
          </Field>)}</div>
        </details>
        {!result ? <p role="status" className="mt-4 text-sm text-red-700">Enter a positive whole quantity and price, valid GST and non-negative named costs and thresholds. Acceptable contribution cannot exceed good contribution; margin targets must be below 100%.</p> :
          <section aria-label="Bulk pricing result" aria-live="polite" className="mt-5 rounded-xl bg-cream p-4">
            <h3 className="text-lg font-bold">{result.verdict}</h3>
            {result.reasons.length > 0 && <ul className="mt-2 list-inside list-disc text-sm">{result.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>}
            <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
              <p>Sales excluding GST: <strong>{money(result.revenue)}</strong></p>
              <p>Invoice including GST: <strong>{money(result.gross)}</strong></p>
              <p>Contribution: <strong>{money(result.contribution)} ({result.contributionMargin.toFixed(1)}%)</strong></p>
              <p>Fully loaded profit: <strong>{money(result.profit)} ({result.margin.toFixed(1)}%)</strong></p>
              <p>Profit per unit: <strong>{money(result.profit / Number(quantity))}</strong></p>
              <p>Retail margin: <strong>{retail?.profitMarginPercent == null ? 'Unavailable: complete saved product costs and retail price' : `${retail.profitMarginPercent.toFixed(1)}%`}</strong></p>
              {result.gap !== null && <p>Bulk margin vs retail: <strong>{result.gap === 0 ? 'Same margin' : `${Math.abs(result.gap).toFixed(1)} points ${result.gap < 0 ? 'higher' : 'lower'}`}</strong></p>}
            </div>
            {result.gap === null && <p className="mt-2 text-xs">Retail comparison is unavailable and was not used in the verdict or suggested price.</p>}
            <h4 className="mt-4 font-bold">Minimum per-unit prices ({priceIncludesGst ? 'including' : 'excluding'} GST)</h4>
            <p className="mt-1 text-sm">Contribution break-even: {money(result.contributionFloor)} · Fully loaded break-even: {money(result.loadedFloor)} · Acceptable: {money(result.acceptablePrice)} · Good deal: {money(result.goodPrice)}</p>
            <p className="mt-2 text-xs">Good-deal price meets the thresholds above, including the retail comparison when available. Amounts are estimates, not actual settlements or tax advice.</p>
            <details className="mt-3"><summary className="cursor-pointer font-semibold">Cost breakdown</summary>
              <ul className="mt-2 text-sm">{costs.map((cost, index) => <li key={cost.id}>{cost.name}: {money(result.amounts[index])}</li>)}</ul>
            </details>
          </section>}
      </>}
    </>}
  </section>;
}
