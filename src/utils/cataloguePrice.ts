import type { Product } from '../types/product';
import { formatINR } from './currency';
import { getPublicVariantPrice } from './productPrice';

export interface CataloguePriceRange {
  minimum: number | null;
  maximum: number | null;
}

export interface CataloguePriceBand extends CataloguePriceRange {
  label: string;
}

export const getCataloguePriceRangeLabel = (
  range: CataloguePriceRange,
  bands: CataloguePriceBand[] = [],
): string => {
  const selectedBand = bands.find(
    band => band.minimum === range.minimum && band.maximum === range.maximum,
  );
  if (selectedBand) return selectedBand.label;
  const { minimum, maximum } = range;
  if (minimum === null) return maximum === null ? 'Any price' : `Up to ${formatINR(maximum)}`;
  if (maximum === null) return `${formatINR(minimum)}+`;
  if (minimum === maximum) return formatINR(minimum);
  if (minimum === 0) return `Up to ${formatINR(maximum)}`;
  return `${formatINR(minimum)}–${formatINR(maximum)}`;
};

export const getCatalogueProductPrice = (product: Product) =>
  getPublicVariantPrice(product, product.variants[0]);

export const getCataloguePriceBands = (): CataloguePriceBand[] => [
  { minimum: 0, maximum: 500, label: 'Up to ₹500' },
  { minimum: 500, maximum: 1000, label: '₹500–₹1,000' },
  { minimum: 1000, maximum: 2000, label: '₹1,000–₹2,000' },
  { minimum: 2000, maximum: null, label: '₹2,000+' },
];

export const matchesCataloguePriceRange = (
  product: Product,
  range: CataloguePriceRange | null,
) => {
  if (!range) return true;
  const price = getCatalogueProductPrice(product);
  return price !== null
    && (range.minimum === null || price >= range.minimum)
    && (range.maximum === null || price <= range.maximum);
};
