import type { Product } from '../types/product';
import { getGiftPicks } from '../utils/giftPicks';
import { formatINR } from '../utils/currency';
import { toProductPageUrl } from '../utils/productLink';
import { getProductImageUrl } from '../utils/productImageUrl';
import { productImageProtection } from '../utils/imageProtection';

export function GiftPickList({ picks, maximumPrice, startingPriceOnly = false }: {
  picks: { product: Product; low: number; high: number }[];
  maximumPrice?: number;
  startingPriceOnly?: boolean;
}) {
  return <ul className="mt-2 space-y-2">
    {picks.map(({ product, low, high }) => <li key={product.id}>
      <a className="group flex min-h-16 items-center gap-3 rounded-xl focus-visible:outline-2 focus-visible:outline-cocoa" href={toProductPageUrl(product)}>
        <span className="h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-cream">
          {product.image && <img src={getProductImageUrl(product.image, 160)} alt="" width={64} height={64}
            loading="lazy" decoding="async" className="h-full w-full object-contain" {...productImageProtection} />}
        </span>
        <span className="min-w-0">
          <span className="block font-semibold underline-offset-4 group-hover:underline">{product.cardName || product.name}</span>
          <span className="block">{low !== high ? startingPriceOnly
            ? `from ${formatINR(low)}` : maximumPrice !== undefined && high >= maximumPrice
              ? `from ${formatINR(low)} (other options may cost more)` : `${formatINR(low)}–${formatINR(high)}` : formatINR(low)}
            {!product.inStock && ' (out of stock)'}</span>
        </span>
      </a>
    </li>)}
  </ul>;
}

export default function GiftPicks({ products, slugs, maximumPrice }: {
  products: Product[];
  slugs: readonly string[];
  maximumPrice?: number;
}) {
  const picks = getGiftPicks(products, slugs).filter(item => maximumPrice === undefined || item.low < maximumPrice);
  if (!picks.length) return null;
  return <div className="mb-4 w-full text-sm">
    <p className="font-semibold">Gift picks</p>
    <GiftPickList picks={picks} maximumPrice={maximumPrice} />
  </div>;
}
