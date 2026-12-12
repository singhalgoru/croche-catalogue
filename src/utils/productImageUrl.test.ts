import { describe, expect, it } from 'vitest';
import {
  getProductCardSrcSet,
  getProductImageUrl,
  normalizeProductImageUrl,
} from './productImageUrl';

const source = 'https://catalogue.supabase.co/storage/v1/object/public/product-images/admin/photo.png';

describe('product image delivery', () => {
  it('requests small public image transformations while preserving the original URL', () => {
    expect(getProductImageUrl(source, 96)).toBe(
      'https://catalogue.supabase.co/storage/v1/render/image/public/product-images/admin/photo.png?width=96&quality=75&resize=contain',
    );
    expect(getProductCardSrcSet(source)).toContain('width=160&quality=75&resize=contain 160w');
    expect(getProductCardSrcSet(source)).toContain('width=480&quality=75&resize=contain 480w');
    expect(getProductCardSrcSet(source)).toContain('width=960&quality=75&resize=contain 960w');
    expect(source).toContain('/object/public/');
  });

  it('leaves static and unrelated images unchanged', () => {
    for (const image of ['/images/product.jpg', 'https://example.com/photo.png',
      'https://catalogue.supabase.co/storage/v1/object/public/other/photo.png']) {
      expect(getProductImageUrl(image, 96)).toBe(image);
      expect(getProductCardSrcSet(image)).toBeUndefined();
    }
  });

  it('moves legacy GitHub Pages image URLs to the current domain root', () => {
    const legacyImage =
      'https://singhalgoru.github.io/croche-catalogue/images/Flower%20Charm.jpeg';

    expect(normalizeProductImageUrl(legacyImage)).toBe('/images/Flower%20Charm.jpeg');
    expect(getProductImageUrl(legacyImage, 960)).toBe('/images/Flower%20Charm.jpeg');
  });

  it('serves the closest pre-generated R2 width, falling back to the full image', () => {
    const r2Image = 'https://images.luviacreations.com/products/admin/abc.webp';

    expect(getProductImageUrl(r2Image, 96)).toBe(
      'https://images.luviacreations.com/products/admin/abc-w160.webp',
    );
    expect(getProductImageUrl(r2Image, 480)).toBe(
      'https://images.luviacreations.com/products/admin/abc-w480.webp',
    );
    expect(getProductImageUrl(r2Image, 1080)).toBe(r2Image);
    expect(getProductCardSrcSet(r2Image)).toBe(
      'https://images.luviacreations.com/products/admin/abc-w160.webp 160w, ' +
        'https://images.luviacreations.com/products/admin/abc-w480.webp 480w, ' +
        'https://images.luviacreations.com/products/admin/abc-w960.webp 960w',
    );
    expect(getProductImageUrl('https://pub-1.r2.dev/products/admin/abc.webp', 960)).toBe(
      'https://pub-1.r2.dev/products/admin/abc-w960.webp',
    );
  });

  it('resolves renditions for images in nested R2 folders', () => {
    const image = 'https://images.luviacreations.com/products/summer/flowers/rose.webp';
    expect(getProductImageUrl(image, 480)).toBe('https://images.luviacreations.com/products/summer/flowers/rose-w480.webp');
    expect(getProductCardSrcSet(image)).toContain('rose-w960.webp 960w');
  });
});
