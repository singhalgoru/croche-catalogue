import { useEffect, useMemo, useState } from 'react';
import { fetchManagedProducts, updateVariantInventory, type ManagedProduct } from '../../services/products';
import type { ProductVariant } from '../../types/product';
import { getProductImageUrl } from '../../utils/productImageUrl';

type StockStatus = 'out' | 'low' | 'in' | 'paused';
type StockFilter = 'all' | StockStatus;
type StockOrder = 'high' | 'low';

const availableUnits = (product: ManagedProduct) =>
  product.variants.reduce((sum, variant) => sum + (variant.inStock ? variant.availableQuantity : 0), 0);

const stockStatus = (variant: ProductVariant): StockStatus => {
  if (variant.availableQuantity === 0) return 'out';
  if (!variant.inStock) return 'paused';
  return variant.availableQuantity <= 3 ? 'low' : 'in';
};

const statusDetails: Record<StockStatus, { label: string; className: string }> = {
  out: { label: 'Out of stock', className: 'bg-red-100 text-red-800' },
  low: { label: 'Low stock', className: 'bg-amber-100 text-amber-900' },
  in: { label: 'In stock', className: 'bg-green-100 text-green-800' },
  paused: { label: 'Paused', className: 'bg-gray-100 text-gray-700' },
};

