import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import ImageAssetPicker from './ImageAssetPicker';

const mocks = vi.hoisted(() => ({ list: vi.fn() }));
vi.mock('../../services/adminImageAssets', () => ({
  LEGACY_ASSET_FOLDER: '__existing_product_images__',
  listAdminImageAssets: mocks.list,
}));
vi.mock('./AdminDialog', () => ({ default: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it('filters by folder and selects assets without showing their renditions', async () => {
  const assets = [
    { id: '1', folder: 'flowers/roses', filename: 'red.jpg', image_path: 'r2:products/flowers/roses/1', image_url: 'https://images.luviacreations.com/products/flowers/roses/1.webp' },
    { id: '2', folder: 'flowers/roses', filename: 'pink.jpg', image_path: 'r2:products/flowers/roses/2', image_url: 'https://example.test/2.webp' },
    { id: '3', folder: 'tulips', filename: 'yellow.jpg', image_path: 'r2:products/tulips/3', image_url: 'https://example.test/3.webp' },
  ];
  mocks.list.mockResolvedValue(assets);
  const onSelect = vi.fn();
  render(<ImageAssetPicker maxSelection={2} onSelect={onSelect} onClose={() => {}} />);
  fireEvent.click(await screen.findByRole('button', { name: 'flowers' }));
  fireEvent.click(screen.getByRole('button', { name: 'roses' }));
  const image = screen.getByRole('button', { name: 'Select red.jpg' }).querySelector('img');
  expect(image?.getAttribute('src')).toContain('1-w480.webp');
  expect(image?.getAttribute('srcset')).toContain('1-w960.webp 960w');
  expect(screen.queryByRole('button', { name: 'Select yellow.jpg' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Select red.jpg' }));
  fireEvent.click(screen.getByRole('button', { name: 'Select pink.jpg' }));
  fireEvent.click(screen.getByRole('button', { name: 'Use selected images' }));
  expect(onSelect).toHaveBeenCalledWith(assets.slice(0, 2));
});

it('shows load errors instead of an empty successful selection', async () => {
  mocks.list.mockRejectedValue(new Error('Library unavailable'));
  render(<ImageAssetPicker maxSelection={1} onSelect={() => {}} onClose={() => {}} />);
  expect((await screen.findByRole('alert')).textContent).toBe('Library unavailable');
});
it('does not offer legacy product images, even after they are organized into a library folder', async () => {
  mocks.list.mockResolvedValue([
    { id: '1', folder: 'flowers', filename: 'library.jpg', image_path: 'r2:library', image_url: 'https://example.test/library.webp' },
    { id: 'existing:r2:legacy', folder: 'flowers', filename: 'legacy.jpg', image_path: 'r2:legacy', image_url: 'https://example.test/legacy.webp' },
  ]);
  render(<ImageAssetPicker maxSelection={1} onSelect={() => {}} onClose={() => {}} />);
  fireEvent.click(await screen.findByRole('button', { name: 'flowers' }));
  expect(screen.getByRole('button', { name: 'Select library.jpg' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Select legacy.jpg' })).toBeNull();
  expect(screen.getByText(/Existing product images are not available for reuse yet/)).toBeTruthy();
});
