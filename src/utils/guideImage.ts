import type { Product } from '../types/product';
import { getProductImageUrl } from './productImageUrl.ts';

interface GuideImage {
  productSlug?: string;
  src?: string;
}

export const getGuideImageUrl = (
  image: GuideImage | undefined,
  products: Pick<Product, 'publicSlug' | 'image'>[],
  width = 960,
): string | undefined => {
  if (!image) return undefined;
  if (!image.productSlug) return image.src;
  const source = products.find(product => product.publicSlug === image.productSlug)?.image;
  return source ? getProductImageUrl(source, width) : undefined;
};
