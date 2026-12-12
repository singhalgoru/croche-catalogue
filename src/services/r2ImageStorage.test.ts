import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanupProductImagesFromR2,
  deleteImagesFromR2,
  isR2ImagePath,
  uploadImageToR2,
} from './r2ImageStorage';

const mockInvoke = vi.fn();

vi.mock('../lib/supabase', () => ({
  supabase: {
    functions: {
      invoke: (...args: unknown[]) => mockInvoke(...args),
    },
  },
}));

vi.mock('../utils/imageUploadConversion', () => ({
  createResizedWebp: (_file: File, width: number) =>
    Promise.resolve(new File([`w${width}`], `w${width}.webp`, { type: 'image/webp' })),
}));

const webpFile = () => new File(['full'], 'product.webp', { type: 'image/webp' });
const httpError = (status: number, body: unknown = { error: `Status ${status}` }) => ({
  message: 'Edge Function returned a non-2xx status code',
  context: new Response(JSON.stringify(body), { status }),
});

describe('r2ImageStorage', () => {
  beforeEach(() => {
    mockInvoke.mockReset();
  });

  it('uploads the full image and every display width', async () => {
    mockInvoke.mockResolvedValueOnce({
      data: {
        imagePath: 'r2:products/user-1/abc',
        imageUrl: 'https://images.luviacreations.com/products/user-1/abc.webp',
      },
      error: null,
    });

    const stored = await uploadImageToR2(webpFile());

    expect(stored).toEqual({
      imagePath: 'r2:products/user-1/abc',
      imageUrl: 'https://images.luviacreations.com/products/user-1/abc.webp',
    });
    const [name, options] = mockInvoke.mock.calls[0];
    expect(name).toBe('r2-images');
    const form = options.body as FormData;
    expect([...form.keys()]).toEqual(['full', 'w160', 'w480', 'w960']);
  });

  it.each([404, 501])('surfaces unavailable storage and permits retry after status %i', async (status) => {
    mockInvoke.mockResolvedValue({ data: null, error: httpError(status) });
    await expect(uploadImageToR2(webpFile())).rejects.toThrow(`Status ${status}`);
    await expect(uploadImageToR2(webpFile())).rejects.toThrow(`Status ${status}`);
    expect(mockInvoke).toHaveBeenCalledTimes(2);
  });

  it('links the published copy to the private original identifier', async () => {
    mockInvoke.mockResolvedValue({
      data: { imagePath: 'r2:products/user-1/abc', imageUrl: 'https://images.luviacreations.com/products/user-1/abc.webp' },
      error: null,
    });

    await uploadImageToR2(webpFile(), 'original-id');
    const form = mockInvoke.mock.calls[0][1].body as FormData;
    expect(form.get('imageId')).toBe('original-id');
  });

  it('sends the folder and original filename for a library image', async () => {
    mockInvoke.mockResolvedValue({
      data: { imagePath: 'r2:products/summer/abc', imageUrl: 'https://images.luviacreations.com/products/summer/abc.webp' },
      error: null,
    });
    await uploadImageToR2(webpFile(), 'original-id', { folder: 'summer', filename: 'flower.jpg' });
    const form = mockInvoke.mock.calls[0][1].body as FormData;
    expect(form.get('libraryFolder')).toBe('summer');
    expect(form.get('libraryFilename')).toBe('flower.jpg');
    expect([...form.keys()]).toEqual(['imageId', 'libraryFolder', 'libraryFilename', 'full', 'w160', 'w480', 'w960']);
  });

  it('surfaces network failures without falling back', async () => {
    mockInvoke.mockResolvedValueOnce({ data: null, error: { message: 'Failed to fetch' } });

    await expect(uploadImageToR2(webpFile())).rejects.toThrow('Failed to fetch');
  });

  it('surfaces real upload failures instead of silently falling back', async () => {
    mockInvoke.mockResolvedValueOnce({ data: null, error: httpError(502, { error: 'R2 upload failed' }) });

    await expect(uploadImageToR2(webpFile())).rejects.toThrow('R2 upload failed');
  });

  it('rejects malformed upload responses', async () => {
    mockInvoke.mockResolvedValueOnce({
      data: { imagePath: 'user-1/abc.webp', imageUrl: 'https://example.com/a.webp' },
      error: null,
    });

    await expect(uploadImageToR2(webpFile())).rejects.toThrow('invalid upload response');
  });

  it('deletes only R2 paths', async () => {
    mockInvoke.mockResolvedValueOnce({ data: { deleted: 1 }, error: null });

    await deleteImagesFromR2(['user-1/old.webp', 'r2:products/user-1/abc']);

    expect(mockInvoke).toHaveBeenCalledWith('r2-images', {
      body: { action: 'delete', paths: ['r2:products/user-1/abc'] },
    });
  });

  it('rejects an unconfirmed or incomplete deletion instead of reporting success', async () => {
    for (const data of [null, { deleted: 0 }]) {
      mockInvoke.mockResolvedValueOnce({ data, error: null });
      await expect(deleteImagesFromR2(['r2:products/user-1/abc'])).rejects.toThrow('did not confirm');
    }
  });

  it('accepts product cleanup only when every path is deleted or retained', async () => {
    mockInvoke.mockResolvedValueOnce({ data: { deleted: 1, retained: 1 }, error: null });
    await cleanupProductImagesFromR2(['r2:products/admin/one', 'r2:products/folder/admin/two']);
    expect(mockInvoke).toHaveBeenCalledWith('r2-images', {
      body: { action: 'cleanup-product', paths: ['r2:products/admin/one', 'r2:products/folder/admin/two'] },
    });
    for (const data of [{ deleted: 1 }, { deleted: 1, retained: -1 }, { deleted: 0, retained: 0 }]) {
      mockInvoke.mockResolvedValueOnce({ data, error: null });
      await expect(cleanupProductImagesFromR2(['r2:products/admin/one'])).rejects.toThrow('did not confirm');
    }
  });

  it('skips the function call when there is nothing in R2 to delete', async () => {
    await deleteImagesFromR2(['user-1/old.webp']);

    expect(mockInvoke).not.toHaveBeenCalled();
    expect(isR2ImagePath('r2:products/user-1/abc')).toBe(true);
    expect(isR2ImagePath('user-1/abc.webp')).toBe(false);
  });
});
