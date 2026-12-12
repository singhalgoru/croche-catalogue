import { beforeEach, expect, it, vi } from 'vitest';
import { EMPTY_PRODUCT_DRAFT } from './productDraftStore';
import { createEmptyVariant } from './variantDraft';
import { hydrateSharedProductDraft, saveSharedProductDraft } from './sharedProductDrafts';

const mocks = vi.hoisted(() => ({ from: vi.fn(), upload: vi.fn(), download: vi.fn() }));
vi.mock('../../lib/supabaseConfig', () => ({
  loadSupabase: async () => ({
    from: mocks.from,
    storage: { from: () => ({ upload: mocks.upload, download: mocks.download }) },
  }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.from.mockReset();
});

it('round-trips a library image in a shared draft without uploading or downloading it', async () => {
  const asset = { id: 'asset-1', folder: 'flowers', filename: 'rose.jpg',
    image_path: 'r2:products/flowers/rose', image_url: 'https://example.test/rose.webp' };
  const variant = { ...createEmptyVariant('Standard'), imageAsset: asset, previewUrl: asset.image_url };
  const single = vi.fn();
  const select = vi.fn(() => ({ single }));
  const insert = vi.fn(({ id, payload, updated_at }) => {
    single.mockResolvedValue({ data: { id, payload, updated_at, version: 1 }, error: null });
    return { select };
  });

  mocks.from.mockReturnValue({ insert });
  const saved = await saveSharedProductDraft(EMPTY_PRODUCT_DRAFT, [variant], undefined, 'draft-1');
  const restored = await hydrateSharedProductDraft(saved);
  expect(restored.variants[0].imageAsset).toEqual(asset);
  expect(restored.variants[0].imageFile).toBeNull();
  expect(mocks.upload).not.toHaveBeenCalled();
  expect(mocks.download).not.toHaveBeenCalled();
});

it('round-trips mixed gallery references in order, uploading only the local file', async () => {
  const asset = { id: 'asset-2', folder: 'flowers', filename: 'angle.webp',
    image_path: 'r2:products/flowers/angle', image_url: 'https://example.test/angle.webp' };
  const file = new File(['local photo'], 'local.png', { type: 'image/png' });
  const variant = { ...createEmptyVariant('Standard'), galleryFiles: [asset, file],
    galleryPreviewUrls: [asset.image_url, 'blob:local'] };
  mocks.upload.mockResolvedValue({ error: null });
  mocks.download.mockResolvedValue({ data: new Blob(['local photo'], { type: 'image/png' }), error: null });
  const single = vi.fn();
  const insert = vi.fn(({ id, payload, updated_at }) => {
    single.mockResolvedValue({ data: { id, payload, updated_at, version: 1 }, error: null });
    return { select: () => ({ single }) };
  });
  mocks.from.mockReturnValue({ insert });
  const saved = await saveSharedProductDraft(EMPTY_PRODUCT_DRAFT, [variant], undefined, 'draft-mixed');
  const restored = await hydrateSharedProductDraft(saved);
  expect(restored.variants[0].galleryFiles[0]).toEqual(asset);
  expect(restored.variants[0].galleryFiles[1]).toBeInstanceOf(File);
  expect(restored.variants[0].galleryFiles[1]).toEqual(expect.objectContaining({ name: 'local.png' }));
  expect(mocks.upload).toHaveBeenCalledTimes(1);
  expect(mocks.download).toHaveBeenCalledTimes(1);
});
