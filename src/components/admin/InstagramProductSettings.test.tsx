import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import InstagramProductSettings from './InstagramProductSettings';

const mocks = vi.hoisted(() => ({ feed: vi.fn(), products: vi.fn(), overrides: vi.fn(), save: vi.fn() }));
vi.mock('../../services/instagramFeed', () => ({ fetchInstagramFeed: mocks.feed }));
vi.mock('../../services/products', () => ({ fetchManagedProducts: mocks.products }));
vi.mock('../../services/instagramProductOverrides', () => ({
  fetchInstagramProductOverrides: mocks.overrides, saveInstagramProductOverride: mocks.save,
}));

beforeEach(() => {
  mocks.feed.mockResolvedValue({ stale: false, posts: [
    { id: '123', permalink: 'https://www.instagram.com/reel/abc/', previewUrl: 'https://cdninstagram.com/test.jpg',
      caption: 'A handmade gift', mediaType: 'VIDEO', productId: null },
    { id: '456', mediaType: 'IMAGE' },
  ] });
  mocks.products.mockResolvedValue([{ id: 'product', name: 'Bunny', published: true, publishedAt: '2020-01-01',
    variants: [{ inStock: true, availableQuantity: 1, image: '/bunny.webp' }] }]);
  mocks.overrides.mockResolvedValue({});
  mocks.save.mockResolvedValue(undefined);
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });

it('allows a verified admin to assign and restore automatic matching', async () => {
  render(<InstagramProductSettings />);
  fireEvent.click(screen.getByRole('button', { name: 'Instagram product links' }));
  const select = await screen.findByLabelText('Product for Instagram video 123');
  expect(screen.queryByLabelText('Product for Instagram video 456')).toBeNull();
  fireEvent.change(select, { target: { value: 'product' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save product link' }));
  expect(await screen.findByText(/Instagram product saved/)).toBeTruthy();
  expect(mocks.save).toHaveBeenLastCalledWith('123', 'product');
  expect(screen.getByText('Manual selection')).toBeTruthy();
  fireEvent.change(select, { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save product link' }));
  await vi.waitFor(() => expect(mocks.save).toHaveBeenLastCalledWith('123', null));
});

it('reports failed saves without claiming a successful link', async () => {
  mocks.save.mockRejectedValue(new Error('Verification required'));
  render(<InstagramProductSettings />);
  fireEvent.click(screen.getByRole('button', { name: 'Instagram product links' }));
  fireEvent.change(await screen.findByLabelText('Product for Instagram video 123'), { target: { value: 'product' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save product link' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Verification required');
  expect(screen.queryByText('Manual selection')).toBeNull();
  expect(within(screen.getByRole('region', { name: 'Instagram product links' })).getByText('No automatic product match')).toBeTruthy();
});
