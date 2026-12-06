import { useEffect, useState } from 'react';
import { removeSeasonalCategoryImages, saveSubcollection, uploadSeasonalCategoryImage } from '../../services/categories';
import { fetchManagedProducts, type ManagedProduct } from '../../services/products';
import type { CategorySettings, Subcollection } from '../../types/product';
import { countOverviewWords } from '../../utils/categoryOverview.js';
import { subcollectionPath } from '../../utils/focusedCollections';
import ImageFilePicker from './ImageFilePicker';

type Draft = Pick<Subcollection, 'id' | 'slug' | 'title' | 'description' | 'visible' | 'productIds' | 'coverImage'> & { parent: string };
const slugFor = (title: string) => title.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/g, '');

export default function SubcollectionManager({ categories, onChanged }: {
  categories: CategorySettings[]; onChanged: () => Promise<void>;
}) {
  const parents = categories.filter(category => !category.isSeasonal);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [products, setProducts] = useState<ManagedProduct[]>([]);
  const [loading, setLoading] = useState(false);
  const [productsLoaded, setProductsLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [query, setQuery] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [uploads, setUploads] = useState<string[]>([]);
  const [uncertainSave, setUncertainSave] = useState(false);
  const [pendingCleanup, setPendingCleanup] = useState<string[]>([]);
  const [savedWaiting, setSavedWaiting] = useState(false);

  const editorOpen = draft !== null;
  useEffect(() => {
    if (!editorOpen) return;
    let active = true;
    void fetchManagedProducts().then(items => { if (active) { setProducts(items); setProductsLoaded(true); } })
      .catch(failure => { if (active) setError(failure instanceof Error ? failure.message : 'Unable to load products.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [editorOpen]);

  const edit = (parent: string, collection?: Subcollection) => {
    setError(''); setMessage(''); setQuery(''); setLoading(true); setProductsLoaded(false);
    setImageFile(null); setUploads([]); setUncertainSave(false); setPendingCleanup([]); setSavedWaiting(false);
    setDraft(collection
      ? { parent, id: collection.id, slug: collection.slug, title: collection.title, description: collection.description, visible: collection.visible, productIds: [...collection.productIds], coverImage: collection.coverImage }
      : { parent, id: '', slug: '', title: '', description: '', visible: false, productIds: [], coverImage: '' });
  };
  const finishCleanup = async (images: string[]) => {
    await removeSeasonalCategoryImages(images);
    setPendingCleanup([]);
    await onChanged();
    setDraft(null);
    setSavedWaiting(false);
    setMessage('Sub-collection saved. The shop will rebuild with the changes.');
  };
  const save = async () => {
    if (!draft) return;
    setBusy(true); setError(''); setMessage('');
    let saving = false;
    let saved = false;
    try {
      let next = draft;
      let currentUploads = uploads;
      if (imageFile) {
        const image = await uploadSeasonalCategoryImage(imageFile);
        currentUploads = [...currentUploads, image];
        setUploads(currentUploads);
        next = { ...draft, coverImage: image };
        setDraft(next);
        setImageFile(null);
      }
      saving = true;
      const previous = await saveSubcollection(next.parent, next);
      saved = true;
      setSavedWaiting(true);
      setUncertainSave(false);
      const obsolete = [...new Set([...currentUploads, previous].filter(image => image && image !== next.coverImage))];
      setPendingCleanup(obsolete);
      await finishCleanup(obsolete);
    } catch (failure) {
      const detail = failure instanceof Error ? failure.message : 'Unable to save sub-collection.';
      if (saved) setError(`Sub-collection saved, but image cleanup or refresh failed: ${detail} Retry before closing.`);
      else {
        if (saving) setUncertainSave(true);
        setError(`${detail}${saving ? ' The save may have completed; refresh the list before removing uploaded images.' : ''}`);
      }
    } finally { setBusy(false); }
  };
  const cancel = async () => {
    setBusy(true); setError('');
    try {
      if (uncertainSave) {
        await onChanged();
        setMessage('Refreshed the list. An uploaded image was retained because the earlier save could not be confirmed.');
      } else {
        await removeSeasonalCategoryImages(uploads);
      }
      setDraft(null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to finish image cleanup.');
    } finally { setBusy(false); }
  };

  return <section aria-label="Manage sub-collections" className="mt-6 rounded-xl border border-mustard/40 bg-white p-4">
    <h3 className="font-heading text-xl font-bold">Manage sub-collections</h3>
    <p className="mt-2 text-sm text-cocoa/70">Select products from a parent category. Hidden or empty sub-collections are not shown to shoppers. URLs stay fixed after creation.</p>
    {parents.map(parent => <div key={parent.name} className="mt-4">
      <h4 className="font-semibold">{parent.name}</h4>
      <ul className="mt-2 space-y-2">
        {(parent.subcollections ?? []).map(collection => <li key={collection.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-cream p-2">
          <span>{collection.title} · {collection.visible ? 'Visible' : 'Hidden'} · {collection.productIds.length} selected</span>
          <button type="button" disabled={busy || Boolean(draft)} onClick={() => edit(parent.name, collection)}
            className="min-h-11 rounded-full border border-cocoa/30 px-3 text-sm font-semibold">Edit {collection.title}</button>
        </li>)}
      </ul>
      <button type="button" disabled={busy || Boolean(draft)} onClick={() => edit(parent.name)}
        className="mt-2 min-h-11 rounded-full border border-cocoa/30 px-3 text-sm font-semibold">Add sub-collection to {parent.name}</button>
    </div>)}
    {draft && <section aria-label="Edit sub-collection" className="mt-5 space-y-3 rounded-xl border border-mustard/40 p-4">
      <h4 className="font-heading text-lg font-bold">{draft.id ? 'Edit' : 'New'} sub-collection in {draft.parent}</h4>
      <label className="block text-sm font-semibold">Title
        <input value={draft.title} maxLength={80} disabled={busy} onChange={event => {
          const title = event.target.value;
          setDraft({ ...draft, title, slug: draft.id ? draft.slug : slugFor(title) });
        }} className="mt-1 w-full rounded-xl border border-mustard/60 p-2" />
      </label>
      <p className="text-sm">URL: {draft.slug ? subcollectionPath(draft) : 'Enter a title to create a URL'}</p>
      {draft.id && <p className="text-xs">Existing questions on this page remain unchanged when you edit the title or description.</p>}
      <ImageFilePicker label="Sub-collection tile image" file={imageFile} disabled={busy || savedWaiting}
        onChange={event => {
          const file = event.target.files?.[0] ?? null;
          event.target.value = '';
          if (!file) return;
          if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || !file.size || file.size > 6 * 1024 * 1024) {
            setError('Choose a JPG, PNG or WebP image no larger than 6 MB.');
            return;
          }
          setError('');
          setImageFile(file);
        }} />
      <p className="text-xs">Optional. Without a tile image, a square collage uses up to four selected product photos.</p>
      {draft.coverImage && <div className="flex items-center gap-3">
        <img src={draft.coverImage} alt="Current tile image" className="h-24 w-24 rounded-xl bg-cream object-contain" />
        <button type="button" disabled={busy || savedWaiting} onClick={() => { setImageFile(null); setDraft({ ...draft, coverImage: '' }); }}
          className="min-h-11 rounded-full border border-cocoa/30 px-3 text-sm">Remove tile image</button>
      </div>}
      <label className="block text-sm font-semibold">Description
        <textarea value={draft.description} maxLength={2000} disabled={busy} rows={4}
          onChange={event => setDraft({ ...draft, description: event.target.value })}
          className="mt-1 w-full rounded-xl border border-mustard/60 p-2" />
      </label>
      <p className="text-xs">{countOverviewWords(draft.description)} / 90 words</p>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={draft.visible} disabled={busy} onChange={event => setDraft({ ...draft, visible: event.target.checked })} />
        Show this sub-collection in the shop
      </label>
      <label className="block text-sm">Search products
        <input type="search" value={query} disabled={busy} onChange={event => setQuery(event.target.value)}
          className="mt-1 w-full rounded-xl border border-mustard/60 p-2" />
      </label>
      {loading ? <p role="status">Loading products…</p> : <div className="max-h-80 space-y-2 overflow-y-auto">
        {products.filter(product => (product.category === draft.parent || draft.productIds.includes(product.id))
          && `${product.cardName || product.name} ${product.name}`.toLowerCase().includes(query.toLowerCase())).map(product => <label key={product.id} className="flex items-center gap-3 rounded-lg bg-cream p-2 text-sm">
          <input type="checkbox" checked={draft.productIds.includes(product.id)} disabled={busy || (product.category !== draft.parent && !draft.productIds.includes(product.id))}
            onChange={event => setDraft({ ...draft, productIds: event.target.checked
              ? [...draft.productIds, product.id] : draft.productIds.filter(id => id !== product.id) })} />
          {product.cardName || product.name}{!product.published ? ' · Unpublished' : ''}{product.category !== draft.parent ? ' · Moved to another category; remove before saving' : ''}
        </label>)}
      </div>}
      <p className="text-xs">{draft.productIds.length} selected. Only published products in this parent category appear to shoppers.</p>
      <div className="flex gap-3">
        <button type="button" disabled={busy || loading || !productsLoaded || savedWaiting || uncertainSave || !draft.slug || draft.title.trim().length < 2 || !draft.description.trim() || countOverviewWords(draft.description) > 90}
          onClick={() => { void save(); }} className="min-h-11 rounded-full bg-cocoa px-4 py-2 font-semibold text-cream disabled:opacity-60">Save sub-collection</button>
        <button type="button" disabled={busy || savedWaiting} onClick={() => { void cancel(); }} className="min-h-11 rounded-full border border-cocoa/30 px-4 py-2">Cancel</button>
      </div>
    </section>}
    {message && <p role="status" className="mt-3 text-sm">{message}</p>}
    {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    {draft && error && savedWaiting && <button type="button" disabled={busy} onClick={() => {
      setBusy(true); setError('');
      void finishCleanup(pendingCleanup).catch(failure => setError(failure instanceof Error ? failure.message : 'Cleanup failed.'))
        .finally(() => setBusy(false));
    }} className="mt-3 min-h-11 rounded-full border border-cocoa/30 px-4 py-2">Retry cleanup and refresh</button>}
  </section>;
}
