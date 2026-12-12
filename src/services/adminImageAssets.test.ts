import { describe, expect, it, vi } from 'vitest';
import { getAdminImageUsage, isValidAssetFolder, listAdminImageAssets, uploadAdminImageAsset, LEGACY_ASSET_FOLDER } from './adminImageAssets';

const mocks = vi.hoisted(() => ({ convert: vi.fn(), archive: vi.fn(), upload: vi.fn(), load: vi.fn() }));
vi.mock('../utils/imageUploadConversion', () => ({ convertImageForUpload: mocks.convert }));
vi.mock('./imageOriginals', () => ({ archiveImageOriginal: mocks.archive }));
vi.mock('./r2ImageStorage', () => ({ uploadImageToR2: mocks.upload }));
vi.mock('../lib/supabaseConfig', () => ({ loadSupabase: mocks.load }));

describe('admin image assets', () => {
  it('rejects unsafe and invalid folder names', () => {
    for (const folder of ['', '../private', '/foo', 'Foo', 'a//b', 'a/../b', 'a/', '-foo', 'a'.repeat(61)]) {
      expect(isValidAssetFolder(folder)).toBe(false);
    }
    expect(isValidAssetFolder('summer_2026-flowers')).toBe(true);
    expect(isValidAssetFolder('products/flowers/roses')).toBe(true);
  });

  it('archives the original and uploads one logical asset with its folder', async () => {
    const source = new File(['image'], 'flower.jpg', { type: 'image/jpeg' });
    const prepared = new File(['webp'], 'flower.webp', { type: 'image/webp' });
    mocks.convert.mockResolvedValueOnce(prepared);
    mocks.archive.mockResolvedValueOnce('image-id');
    mocks.upload.mockResolvedValueOnce({ imagePath: 'r2:products/flowers/image-id', imageUrl: 'https://example.test/image.webp' });
    await uploadAdminImageAsset('flowers', source);
    expect(mocks.archive).toHaveBeenCalledWith(source);
    expect(mocks.upload).toHaveBeenCalledWith(prepared, 'image-id', { folder: 'flowers', filename: 'flower.jpg' });
  });

  it('rejects invalid folders before archiving or uploading', async () => {
    mocks.archive.mockClear();
    mocks.upload.mockClear();
    await expect(uploadAdminImageAsset('../photos', new File(['x'], 'photo.jpg'))).rejects.toThrow('folder');
    expect(mocks.archive).not.toHaveBeenCalled();
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it('shows existing product images in a virtual folder without duplicating assets', async () => {
    const rows: Record<string, unknown[]> = {
      admin_image_assets: [{ id: '1', folder: 'flowers', filename: 'a.jpg', image_path: 'shared', image_url: 'https://example.test/a.webp' }],
      products: [{ name: 'Rose', image_path: 'product-only', image_url: 'https://example.test/product.webp', product_variants: [
        { name: 'Red', image_path: 'shared', image_url: 'https://example.test/a.webp', sort_order: 0,
          product_variant_images: [{ image_path: 'old', image_url: 'https://example.test/old.webp', sort_order: 0 }] },
        { name: 'Pink', image_path: 'old', image_url: 'https://example.test/old.webp', sort_order: 1, product_variant_images: [] },
      ] }],
    };
    mocks.load.mockResolvedValue({ from: (table: string) => {
      const query = { select: () => query, order: () => query, range: async () => ({ data: rows[table], error: null }) };
      return query;
    } });
    const assets = await listAdminImageAssets();
    expect(assets).toHaveLength(3);
    expect(assets[1]).toMatchObject({ folder: LEGACY_ASSET_FOLDER, image_path: 'old' });
    expect(assets[2]).toMatchObject({ folder: LEGACY_ASSET_FOLDER, image_path: 'product-only' });
  });

  it('surfaces usage lookup failures instead of reporting an unused asset', async () => {
    mocks.load.mockResolvedValue({ rpc: async () => ({ data: null, error: { message: 'Database unavailable' } }) });
    await expect(getAdminImageUsage({
      id: '1', folder: 'flowers', filename: 'a.jpg', image_path: 'r2:products/flowers/one',
      image_url: 'https://example.test/one.webp',
    })).rejects.toThrow('Database unavailable');
  });
});
