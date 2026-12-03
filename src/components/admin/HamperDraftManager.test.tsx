import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fetchManagedProducts, type ManagedProduct } from '../../services/products';
import { fetchHamperDrafts, saveHamperDraft } from '../../services/hamperDrafts';
import HamperDraftManager from './HamperDraftManager';
import { DEFAULT_HAMPER_PRICING } from './hamperPricing';

vi.mock('../../services/products', () => ({ fetchManagedProducts: vi.fn() }));
vi.mock('../../services/hamperDrafts', async importOriginal => ({
  ...await importOriginal<typeof import('../../services/hamperDrafts')>(),
  fetchHamperDrafts: vi.fn(), saveHamperDraft: vi.fn(),
}));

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
    packagingPrice: 40, discountPercent: 5, items: [{ variantId: 'v1', quantity: 2 }], pricing: DEFAULT_HAMPER_PRICING,
  });
  render(<HamperDraftManager />);
  fireEvent.change(await screen.findByLabelText('Hamper name'), { target: { value: 'Birthday box' } });
  fireEvent.change(screen.getByLabelText('Packaging'), { target: { value: 'Box' } });
  fireEvent.change(screen.getByLabelText('Packaging price (₹)'), { target: { value: '40' } });
  fireEvent.change(screen.getByLabelText('Item discount (%)'), { target: { value: '5' } });
  fireEvent.change(screen.getByLabelText('Add a product variant'), { target: { value: 'v1' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add variant' }));
  fireEvent.change(screen.getByLabelText('Quantity for Charm — Pink'), { target: { value: '2' } });
  const estimate = screen.getByRole('region', { name: 'Hamper price estimate' });
  expect(within(estimate).getByText('₹500')).toBeTruthy();
  expect(within(estimate).getByText('−₹25')).toBeTruthy();
  expect(within(estimate).getByText('₹515')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await waitFor(() => expect(saveHamperDraft).toHaveBeenCalledWith({
    id: null, revision: null, name: 'Birthday box', description: '', packagingLabel: 'Box',
    packagingPrice: 40, discountPercent: 5, items: [{ variantId: 'v1', quantity: 2 }], pricing: DEFAULT_HAMPER_PRICING,
  }));
  expect((await screen.findByRole('status')).textContent).toContain('not visible to customers');
});

it('uses variant prices and updates the total as discount and packaging change', async () => {
  vi.mocked(fetchManagedProducts).mockResolvedValue([{ ...product, variants: [{ ...product.variants[0], price: 299 }] }]);
  render(<HamperDraftManager />);
  const select = await screen.findByLabelText('Add a product variant');
  fireEvent.change(select, { target: { value: 'v1' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add variant' }));
  const estimate = screen.getByRole('region', { name: 'Hamper price estimate' });
  expect(within(estimate).queryByText(/Hamper discount/)).toBeNull();
  fireEvent.change(screen.getByLabelText('Quantity for Charm — Pink'), { target: { value: '2' } });
  fireEvent.change(screen.getByLabelText('Item discount (%)'), { target: { value: '7' } });
  fireEvent.change(screen.getByLabelText('Packaging price (₹)'), { target: { value: '30' } });
  expect(within(estimate).getByText('₹598')).toBeTruthy();
  expect(within(estimate).getByText('−₹41')).toBeTruthy();
  expect(within(estimate).getByText('₹587')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Packaging price (₹)'), { target: { value: '' } });
  expect(within(estimate).queryByText('Estimated total')).toBeNull();
  expect(within(estimate).getByText(/Enter valid quantities/)).toBeTruthy();
});

it('estimates discounted profit with saved product costs and editable hamper expenses', async () => {
  const inputs = { timeSpent: '1', timeUnit: 'hours' as const, labourRate: '80', materialCost: '40',
    shippingCost: '100', packagingCost: '10', gstPercent: '5', targetMarginPercent: '20' };
  vi.mocked(fetchManagedProducts).mockResolvedValue([{ ...product, priceDiscoveryInputs: inputs }]);
  render(<HamperDraftManager />);
  fireEvent.change(await screen.findByLabelText('Add a product variant'), { target: { value: 'v1' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add variant' }));
  fireEvent.change(screen.getByLabelText('Quantity for Charm — Pink'), { target: { value: '2' } });
  fireEvent.change(screen.getByLabelText('Item discount (%)'), { target: { value: '10' } });
  fireEvent.change(screen.getByLabelText('Packaging price (₹)'), { target: { value: '50' } });
  const profit = screen.getByRole('region', { name: 'Hamper profit estimate' });
  expect(within(profit).getByText(/Enter packaging cost/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Packaging cost (₹)'), { target: { value: '20' } });
  fireEvent.change(screen.getByLabelText('Shipping cost (₹)'), { target: { value: '100' } });
  fireEvent.change(screen.getByLabelText('GST (%)'), { target: { value: '0' } });
  fireEvent.change(screen.getByLabelText('Payment gateway fee (%)'), { target: { value: '0' } });
  fireEvent.change(screen.getByLabelText('Marketing (%)'), { target: { value: '10' } });
  fireEvent.change(screen.getByLabelText('Returns reserve (%)'), { target: { value: '0' } });
  fireEvent.change(screen.getByLabelText('Overheads (%)'), { target: { value: '0' } });
  expect(within(profit).getByText('₹90')).toBeTruthy();
  expect(within(profit).getByText('18.0%')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Total labour cost (₹)'), { target: { value: '200' } });
  expect(within(profit).getByText('₹50')).toBeTruthy();
  expect(within(profit).getByText('10.0%')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Shipping cost (₹)'), { target: { value: '600' } });
  expect(within(profit).getByText('-90.0%')).toBeTruthy();
});

it('saves and restores editable pricing assumptions with the draft', async () => {
  const pricing = { ...DEFAULT_HAMPER_PRICING, shippingCost: 240, packagingCost: 35, marketingPercent: 12 };
  vi.mocked(fetchHamperDrafts).mockResolvedValue([{
    id: 'd1', revision: 1, name: 'Gift', description: '', packagingLabel: '',
    packagingPrice: 0, discountPercent: 0, items: [], pricing,
  }]);
  vi.mocked(saveHamperDraft).mockResolvedValue({
    id: 'd1', revision: 2, name: 'Gift', description: '', packagingLabel: '',
    packagingPrice: 0, discountPercent: 0, items: [], pricing: { ...pricing, shippingCost: 200 },
  });
  render(<HamperDraftManager />);
  fireEvent.change(await screen.findByLabelText('Choose a draft'), { target: { value: 'd1' } });
  expect(screen.getByLabelText('Shipping cost (₹)')).toHaveProperty('value', '240');
  expect(screen.getByLabelText('Marketing (%)')).toHaveProperty('value', '12');
  fireEvent.change(screen.getByLabelText('Shipping cost (₹)'), { target: { value: '200' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await waitFor(() => expect(saveHamperDraft).toHaveBeenCalledWith(expect.objectContaining({
    pricing: { ...pricing, shippingCost: 200 },
  })));
});

it('shows the chosen variant photo before and after adding it, falling back to the product photo', async () => {
  vi.mocked(fetchManagedProducts).mockResolvedValue([{ ...product, image: '/product.webp', variants: [
    { ...product.variants[0], image: '/pink.webp' },
    { ...product.variants[0], id: 'v2', name: 'Blue', image: '' },
  ] }]);
  const { container } = render(<HamperDraftManager />);
  const select = await screen.findByLabelText('Add a product variant');
  fireEvent.change(select, { target: { value: 'v1' } });
  expect(container.querySelector('img')?.getAttribute('src')).toBe('/pink.webp');
  fireEvent.click(screen.getByRole('button', { name: 'Add variant' }));
  expect(container.querySelector('img')?.getAttribute('src')).toBe('/pink.webp');
  fireEvent.change(select, { target: { value: 'v2' } });
  expect(Array.from(container.querySelectorAll('img')).map(image => image.getAttribute('src'))).toEqual(['/product.webp', '/pink.webp']);
  fireEvent.click(screen.getByRole('button', { name: 'Add variant' }));
  expect(Array.from(container.querySelectorAll('img')).map(image => image.getAttribute('src'))).toEqual(['/pink.webp', '/product.webp']);
});

it('does not show a total for unpriced or removed variants', async () => {
  vi.mocked(fetchManagedProducts).mockResolvedValue([{ ...product, price: null }]);
  vi.mocked(fetchHamperDrafts).mockResolvedValue([{
    id: 'd1', revision: 1, name: 'Gift', description: '', packagingLabel: '',
    packagingPrice: 0, discountPercent: 0, items: [{ variantId: 'v1', quantity: 1 }], pricing: DEFAULT_HAMPER_PRICING,
  }, {
    id: 'd2', revision: 1, name: 'Old gift', description: '', packagingLabel: '',
    packagingPrice: 0, discountPercent: 0, items: [{ variantId: 'removed', quantity: 1 }], pricing: DEFAULT_HAMPER_PRICING,
  }]);
  render(<HamperDraftManager />);
  const draft = await screen.findByLabelText('Choose a draft');
  fireEvent.change(draft, { target: { value: 'd1' } });
  const estimate = screen.getByRole('region', { name: 'Hamper price estimate' });
  expect(screen.getByText('Price unavailable.')).toBeTruthy();
  expect(within(estimate).queryByText('Estimated total')).toBeNull();
  fireEvent.change(draft, { target: { value: 'd2' } });
  expect(screen.getByText('Removed variant')).toBeTruthy();
  expect(screen.getByText('No photo')).toBeTruthy();
  expect(within(estimate).queryByText('Estimated total')).toBeNull();
});

it('retains the unsaved draft and reports a stale revision', async () => {
  vi.mocked(fetchHamperDrafts).mockResolvedValue([{
    id: 'd1', revision: 1, name: 'Gift', description: '', packagingLabel: '',
    packagingPrice: 0, discountPercent: 0, items: [], pricing: DEFAULT_HAMPER_PRICING,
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
    packagingPrice: 0, discountPercent: 0, items: [], pricing: DEFAULT_HAMPER_PRICING,
  }]);
  vi.spyOn(window, 'confirm').mockReturnValue(false);
  render(<HamperDraftManager />);
  fireEvent.change(await screen.findByLabelText('Hamper name'), { target: { value: 'Unsaved hamper' } });
  fireEvent.change(screen.getByLabelText('Choose a draft'), { target: { value: 'd1' } });
  expect(screen.getByLabelText('Hamper name')).toHaveProperty('value', 'Unsaved hamper');
  vi.restoreAllMocks();
});
