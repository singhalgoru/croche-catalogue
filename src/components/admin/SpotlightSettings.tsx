import { useEffect, useState, type FormEvent } from 'react';
import { fetchManagedProducts, type ManagedProduct } from '../../services/products';
import {
  fetchSpotlightSettings, saveSpotlightSettings, type SpotlightSettings as Settings,
} from '../../services/spotlightSettings';
import { getLatestProduct } from '../../utils/productCollections.js';

export default function SpotlightSettings() {
  const [expanded, setExpanded] = useState(false);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [products, setProducts] = useState<ManagedProduct[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!expanded) return;
    let active = true;
    void Promise.all([fetchSpotlightSettings(), fetchManagedProducts()]).then(([next, items]) => {
      if (active) { setSettings(next); setProducts(items); }
    }, failure => {
      if (active) setError(failure instanceof Error ? failure.message : 'Unable to load spotlight settings.');
    });
    return () => { active = false; };
  }, [expanded]);

  const eligible = products.filter(product => product.published && product.description.trim()
    && getLatestProduct([product]));
  const unavailable = settings?.productId && !eligible.some(product => product.id === settings.productId);
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!settings) return;
    if (unavailable) {
      setError('Choose an available product or switch to the latest product.');
      return;
    }
    setBusy(true); setError(''); setMessage('');
    try {
      setSettings(await saveSpotlightSettings(settings));
      setMessage('Spotlight settings saved. The storefront updates on its next refresh.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to save spotlight settings.');
    } finally { setBusy(false); }
  };

  return <section aria-label="Homepage spotlight settings" className="mb-8 rounded-2xl border border-mustard/40 bg-white p-5 text-cocoa shadow-sm">
    <button type="button" aria-expanded={expanded} aria-controls="spotlight-settings-content" disabled={busy}
      className="flex w-full items-center justify-between text-left font-heading text-xl font-bold"
      onClick={() => { setExpanded(value => !value); setSettings(null); setProducts([]); setError(''); setMessage(''); }}>
      <span>Homepage spotlight</span><span aria-hidden="true">{expanded ? '−' : '+'}</span>
    </button>
    <div id="spotlight-settings-content" hidden={!expanded}>
      <p className="mt-2 text-sm text-cocoa/70">
        Use the latest available product automatically, or choose one. Leave wording blank to use the defaults.
        If your choice becomes unavailable, the latest available product and default wording are shown instead.
      </p>
      {settings && <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={event => void save(event)}>
        <label className="text-sm font-semibold sm:col-span-2">Spotlight product
          <select value={settings.productId ?? ''} disabled={busy}
            onChange={event => setSettings({ ...settings, productId: event.target.value || null })}
            className="mt-1 min-h-11 w-full rounded-xl border border-mustard/60 px-3 py-2">
            <option value="">Automatic: latest available product</option>
            {unavailable && <option value={settings.productId ?? ''} disabled>Previously selected product is unavailable</option>}
            {eligible.map(product => <option key={product.id} value={product.id}>{product.name}</option>)}
          </select>
        </label>
        {unavailable && <p role="alert" className="text-sm text-red-700 sm:col-span-2">
          The selected product is unavailable. The storefront is using the latest available product instead.
        </p>}
        <label className="text-sm font-semibold">Small heading
          <input value={settings.eyebrow} maxLength={80} disabled={busy} placeholder="Product spotlight"
            onChange={event => setSettings({ ...settings, eyebrow: event.target.value })}
            className="mt-1 min-h-11 w-full rounded-xl border border-mustard/60 px-3 py-2" />
        </label>
        <label className="text-sm font-semibold">Main heading
          <input value={settings.heading} maxLength={100} disabled={busy} placeholder="Latest from Luvia"
            onChange={event => setSettings({ ...settings, heading: event.target.value })}
            className="mt-1 min-h-11 w-full rounded-xl border border-mustard/60 px-3 py-2" />
        </label>
        <label className="text-sm font-semibold sm:col-span-2">Spotlight description
          <textarea value={settings.description} maxLength={600} disabled={busy} rows={3}
            placeholder="Use the product description"
            onChange={event => setSettings({ ...settings, description: event.target.value })}
            className="mt-1 w-full rounded-xl border border-mustard/60 px-3 py-2" />
        </label>
        <label className="text-sm font-semibold sm:col-span-2">Product link text
          <input value={settings.linkLabel} maxLength={40} disabled={busy} placeholder="Explore this piece"
            onChange={event => setSettings({ ...settings, linkLabel: event.target.value })}
            className="mt-1 min-h-11 w-full rounded-xl border border-mustard/60 px-3 py-2" />
        </label>
        <button type="submit" disabled={busy}
          className="min-h-11 justify-self-start rounded-full bg-cocoa px-5 py-2 font-semibold text-cream disabled:opacity-60">
          {busy ? 'Saving…' : 'Save spotlight'}
        </button>
      </form>}
      {message && <p role="status" className="mt-3 text-sm text-green-800">{message}</p>}
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    </div>
  </section>;
}
