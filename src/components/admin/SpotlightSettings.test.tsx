import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import SpotlightSettings from './SpotlightSettings';

const mocks = vi.hoisted(() => ({ fetchSettings: vi.fn(), saveSettings: vi.fn(), fetchProducts: vi.fn() }));
vi.mock('../../services/spotlightSettings', () => ({
  fetchSpotlightSettings: mocks.fetchSettings, saveSpotlightSettings: mocks.saveSettings,
}));
vi.mock('../../services/products', () => ({ fetchManagedProducts: mocks.fetchProducts }));

const defaults = { productId: null, eyebrow: '', heading: '', description: '', linkLabel: '' };
const product = {
  id: 'one', name: 'Crochet flower', description: 'Handmade flower', published: true,
  publishedAt: '2020-01-01', image: '/flower.webp',
  variants: [{ inStock: true, availableQuantity: 2, image: '/flower.webp' }],
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.fetchSettings.mockResolvedValue(defaults);
  mocks.fetchProducts.mockResolvedValue([product, { ...product, id: 'sold', name: 'Sold out', variants: [] }]);
  mocks.saveSettings.mockImplementation(async value => value);
});
afterEach(cleanup);

it('saves a chosen product and wording and can return to automatic selection', async () => {
  render(<SpotlightSettings />);
  fireEvent.click(screen.getByRole('button', { name: 'Homepage spotlight' }));
  const select = await screen.findByLabelText('Spotlight product');
  expect(screen.queryByRole('option', { name: 'Sold out' })).toBeNull();
  fireEvent.change(select, { target: { value: 'one' } });
  fireEvent.change(screen.getByLabelText('Main heading'), { target: { value: 'Winter favourite' } });
  fireEvent.change(screen.getByLabelText('Spotlight description'), { target: { value: 'A cosy gift' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save spotlight' }));
  await waitFor(() => expect(mocks.saveSettings).toHaveBeenCalledWith({
    ...defaults, productId: 'one', heading: 'Winter favourite', description: 'A cosy gift',
  }));
  expect((await screen.findByRole('status')).textContent).toContain('saved');
  fireEvent.change(select, { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save spotlight' }));
  await waitFor(() => expect(mocks.saveSettings).toHaveBeenLastCalledWith({
    ...defaults, heading: 'Winter favourite', description: 'A cosy gift',
  }));
});

it('warns about an unavailable selection and reports failed saves', async () => {
  mocks.fetchSettings.mockResolvedValue({ ...defaults, productId: 'sold' });
  mocks.saveSettings.mockRejectedValue(new Error('Verified admin access is required.'));
  render(<SpotlightSettings />);
  fireEvent.click(screen.getByRole('button', { name: 'Homepage spotlight' }));
  expect((await screen.findByRole('alert')).textContent).toContain('selected product is unavailable');
  fireEvent.change(screen.getByLabelText('Spotlight product'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save spotlight' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Verified admin access is required');
  expect(screen.queryByRole('status')).toBeNull();
});
