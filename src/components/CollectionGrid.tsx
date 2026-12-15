import type { CategorySettings, Product } from '../types/product';
import { collectionPath } from '../utils/collectionLink.js';
import { getProductCardSrcSet, getProductImageUrl } from '../utils/productImageUrl';
import { compareCategorySettings, matchesCategory } from '../utils/categorySelection';
import { getCategoryImage } from '../utils/categoryImage.js';
import { productImageProtection } from '../utils/imageProtection';
import storeContent from '../content/storeContent.json';
import { collectionDisplayName } from '../utils/collectionLink.js';

interface Props {
  categories: CategorySettings[];
  products: Product[];
}

export default function CollectionGrid({ categories, products }: Props) {
  return <nav aria-label="Explore collections">
    <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
      {[...categories].sort(compareCategorySettings).map(category => {
        const items = products.filter(product => matchesCategory(product, category.name, categories));
        if (!items.length) return null;
        const image = getCategoryImage(items, category);
        const summaries: Record<string, string> = storeContent.collectionSummaries;
        const summary = category.shortDescription ?? summaries[category.name];
        return <li key={category.name}>
          <a href={collectionPath(category.name)} aria-label={collectionDisplayName(category.name)}
            className="group block h-full overflow-hidden rounded-2xl border border-mustard/40 bg-mustard/25 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cocoa">
            <div className="relative aspect-square overflow-hidden bg-cream-dark">
              {image && <img src={getProductImageUrl(image, 160)} alt="" aria-hidden="true" width={160} height={160}
                loading="lazy" decoding="async" className="absolute inset-0 h-full w-full scale-110 object-cover opacity-70 blur-xl" {...productImageProtection} />}
              <img src={image ? getProductImageUrl(image, 480) : '/images/luvia-logo-320.webp'} alt="" width={480} height={480}
                srcSet={image ? getProductCardSrcSet(image) : undefined}
                sizes="(min-width: 1120px) 268px, (min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw"
                loading="lazy" decoding="async" className="relative h-full w-full object-contain" {...productImageProtection} />
            </div>
            <div className={`p-3 sm:p-4 ${category.isSeasonal ? 'badge-glow' : ''}`}>
              <h2 className="font-heading text-lg font-semibold leading-snug group-hover:underline">{collectionDisplayName(category.name)}</h2>
              <p className="mt-1 text-sm">{items.length} {items.length === 1 ? 'product' : 'products'}</p>
              {summary && <p className="mt-2 text-sm leading-relaxed">{summary}</p>}
            </div>
          </a>
        </li>;
      })}
    </ul>
  </nav>;
}
