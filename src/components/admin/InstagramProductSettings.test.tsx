import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import InstagramProductSettings from './InstagramProductSettings';

const mocks = vi.hoisted(() => ({ feed: vi.fn(), products: vi.fn(), overrides: vi.fn(), save: vi.fn(), categories: vi.fn() }));
vi.mock('../../services/instagramFeed', () => ({ fetchInstagramFeed: mocks.feed }));
vi.mock('../../services/products', () => ({ fetchManagedProducts: mocks.products }));
vi.mock('../../services/categories', () => ({ fetchCategorySettings: mocks.categories }));
vi.mock('../../services/instagramProductOverrides', () => ({
  fetchInstagramProductOverrides: mocks.overrides, saveInstagramProductOverride: mocks.save,
}));

beforeEach(() => {
  mocks.feed.mockResolvedValue({ stale: false, posts: [
    { id: '123', permalink: 'https://www.instagram.com/reel/abc/', previewUrl: 'https://cdninstagram.com/test.jpg',
      caption: 'A handmade gift', mediaType: 'VIDEO', productId: null },
    { id: '456', permalink: 'https://www.instagram.com/p/abc/', previewUrl: 'https://cdninstagram.com/test.jpg',
      caption: 'A handmade gift', mediaType: 'IMAGE', productId: null },
  ] });
  mocks.products.mockResolvedValue([{ id: 'product', name: 'Bunny', published: true, publishedAt: '2020-01-01',
    variants: [{ inStock: true, availableQuantity: 1, image: '/bunny.webp' }] }]);
  mocks.overrides.mockResolvedValue({});
  mocks.categories.mockResolvedValue([{ name: 'Toys', visible: true }, { name: 'Hidden', visible: false }]);
  mocks.save.mockResolvedValue(undefined);
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });

it('allows a verified admin to assign and restore automatic matching', async () => {
  render(<InstagramProductSettings />);
  fireEvent.click(screen.getByRole('button', { name: 'Instagram product links' }));
  const select = await screen.findByLabelText('Destination for Instagram post 123');
  const imageSelect = screen.getByLabelText('Destination for Instagram post 456');
  fireEvent.change(imageSelect, { target: { value: 'product:product' } });
  fireEvent.click(within(imageSelect.closest('li')!).getByRole('button', { name: 'Save link' }));
  await vi.waitFor(() => expect(mocks.save).toHaveBeenCalledWith('456', { type: 'product', value: 'product' }));
  fireEvent.change(select, { target: { value: 'collection:Toys' } });
  fireEvent.click(within(select.closest('li')!).getByRole('button', { name: 'Save link' }));
  expect(await screen.findByText(/Instagram link saved/)).toBeTruthy();
  await vi.waitFor(() => expect(mocks.save).toHaveBeenLastCalledWith('123', { type: 'collection', value: 'Toys' }));
  expect(within(select).queryByRole('option', { name: 'Hidden' })).toBeNull();
  expect(within(select.closest('li')!).getByText('Manual selection')).toBeTruthy();
  fireEvent.change(select, { target: { value: '' } });
  fireEvent.click(within(select.closest('li')!).getByRole('button', { name: 'Save link' }));
  await vi.waitFor(() => expect(mocks.save).toHaveBeenLastCalledWith('123', null));
});

it('reports failed saves without claiming a successful link', async () => {
  mocks.save.mockRejectedValue(new Error('Verification required'));
  render(<InstagramProductSettings />);
  fireEvent.click(screen.getByRole('button', { name: 'Instagram product links' }));
  const select = await screen.findByLabelText('Destination for Instagram post 123');
  fireEvent.change(select, { target: { value: 'product:product' } });
  fireEvent.click(within(select.closest('li')!).getByRole('button', { name: 'Save link' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Verification required');
  expect(screen.queryByText('Manual selection')).toBeNull();
  expect(within(select.closest('li')!).getByText('No automatic product match')).toBeTruthy();
});
