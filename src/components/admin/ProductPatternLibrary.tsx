import { useEffect, useState } from 'react';
import { downloadProductPattern, listProductPatterns, type LibraryProductPattern } from '../../services/productPatterns';
import { formatImageStorage } from '../../services/assetFolders';

export default function ProductPatternLibrary({ active }: { active: boolean }) {
  const [patterns, setPatterns] = useState<LibraryProductPattern[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!active) return;
    let current = true;
    void listProductPatterns().then(
      data => { if (current) { setPatterns(data); setError(''); } },
      reason => { if (current) setError(reason instanceof Error ? reason.message : 'Unable to load product patterns.'); },
    ).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [active, refresh]);
  const download = async (pattern: LibraryProductPattern, format: 'word' | 'pdf') => {
    setBusy(true); setError('');
    try { await downloadProductPattern(pattern.product_id, pattern.revision, format); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to download the pattern.'); }
    finally { setBusy(false); }
  };
  const query = search.trim().toLocaleLowerCase();
  const visible = patterns.filter(pattern =>
    `${pattern.product_name} ${pattern.filename} ${pattern.pdf_filename}`.toLocaleLowerCase().includes(query));
  return <section aria-label="Product patterns" className="space-y-3 rounded-xl border border-cocoa/20 p-3">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="font-heading text-lg font-bold text-cocoa">Product patterns</h3>
      <button type="button" disabled={loading || busy} className="min-h-11 text-sm font-semibold underline disabled:opacity-50"
        onClick={() => { setLoading(true); setError(''); setRefresh(value => value + 1); }}>Refresh patterns</button>
    </div>
    <p className="text-sm text-cocoa/75">Private Word and PDF patterns saved through Products &gt; Artisan pattern, including earlier uploads.
      These remain linked to their products, not R2 folders. Replace or remove them from the product's Artisan pattern dialog.</p>
    <label className="block text-sm font-semibold">Search product patterns
      <input type="search" value={search} onChange={event => setSearch(event.target.value)}
        placeholder="Search product names or pattern filenames"
        className="mt-1 block w-full rounded-lg border border-cocoa/30 px-3 py-2" />
    </label>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {loading ? <p role="status">Loading product patterns...</p> : !error && !visible.length
      ? <p role="status">{query ? 'No matching product patterns.' : 'No product patterns uploaded yet.'}</p>
      : <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map(pattern => <li key={pattern.product_id} className="min-w-0 rounded-xl bg-cream p-3 text-sm">
          <h4 className="break-words font-bold">{pattern.product_name}</h4>
          <p className="mt-1 break-all">Word: {pattern.filename} ({formatImageStorage(pattern.size)})</p>
          <p className="break-all">PDF: {pattern.pdf_filename} ({formatImageStorage(pattern.pdf_size)})</p>
          <p className="mt-1 text-xs">{pattern.language === 'hi' ? 'Hindi' : 'English'} - Updated {new Date(pattern.updated_at).toLocaleString('en-IN')}</p>
          <div className="mt-2 flex flex-wrap gap-x-4">
            <button type="button" disabled={busy || loading} onClick={() => void download(pattern, 'word')}
              aria-label={`Download Word pattern for ${pattern.product_name}`}
              className="min-h-11 font-semibold underline disabled:opacity-50">Download Word</button>
            <button type="button" disabled={busy || loading} onClick={() => void download(pattern, 'pdf')}
              aria-label={`Download PDF pattern for ${pattern.product_name}`}
              className="min-h-11 font-semibold underline disabled:opacity-50">Download PDF</button>
          </div>
        </li>)}
      </ul>}
  </section>;
}
