import type { MouseEvent } from 'react';
import type { Product } from '../types/product';
import { formatINR } from '../utils/currency';
import { productImageProtection } from '../utils/imageProtection';
import { getProductCardSrcSet, getProductImageUrl } from '../utils/productImageUrl';
import { toProductPageUrl } from '../utils/productLink';
import { getPublicVariantPrice } from '../utils/productPrice';
import { getRelatedProducts } from '../utils/relatedProducts';
import MakingVideoBadge from './MakingVideoBadge';
import { getGiftPairingSuggestions } from '../utils/giftPicks';
import { GiftPickList } from './GiftPicks';

interface Props {
  product: Product;
  products: Product[];
  onSelect: (product: Product) => void;
}

export default function RelatedProducts({ product, products, onSelect }: Props) {
  const paired = getGiftPairingSuggestions(product, products);
  const related = getRelatedProducts(product, products.filter(candidate => !paired.some(item => item.product.id === candidate.id)));
  if (!related.length && !paired.length) return null;

  const openProduct = (event: MouseEvent<HTMLAnchorElement>, candidate: Product) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onSelect(candidate);
  };

  return (
    <>
    {related.length > 0 && <section aria-labelledby="related-products-heading" className="border-t border-mustard/30 pt-6">
      <h2 id="related-products-heading" className="mb-4 font-heading text-2xl font-bold text-cocoa">
        You May Also Like
      </h2>
      <p className="mb-4 text-sm text-cocoa/75">More from this collection</p>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {related.map(candidate => {
          const variant = candidate.variants.find(item => item.inStock) ?? candidate.variants[0];
          const price = getPublicVariantPrice(candidate, variant);
          return (
            <div key={candidate.id} className="relative min-w-0">
            <a href={toProductPageUrl(candidate)}
              onClick={event => openProduct(event, candidate)}
              className="block h-full overflow-hidden rounded-xl border border-mustard/30 bg-white transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-cocoa">
              <div className="relative">
              <img src={getProductImageUrl(candidate.image, 480)}
                srcSet={getProductCardSrcSet(candidate.image)}
                sizes="(min-width: 1024px) 270px, (min-width: 640px) 45vw, 50vw"
                alt="" width={480} height={480} loading="lazy"
                className="aspect-square w-full object-cover" {...productImageProtection} />
              </div>
              <div className="space-y-1 p-3 text-cocoa">
                <h3 className="break-words font-heading font-bold">{candidate.cardName || candidate.name}</h3>
                {price !== null && <p className="text-sm font-semibold">{formatINR(price)}</p>}
                <p className="text-xs text-cocoa/70">{candidate.inStock ? 'In stock' : 'Out of stock'}</p>
              </div>
            </a>
            {candidate.makingVideo && <MakingVideoBadge product={candidate} />}
            </div>
          );
        })}
      </div>
    </section>}
    {paired.length > 0 && <section className="border-t border-mustard/30 pt-6">
      <h2 className="font-heading text-2xl font-bold">Pairs well with</h2>
      <p className="mt-2 text-sm">Suggested items are sold separately.</p>
      <GiftPickList picks={paired} startingPriceOnly />
    </section>}
    </>
  );
}
