import { describe, expect, it } from 'vitest';
import { getBoundedMetaTitle, getProductMetaTitle } from './productMetaTitle.js';

describe('getProductMetaTitle', () => {
  it('uses the saved search title and falls back when it is blank', () => {
    expect(getProductMetaTitle({ name: 'Bunny', category: 'Toys', seoTitle: '  Bella the Bunny | Luvia  ' }))
      .toBe('Bella the Bunny | Luvia');
    expect(getProductMetaTitle({ name: 'Bunny', category: 'Toys', seoTitle: '  ' }))
      .toBe(getProductMetaTitle({ name: 'Bunny', category: 'Toys' }));
  });
  it('keeps content-page titles within 60 characters', () => {
    expect(getBoundedMetaTitle('A thoughtfully written guide about handmade crochet accessories').length)
      .toBeLessThanOrEqual(60);
  });

  it('uses the product, category and brand when the full title fits', () => {
    expect(getProductMetaTitle({ name: 'OG Mogra Gajra', category: 'Hair Accessories' }))
      .toBe('OG Mogra Gajra | Handmade Crochet Hair Accessories | Luvia');
  });

  it('keeps the complete product name when it fits with the compact suffix', () => {
    expect(getProductMetaTitle({ name: 'Evil Eye Charm (Bag / Key / Car)', category: 'Charms & Keychains' }))
      .toBe('Evil Eye Charm (Bag / Key / Car) | Crochet | Luvia');
  });

  it('keeps long titles within the search-result title limit and retains the brand', () => {
    const title = getProductMetaTitle({
      name: 'A very long handmade crochet accessory product name for a festive occasion',
      category: 'Charms & Keychains',
    });
    expect(title.length).toBeLessThanOrEqual(60);
    expect(title.endsWith(' | Crochet | Luvia')).toBe(true);
  });
});
