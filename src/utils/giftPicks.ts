import { FREE_SHIPPING_THRESHOLD } from './shippingThreshold.js';

interface GiftProduct {
  publicSlug?: string;
  price: number | null;
  showPrice?: boolean;
  variants: { price: number | null }[];
}

export function getGiftPicks<T extends GiftProduct>(products: T[], slugs: readonly string[]) {
  return slugs.flatMap(slug => {
    const product = products.find(item => item.publicSlug === slug);
    if (!product || product.showPrice === false) return [];
    const prices = (product.variants.length ? product.variants : [{ price: null }])
      .map(variant => variant.price ?? product.price)
      .filter((price): price is number => typeof price === 'number' && Number.isFinite(price) && price > 0);
    return prices.length ? [{ product, low: Math.min(...prices), high: Math.max(...prices) }] : [];
  });
}

export function getGiftBandItems<T extends GiftProduct>(products: T[], minimum: number, maximum: number | null) {
  return products.flatMap(product => {
    if (product.showPrice === false) return [];
    const variants: (T['variants'][number] | null)[] = product.variants.length ? product.variants : [null];
    const matches = variants.flatMap(variant => {
      const price = variant?.price ?? product.price;
      return typeof price === 'number' && Number.isFinite(price) && price > minimum
        && (maximum === null || price <= maximum) ? [{ variant, price }] : [];
    }).sort((a, b) => a.price - b.price);
    if (!matches.length) return [];
    return [{ product, low: matches[0].price, high: matches[matches.length - 1].price, variant: matches[0].variant }];
  }).sort((a, b) => a.low - b.low);
}

export function giftShippingMessage(startingPrice: number) {
  if (startingPrice >= FREE_SHIPPING_THRESHOLD) {
    return `Free shipping when the items subtotal after discounts is at least ₹${FREE_SHIPPING_THRESHOLD}.`;
  }
  return `At the starting price, add ₹${FREE_SHIPPING_THRESHOLD - startingPrice} more for free shipping if no coupon is applied; the subtotal after discounts must be ₹${FREE_SHIPPING_THRESHOLD}.`;
}

export const giftPairings = [
  { title: 'Rose gajra and bun pin', slugs: ['ivory-rose-gajra', 'red-rose-bun-pin'] },
  { title: 'Stocking fillers', slugs: ['watermelon-slice-keychain', 'headphone-keychain', 'lilac-ruffle-scrunchie'] },
] as const;

export function getGiftPairingSuggestions<T extends GiftProduct & { inStock: boolean }>(product: T, products: T[]) {
  const slugs = [...new Set(giftPairings.flatMap(pairing =>
    pairing.slugs.some(slug => slug === product.publicSlug) ? [...pairing.slugs] : []))]
    .filter(slug => slug !== product.publicSlug);
  return getGiftPicks(products, slugs).filter(item => item.product.inStock);
}