function VariantInventoryRow({ productName, variant, onSaved }: {
  productName: string;
  variant: ProductVariant;
  onSaved: (variant: ProductVariant) => Promise<void>;
}) {
  const [base, setBase] = useState(variant);
  const [value, setValue] = useState(String(variant.availableQuantity));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const dirty = value !== String(base.availableQuantity);
  const changed = base.availableQuantity !== variant.availableQuantity || base.inStock !== variant.inStock;
  const quantity = /^\d+$/.test(value) ? Number(value) : NaN;
  const valid = Number.isInteger(quantity) && quantity <= 2147483647;
  const status = statusDetails[stockStatus(variant)];
  const label = `${productName} - ${variant.name}`;

  if (!dirty && base !== variant) {
    setBase(variant);
    setValue(String(variant.availableQuantity));
  }

  const save = async () => {
    if (!valid || !dirty || changed) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await updateVariantInventory(base, quantity);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to update inventory.');
      setBusy(false);
      return;
    }
    const saved = {
      ...base,
      availableQuantity: quantity,
      inStock: quantity > 0 && (base.inStock || base.availableQuantity === 0),
    };
    setBase(saved);
    setValue(String(quantity));
    try {
      await onSaved(saved);
      setMessage('Inventory saved.');
    } catch (failure) {
      setError(`Inventory was saved, but refreshing the catalogue failed: ${failure instanceof Error ? failure.message : 'Unknown error'}.`);
    } finally {
      setBusy(false);
    }
  };

  return <div className="space-y-2 border-t border-cocoa/10 px-4 py-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="font-semibold text-cocoa">{variant.name}</span>
      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${status.className}`}>{status.label}</span>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" aria-label={`Decrease ${label}`} disabled={busy || !valid || quantity <= 0}
        onClick={() => setValue(String(quantity - 1))}
        className="h-11 w-11 rounded-xl border border-cocoa/25 text-lg font-semibold disabled:opacity-40">−</button>
      <input type="number" min="0" max="2147483647" step="1" inputMode="numeric"
        aria-label={`Quantity for ${label}`} value={value} disabled={busy}
        onChange={event => { setValue(event.target.value); setError(''); setMessage(''); }}
        className="h-11 w-24 rounded-xl border border-cocoa/25 bg-white px-2 text-center" />
      <button type="button" aria-label={`Increase ${label}`} disabled={busy || !valid || quantity >= 2147483647}
        onClick={() => setValue(String(quantity + 1))}
        className="h-11 w-11 rounded-xl border border-cocoa/25 text-lg font-semibold disabled:opacity-40">+</button>
      <button type="button" onClick={() => void save()} disabled={busy || !dirty || !valid || changed}
        className="min-h-11 rounded-xl bg-cocoa px-4 text-sm font-semibold text-cream disabled:opacity-40">
        {busy ? 'Saving…' : 'Save'}
      </button>
    </div>
    {!valid && <p role="alert" className="text-sm text-red-700">Enter a non-negative whole number up to 2,147,483,647.</p>}
    {changed && dirty && <p role="alert" className="text-sm text-red-700">
      Stock changed while you were editing. <button type="button" className="font-semibold underline"
        onClick={() => { setBase(variant); setValue(String(variant.availableQuantity)); setError(''); }}>Use latest stock</button>
    </p>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {message && <p role="status" className="text-sm text-green-800">{message}</p>}
    {stockStatus(variant) === 'paused' && <p className="text-xs text-cocoa/70">This variant is paused; changing its quantity will not make it available.</p>}
  </div>;
}

export default function InventoryManager({ refreshKey, onChanged }: {
  refreshKey: number;
  onChanged: () => Promise<void>;
}) {
  const [products, setProducts] = useState<ManagedProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<StockFilter>('all');
  const [sortOrder, setSortOrder] = useState<StockOrder>('high');

  useEffect(() => {
    let active = true;
    setLoading(true);
    void fetchManagedProducts().then(result => {
      if (active) { setProducts(result); setError(''); }
    }).catch(failure => {
      if (active) setError(failure instanceof Error ? failure.message : 'Unable to load inventory.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refreshKey, reloadKey]);

  const visible = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return products.filter(product =>
      (!query || [product.name, product.sku ?? '', product.category, ...product.variants.map(variant => variant.name)]
        .some(value => value.toLocaleLowerCase().includes(query)))
      && (filter === 'all' || product.variants.some(variant => stockStatus(variant) === filter)));
  }, [products, search, filter]);
  const visibleIds = new Set(visible.map(product => product.id));
  const sortedProducts = useMemo(() => [...products].sort((a, b) => {
    const difference = availableUnits(a) - availableUnits(b);
    return sortOrder === 'high' ? -difference : difference;
  }), [products, sortOrder]);

  const savedVariant = async (product: ManagedProduct, variant: ProductVariant) => {
    setProducts(current => current.map(item => item.id === product.id
      ? { ...item, variants: item.variants.map(existing => existing.id === variant.id ? variant : existing) }
      : item));
    await onChanged();
  };

  return <section aria-label="Inventory" className="rounded-2xl bg-white p-4 shadow-sm sm:p-6">
    <h2 className="font-heading text-xl font-bold text-cocoa">Inventory</h2>
    <p className="mt-1 text-sm text-cocoa/75">Quickly update variant quantities. Changes are stock adjustments, not sales. Product totals exclude paused variants.</p>
    <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
      <label className="text-sm font-semibold text-cocoa">Search products or variants
        <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search inventory"
          className="mt-1 min-h-11 w-full rounded-xl border border-cocoa/25 px-3 font-normal" />
      </label>
      <label className="text-sm font-semibold text-cocoa">Stock status
        <select value={filter} onChange={event => setFilter(event.target.value as StockFilter)}
          className="mt-1 block min-h-11 w-full rounded-xl border border-cocoa/25 bg-white px-3 font-normal">
          <option value="all">All stock</option><option value="low">Low stock</option>
          <option value="out">Out of stock</option><option value="in">In stock</option><option value="paused">Paused</option>
        </select>
      </label>
      <label className="text-sm font-semibold text-cocoa">Sort by stock
        <select value={sortOrder} onChange={event => setSortOrder(event.target.value as StockOrder)}
          className="mt-1 block min-h-11 w-full rounded-xl border border-cocoa/25 bg-white px-3 font-normal">
          <option value="high">High to low</option>
          <option value="low">Low to high</option>
        </select>
      </label>
      <button type="button" onClick={() => setReloadKey(current => current + 1)}
        className="min-h-11 self-end rounded-xl border border-cocoa/40 px-4 text-sm font-semibold text-cocoa">Reload inventory</button>
    </div>
    {loading && <p role="status" className="mt-4 text-sm text-cocoa/70">Loading inventory…</p>}
    {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
    {!loading && !error && !visible.length && <p className="mt-4 text-sm text-cocoa/70">No products match this inventory view.</p>}
    <div className="mt-4 space-y-3">
      {sortedProducts.map(product => {
        const total = availableUnits(product);
        return <details key={product.id} hidden={!visibleIds.has(product.id)} className="group overflow-hidden rounded-xl border border-cocoa/15">
          <summary className="flex min-h-16 cursor-pointer items-center gap-3 px-4 py-3">
            {product.image && <img src={getProductImageUrl(product.image, 80)} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover" />}
            <span className="min-w-0 flex-1"><span className="block font-semibold text-cocoa">{product.name}</span>
              {!product.published && <span className="my-1 inline-block rounded-md bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">Hidden from shop</span>}
              <span className="block text-xs text-cocoa/70">{total} in stock · {product.variants.length} variant{product.variants.length === 1 ? '' : 's'}</span>
            </span>
            <span aria-hidden="true" className="text-xl text-cocoa">
              <span className="group-open:hidden">+</span>
              <span className="hidden group-open:inline">−</span>
            </span>
          </summary>
          {product.variants.length
            ? product.variants.map(variant => <VariantInventoryRow key={variant.id} productName={product.name} variant={variant}
                onSaved={saved => savedVariant(product, saved)} />)
            : <p className="border-t border-cocoa/10 px-4 py-3 text-sm text-cocoa/70">No variants to update.</p>}
        </details>;
      })}
    </div>
  </section>;
}
