import type { Product, Subcollection } from '../types/product';
import { getProductImageUrl } from '../utils/productImageUrl';
import { subcollectionPath, subcollectionProducts, subcollectionTileImages } from '../utils/focusedCollections';
import { productImageProtection } from '../utils/imageProtection';

export default function SubcollectionTiles({ parent, collections, products }: {
  parent: string; collections: Subcollection[]; products: Product[];
}) {
  if (!collections.length) return null;
  return <section aria-label={`Shop ${parent} by type`} className="space-y-3">
    <h2 className="font-heading text-2xl font-bold">Shop by type</h2>
    <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
      {collections.map(collection => {
        const items = subcollectionProducts(collection, parent, products);
        const images = subcollectionTileImages(collection, items);
        return <li key={collection.id}>
          <a href={subcollectionPath(collection)} className="group block h-full overflow-hidden rounded-2xl border border-mustard/40 bg-mustard/25 shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cocoa">
            <div className={`grid aspect-square overflow-hidden bg-cream-dark ${images.length > 1 ? 'grid-cols-2' : 'grid-cols-1'} ${images.length > 2 ? 'grid-rows-2' : 'grid-rows-1'}`}>
              {(images.length ? images : ['/images/luvia-logo-320.webp']).map((image, index) =>
                <img key={image} src={getProductImageUrl(image, 480)} alt="" width={480} height={480}
                  loading="lazy" decoding="async" className={`h-full min-h-0 w-full object-contain ${images.length === 3 && index === 2 ? 'col-span-2' : ''}`} {...productImageProtection} />)}
            </div>
            <div className="p-3 sm:p-4">
              <h3 className="font-heading text-lg font-semibold group-hover:underline">{collection.title}</h3>
              <p className="mt-1 text-sm">{items.length} {items.length === 1 ? 'product' : 'products'}</p>
            </div>
          </a>
        </li>;
      })}
    </ul>
  </section>;
}
