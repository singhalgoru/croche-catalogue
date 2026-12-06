import type { Product } from '../types/product';
import { getGiftPicks } from '../utils/giftPicks';
import { formatINR } from '../utils/currency';
import { toProductPageUrl } from '../utils/productLink';

export default function GiftPicks({ products, slugs, maximumPrice }: {
  products: Product[];
  slugs: readonly string[];
  maximumPrice?: number;
}) {
  const picks = getGiftPicks(products, slugs).filter(item => maximumPrice === undefined || item.low < maximumPrice);
  if (!picks.length) return null;
  return <div className="mb-4 text-sm">
    <p className="font-semibold">Gift picks</p>
    <ul className="space-y-1">
      {picks.map(({ product, low, high }) => <li key={product.id}>
        <a className="underline" href={toProductPageUrl(product)}>{product.cardName || product.name}</a>
        {' — '}{low !== high ? maximumPrice !== undefined && high >= maximumPrice
          ? `from ${formatINR(low)} (other options may cost more)` : `${formatINR(low)}–${formatINR(high)}` : formatINR(low)}
        {!product.inStock && ' (out of stock)'}
      </li>)}
    </ul>
  </div>;
}
