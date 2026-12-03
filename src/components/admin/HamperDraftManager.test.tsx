import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fetchManagedProducts, type ManagedProduct } from '../../services/products';
import { fetchHamperDrafts, saveHamperDraft } from '../../services/hamperDrafts';
import HamperDraftManager from './HamperDraftManager';

vi.mock('../../services/products', () => ({ fetchManagedProducts: vi.fn() }));
vi.mock('../../services/hamperDrafts', () => ({ fetchHamperDrafts: vi.fn(), saveHamperDraft: vi.fn() }));

const product: ManagedProduct = {
  id: 'p1', name: 'Charm', category: 'Gifts', description: '', price: 250,
  inStock: true, color: '', image: '', imagePath: '', published: true, publishedAt: null, createdAt: '',
  variants: [{ id: 'v1', name: 'Pink', color: '', price: null, inStock: true, availableQuantity: 3, image: '', imagePath: '', gallery: [] }],
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(fetchManagedProducts).mockResolvedValue([product]);
  vi.mocked(fetchHamperDrafts).mockResolvedValue([]);
});
afterEach(cleanup);

it('saves a private draft with chosen variant, quantity and packaging', async () => {
  vi.mocked(saveHamperDraft).mockResolvedValue({
    id: 'd1', revision: 1, name: 'Birthday box', description: '', packagingLabel: 'Box',
    packagingPrice: 40, discountPercent: 5, items: [{ variantId: 'v1', quantity: 2 }],
  });
  render(<HamperDraftManager />);
  fireEvent.change(await screen.findByLabelText('Hamper name'), { target: { value: 'Birthday box' } });
  fireEvent.change(screen.getByLabelText('Packaging'), { target: { value: 'Box' } });
  fireEvent.change(screen.getByLabelText('Packaging price (₹)'), { target: { value: '40' } });
  fireEvent.change(screen.getByLabelText('Item discount (%)'), { target: { value: '5' } });
  fireEvent.change(screen.getByLabelText('Add a product variant'), { target: { value: 'v1' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add variant' }));
  fireEvent.change(screen.getByLabelText('Quantity for Charm — Pink'), { target: { value: '2' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await waitFor(() => expect(saveHamperDraft).toHaveBeenCalledWith({
    id: null, revision: null, name: 'Birthday box', description: '', packagingLabel: 'Box',
    packagingPrice: 40, discountPercent: 5, items: [{ variantId: 'v1', quantity: 2 }],
  }));
  expect((await screen.findByRole('status')).textContent).toContain('not visible to customers');
});

it('retains the unsaved draft and reports a stale revision', async () => {
  vi.mocked(fetchHamperDrafts).mockResolvedValue([{
    id: 'd1', revision: 1, name: 'Gift', description: '', packagingLabel: '',
    packagingPrice: 0, discountPercent: 0, items: [],
  }]);
  vi.mocked(saveHamperDraft).mockRejectedValue(new Error('This draft changed or was removed.'));
  render(<HamperDraftManager />);
  fireEvent.change(await screen.findByLabelText('Choose a draft'), { target: { value: 'd1' } });
  fireEvent.change(screen.getByLabelText('Hamper name'), { target: { value: 'My edited gift' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  expect((await screen.findByRole('alert')).textContent).toContain('draft changed');
  expect(screen.getByLabelText('Hamper name')).toHaveProperty('value', 'My edited gift');
  expect(saveHamperDraft).toHaveBeenCalledWith(expect.objectContaining({ id: 'd1', revision: 1 }));
});

it('does not discard an edited draft when the user cancels switching', async () => {
  vi.mocked(fetchHamperDrafts).mockResolvedValue([{
    id: 'd1', revision: 1, name: 'Gift', description: '', packagingLabel: '',
    packagingPrice: 0, discountPercent: 0, items: [],
  }]);
  vi.spyOn(window, 'confirm').mockReturnValue(false);
  render(<HamperDraftManager />);
  fireEvent.change(await screen.findByLabelText('Hamper name'), { target: { value: 'Unsaved hamper' } });
  fireEvent.change(screen.getByLabelText('Choose a draft'), { target: { value: 'd1' } });
  expect(screen.getByLabelText('Hamper name')).toHaveProperty('value', 'Unsaved hamper');
  vi.restoreAllMocks();
});
