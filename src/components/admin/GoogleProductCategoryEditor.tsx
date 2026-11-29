import { useEffect, useRef, useState } from 'react';
import { suggestGoogleProductCategory } from '../../services/productAnalysis';

interface Props {
  productId: string;
  published: boolean;
  changed: boolean;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}

export default function GoogleProductCategoryEditor({ productId, published, changed, value, disabled, onChange }: Props) {
  const [suggestion, setSuggestion] = useState<Awaited<ReturnType<typeof suggestGoogleProductCategory>> | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const requestId = useRef(0);
  useEffect(() => () => { requestId.current += 1; }, []);

  const suggest = async () => {
    const id = ++requestId.current;
    setBusy(true);
    setError('');
    setSuggestion(null);
    try {
      const result = await suggestGoogleProductCategory(productId);
      if (id === requestId.current) setSuggestion(result);
    } catch (failure) {
      if (id === requestId.current) setError(failure instanceof Error ? failure.message : 'Unable to suggest a Google category.');
    } finally {
      if (id === requestId.current) setBusy(false);
    }
  };
  return <section className="space-y-2 rounded-xl border border-mustard/40 p-3 sm:col-span-2">
    <h3 className="font-heading text-lg font-bold">Google product category</h3>
    <p className="text-sm text-cocoa/70">
      {value ? `Reviewed category ID: ${value}.` : 'Using automatic feed rules; unmapped products omit the category.'}
      {' '}Gemini uses the published product details and Google taxonomy. Check its suggestion before applying it.
      Changing the product name, category, description, materials or included items clears the reviewed category.
    </p>
    {!published && <p className="text-sm">Publish the product before requesting a suggestion.</p>}
    {changed && <p className="text-sm">Save product detail changes before requesting or applying a category.</p>}
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={disabled || busy || !published || changed} onClick={() => void suggest()}
        className="rounded-full bg-mustard px-4 py-2 text-sm font-semibold disabled:opacity-60">
        {busy ? 'Checking Google categories…' : 'Suggest Google category with Gemini'}
      </button>
      {value && <button type="button" disabled={disabled || busy} onClick={() => { onChange(''); setSuggestion(null); }}
        className="rounded-full border border-cocoa/30 px-4 py-2 text-sm font-semibold">Use automatic rules</button>}
    </div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {suggestion && <div className="space-y-2 rounded-xl bg-cream p-3 text-sm">
      <p><strong>{suggestion.path}</strong> (ID {suggestion.id})</p>
      <p>{suggestion.reason}</p>
      <p>Verify that this category matches the product; a valid ID does not guarantee a correct match.</p>
      <button type="button" disabled={disabled || changed} onClick={() => { onChange(suggestion.id); setSuggestion(null); }}
        className="rounded-full border border-cocoa px-4 py-2 font-semibold disabled:opacity-60">Apply category to draft</button>
    </div>}
  </section>;
}
