import { describe, expect, it } from 'vitest';
import type { Product } from '../types/product';
import { getCataloguePriceBands, getCataloguePriceRangeLabel, getCatalogueProductPrice, matchesCataloguePriceRange } from './cataloguePrice';

const product: Product = {
  id: 'p1', name: 'Crochet flower', category: 'Decor', price: 250, showPrice: true,
  description: '', color: '#fff', inStock: true, image: '/flower.webp',
  variants: [{
    id: 'v1', name: 'Pink', color: '#f0a', price: 300, inStock: true, availableQuantity: 2,
    image: '/flower.webp', imagePath: '/flower.webp', gallery: [],
  }],
};

describe('catalogue price filter', () => {
  it.each([
    [{ minimum: null, maximum: null }, 'Any price'],
    [{ minimum: null, maximum: 200 }, 'Up to ₹200'],
    [{ minimum: 0, maximum: 200 }, 'Up to ₹200'],
    [{ minimum: 200, maximum: 400 }, '₹200–₹400'],
    [{ minimum: 400, maximum: null }, '₹400+'],
    [{ minimum: 300, maximum: 300 }, '₹300'],
    [{ minimum: 0, maximum: 0 }, '₹0'],
  ])('formats ranges consistently across filter surfaces: %s', (range, label) => {
    expect(getCataloguePriceRangeLabel(range)).toBe(label);
  });

  it('uses the same initial variant price shown on the product card', () => {
    expect(getCatalogueProductPrice(product)).toBe(300);
    expect(matchesCataloguePriceRange(product, { minimum: 300, maximum: 300 })).toBe(true);
    expect(matchesCataloguePriceRange(product, { minimum: 301, maximum: null })).toBe(false);
  });

  it('includes each bound and leaves the catalogue unchanged when no range is selected', () => {
    expect(matchesCataloguePriceRange(product, { minimum: 300, maximum: 300 })).toBe(true);
    expect(matchesCataloguePriceRange(product, { minimum: null, maximum: 300 })).toBe(true);
    expect(matchesCataloguePriceRange(product, null)).toBe(true);
  });

  it('excludes enquiry-only products from an active price range', () => {
    const enquiryOnly = { ...product, showPrice: false };
    expect(getCatalogueProductPrice(enquiryOnly)).toBeNull();
    expect(matchesCataloguePriceRange(enquiryOnly, { minimum: 0, maximum: 500 })).toBe(false);
  });

  it('offers the same four default bands regardless of available products', () => {
    const bands = getCataloguePriceBands();
    expect(bands.map(band => band.label)).toEqual([
      'Up to ₹500', '₹500–₹1,000', '₹1,000–₹2,000', '₹2,000+',
    ]);
    for (const [price, expected] of [[499, [0]], [500, [0, 1]], [501, [1]],
      [1000, [1, 2]], [2000, [2, 3]], [2001, [3]]] as const) {
      const item = { ...product, price, variants: [{ ...product.variants[0], price: null }] };
      expect(bands.map((band, index) => matchesCataloguePriceRange(item, band) ? index : -1).filter(index => index !== -1))
        .toEqual(expected);
    }
  });
});
