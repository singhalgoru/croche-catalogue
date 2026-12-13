import { describe, expect, it, vi } from 'vitest';
import { deleteAdminImageAsset, getAdminImageSizes, getAdminImageUsage, isValidAssetFolder, listAdminImageAssets, organizeAdminImageAssets, uploadAdminImageAsset, LEGACY_ASSET_FOLDER } from './adminImageAssets';

const mocks = vi.hoisted(() => ({ convert: vi.fn(), archive: vi.fn(), upload: vi.fn(), load: vi.fn() }));
vi.mock('../utils/imageUploadConversion', () => ({ convertImageForUpload: mocks.convert }));
vi.mock('./imageOriginals', () => ({ archiveImageOriginal: mocks.archive }));
vi.mock('./r2ImageStorage', () => ({ uploadImageToR2: mocks.upload, getImageStorageErrorMessage: async (error: { message: string }) => error.message }));
vi.mock('../lib/supabaseConfig', () => ({ loadSupabase: mocks.load }));

describe('admin image assets', () => {
  it('requires confirmed deletion and reports storage errors', async () => {
    const invoke = vi.fn().mockResolvedValueOnce({ data: { deleted: true }, error: null })
      .mockResolvedValueOnce({ data: {}, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: 'In use' } });
    mocks.load.mockResolvedValue({ functions: { invoke } });
    await deleteAdminImageAsset('image-id');
    expect(invoke).toHaveBeenCalledWith('r2-images', { body: { action: 'delete-library', id: 'image-id' } });
    await expect(deleteAdminImageAsset('image-id')).rejects.toThrow('not confirmed');
    await expect(deleteAdminImageAsset('image-id')).rejects.toThrow('In use');
  });

  it('rejects incomplete or malformed image-storage results', async () => {
    const invoke = vi.fn().mockResolvedValueOnce({ data: { sizes: [] }, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: 'Access denied' } });
    mocks.load.mockResolvedValue({ functions: { invoke } });
    await expect(getAdminImageSizes(['one'])).rejects.toThrow('invalid size response');
    await expect(getAdminImageSizes(['one'])).rejects.toThrow('Access denied');
  });

  it('accepts a measured full-size image and rejects invalid byte counts', async () => {
    const invoke = vi.fn().mockResolvedValueOnce({ data: { sizes: [{
      path: 'one', fullBytes: 25, publicBytes: 50, originalBytes: 0, originalKey: null, complete: false,
    }] }, error: null }).mockResolvedValueOnce({ data: { sizes: [{
      path: 'one', fullBytes: -1, publicBytes: 50, originalBytes: 0, originalKey: null, complete: false,
    }] }, error: null });
    mocks.load.mockResolvedValue({ functions: { invoke } });
    expect((await getAdminImageSizes(['one']))[0].fullBytes).toBe(25);
    await expect(getAdminImageSizes(['one'])).rejects.toThrow('invalid size response');
  });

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
      admin_image_folders: [{ image_path: 'old', folder: 'organized/roses' }, { image_path: 'shared', folder: 'organized/roses' }],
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
    expect(assets[0]).toMatchObject({ folder: 'organized/roses', image_path: 'shared', image_url: 'https://example.test/a.webp' });
    expect(assets[1]).toMatchObject({ folder: 'organized/roses', image_path: 'old', image_url: 'https://example.test/old.webp' });
    expect(assets[2]).toMatchObject({ folder: LEGACY_ASSET_FOLDER, image_path: 'product-only' });
  });

  it('saves logical folders only when every selected image is confirmed', async () => {
    const rpc = vi.fn().mockResolvedValueOnce({ data: 2, error: null }).mockResolvedValueOnce({ data: 1, error: null });
    mocks.load.mockResolvedValue({ rpc });
    await organizeAdminImageAssets(['first', 'second'], 'flowers/roses');
    expect(rpc).toHaveBeenCalledWith('organize_admin_image_assets', {
      p_image_paths: ['first', 'second'], p_folder: 'flowers/roses',
    });
    await expect(organizeAdminImageAssets(['first', 'second'], 'flowers/roses')).rejects.toThrow('did not confirm');
    await expect(organizeAdminImageAssets(['first', 'first'], 'flowers')).rejects.toThrow('distinct images');
  });

  it('reports folder lookup failures instead of showing the wrong locations', async () => {
    mocks.load.mockResolvedValue({ from: (table: string) => {
      const query = { select: () => query, order: () => query, range: async () => table === 'admin_image_folders'
        ? { data: null, error: { message: 'Unavailable' } } : { data: [], error: null } };
      return query;
    } });
    await expect(listAdminImageAssets()).rejects.toThrow('Unable to load image folders: Unavailable');
  });

  it('surfaces usage lookup failures instead of reporting an unused asset', async () => {
    mocks.load.mockResolvedValue({ rpc: async () => ({ data: null, error: { message: 'Database unavailable' } }) });
    await expect(getAdminImageUsage({
      id: '1', folder: 'flowers', filename: 'a.jpg', image_path: 'r2:products/flowers/one',
      image_url: 'https://example.test/one.webp',
    })).rejects.toThrow('Database unavailable');
  });
});
