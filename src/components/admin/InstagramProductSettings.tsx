import { useEffect, useState } from 'react';
import { fetchInstagramFeed } from '../../services/instagramFeed';
import { fetchInstagramProductOverrides, saveInstagramProductOverride, type InstagramDestination } from '../../services/instagramProductOverrides';
import { fetchCategorySettings } from '../../services/categories';
import { fetchManagedProducts, type ManagedProduct } from '../../services/products';
import { getLatestProduct } from '../../utils/productCollections.js';
import type { InstagramFeed } from '../../../supabase/functions/_shared/instagramFeed';
import type { CategorySettings } from '../../types/product';
import { instagramProductIds } from '../../../supabase/functions/_shared/instagramProductIds';

export default function InstagramProductSettings() {
  const [expanded, setExpanded] = useState(false);
  const [feed, setFeed] = useState<InstagramFeed | null>(null);
  const [products, setProducts] = useState<ManagedProduct[]>([]);
  const [categories, setCategories] = useState<CategorySettings[]>([]);
  const [saved, setSaved] = useState<Record<string, InstagramDestination>>({});
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!expanded) return;
    let active = true;
    void Promise.all([fetchInstagramFeed(), fetchManagedProducts(), fetchInstagramProductOverrides(), fetchCategorySettings(true)])
      .then(([nextFeed, nextProducts, nextSaved, nextCategories]) => {
        if (active) {
          setFeed(nextFeed); setProducts(nextProducts); setSaved(nextSaved); setCategories(nextCategories);
          setChoices(Object.fromEntries(Object.entries(nextSaved).map(([id, value]) => [id, `${value.type}:${value.value}`])));
        }
      }, failure => {
        if (active) setError(failure instanceof Error ? failure.message : 'Unable to load Instagram product settings.');
      });
    return () => { active = false; };
  }, [expanded]);

  const eligible = products.filter(product => product.published && getLatestProduct([product]));
  const posts = feed?.posts ?? [];
  const save = async (id: string) => {
    const choice = choices[id] ?? '';
    const destination: InstagramDestination | null = choice.startsWith('product:')
      ? { type: 'product', value: choice.slice(8) }
      : choice.startsWith('collection:') ? { type: 'collection', value: choice.slice(11) } : null;
    if ((choice && !destination) || (destination?.type === 'product' && !eligible.some(product => product.id === destination.value))
      || (destination?.type === 'collection' && !categories.some(category => category.visible !== false && category.name === destination.value))) {
      setError('Choose an available product or visible collection, or restore automatic matching.');
      return;
    }
    setBusy(true); setError(''); setMessage('');
    try {
      await saveInstagramProductOverride(id, destination);
      setSaved(current => {
        const next = { ...current };
        if (destination) next[id] = destination;
        else delete next[id];
        return next;
      });
      setMessage('Instagram link saved. The live feed updates on refresh; the static gallery updates after the site rebuild.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to save Instagram product.');
    } finally { setBusy(false); }
  };

  return <section aria-label="Instagram product links" className="mb-8 rounded-2xl border border-mustard/40 bg-white p-5 text-cocoa shadow-sm">
    <button type="button" aria-expanded={expanded} aria-controls="instagram-product-settings" disabled={busy}
      className="flex w-full items-center justify-between text-left font-heading text-xl font-bold"
      onClick={() => { setExpanded(value => !value); setFeed(null); setError(''); setMessage(''); }}>
      <span>Instagram product links</span><span aria-hidden="true">{expanded ? '−' : '+'}</span>
    </button>
    <div id="instagram-product-settings" hidden={!expanded}>
      <p className="mt-2 text-sm text-cocoa/70">Choose a product or collection for a recent Instagram post, or keep automatic matching.
        Manual links take priority and remain saved if a product sells out; the shop link is hidden until it is available again.
        Unmatched posts link to all collections. Matched posts can also appear in Insta Bytes on the product page. Only posts from the last 30 days are shown.</p>
      {feed?.stale && <p role="status" className="mt-2 text-sm">Showing a saved feed because Instagram is temporarily unavailable.</p>}
      {feed && posts.length === 0 && <p className="mt-3 text-sm">No recent Instagram posts are available.</p>}
      {feed && <ul className="mt-4 grid gap-3">
        {posts.map(post => {
          const choice = choices[post.id] ?? '';
          const unavailable = choice && (choice.startsWith('product:')
            ? !eligible.some(product => product.id === choice.slice(8))
            : !categories.some(category => category.visible !== false && category.name === choice.slice(11)));
          const matched = products.find(product => product.id === (instagramProductIds[post.id] ?? post.productId));
          return <li key={post.id} className="min-w-0 rounded-xl border border-mustard/40 p-3">
            <div className="flex gap-3">
              <img src={post.previewUrl} alt="" className="h-20 w-16 shrink-0 rounded-lg object-cover" />
              <div className="min-w-0 text-sm">
                <a href={post.permalink} target="_blank" rel="noopener noreferrer" className="font-semibold underline">View on Instagram</a>
                <p className="line-clamp-2 break-words">{post.caption || 'Instagram post'}</p>
                <p className="text-xs text-cocoa/70">{saved[post.id] ? 'Manual selection'
                  : post.productMatchSource === 'manual' || post.collectionName !== undefined ? 'Automatic matching will update on refresh'
                    : matched ? `Automatic match: ${matched.name}` : 'No automatic product match'}</p>
              </div>
            </div>
            <label className="mt-3 block text-sm font-semibold">Destination for Instagram post {post.id}
              <select value={choice} disabled={busy}
                onChange={event => setChoices(current => ({ ...current, [post.id]: event.target.value }))}
                className="mt-1 min-h-11 w-full rounded-xl border border-mustard/60 bg-white px-3 py-2">
                <option value="">Automatic matching</option>
                {unavailable && <option value={choice} disabled>Previously selected destination is unavailable</option>}
                <optgroup label="Products">{eligible.map(product => <option key={product.id} value={`product:${product.id}`}>{product.name}</option>)}</optgroup>
                <optgroup label="Collections">{categories.filter(category => category.visible !== false).map(category =>
                  <option key={category.name} value={`collection:${category.name}`}>{category.name}</option>)}</optgroup>
              </select>
            </label>
            {unavailable && <p className="mt-1 text-xs text-cocoa/70">The selected destination is unavailable; choose another or restore automatic matching.</p>}
            <button type="button" disabled={busy || choice === (saved[post.id] ? `${saved[post.id].type}:${saved[post.id].value}` : '')}
              onClick={() => void save(post.id)}
              className="mt-2 min-h-11 rounded-full bg-cocoa px-4 py-2 text-sm font-semibold text-cream disabled:opacity-50">
              Save link
            </button>
          </li>;
        })}
      </ul>}
      {!feed && !error && <p role="status" className="mt-3 text-sm">Loading Instagram product links…</p>}
      {message && <p role="status" className="mt-3 text-sm text-green-800">{message}</p>}
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    </div>
  </section>;
}
