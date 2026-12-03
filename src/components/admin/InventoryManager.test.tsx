import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fetchManagedProducts, updateVariantInventory, type ManagedProduct } from '../../services/products';
import InventoryManager from './InventoryManager';

vi.mock('../../services/products', () => ({
  fetchManagedProducts: vi.fn(),
  updateVariantInventory: vi.fn(),
}));

const product: ManagedProduct = {
  id: 'p1', name: 'Muffler', category: 'Wearables', description: '', price: 500,
  inStock: true, color: '', image: '', imagePath: '', published: true, publishedAt: null, createdAt: '',
  variants: [
    { id: 'v1', name: 'Burgundy', color: '', price: null, inStock: true, availableQuantity: 4, image: '', imagePath: '', gallery: [] },
    { id: 'v2', name: 'Cream', color: '', price: null, inStock: true, availableQuantity: 3, image: '', imagePath: '', gallery: [] },
    { id: 'v3', name: 'Black', color: '', price: null, inStock: false, availableQuantity: 0, image: '', imagePath: '', gallery: [] },
    { id: 'v4', name: 'Blue', color: '', price: null, inStock: false, availableQuantity: 5, image: '', imagePath: '', gallery: [] },
  ],
};
const other: ManagedProduct = { ...product, id: 'p2', name: 'Bunny', variants: [{ ...product.variants[0], id: 'v5', name: 'Pink' }] };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(fetchManagedProducts).mockResolvedValue([product, other]);
  vi.mocked(updateVariantInventory).mockResolvedValue(undefined);
});
afterEach(cleanup);

it('shows labelled inventory statuses and filters by stock and variant name', async () => {
  render(<InventoryManager refreshKey={0} onChanged={vi.fn()} />);
  const muffler = await screen.findByText('Muffler');
  fireEvent.click(muffler);
  const details = muffler.closest('details')!;
  for (const label of ['In stock', 'Low stock', 'Out of stock', 'Paused']) expect(within(details).getByText(label)).toBeTruthy();
  expect(screen.getByText('7 in stock · 4 variants')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Stock status'), { target: { value: 'low' } });
  expect(screen.getByText('Muffler')).toBeTruthy();
  expect(screen.getByText('Bunny').closest('details')?.hidden).toBe(true);
  fireEvent.change(screen.getByLabelText('Stock status'), { target: { value: 'all' } });
  fireEvent.change(screen.getByLabelText('Search products or variants'), { target: { value: 'pink' } });
  expect(screen.getByText('Bunny')).toBeTruthy();
  expect(screen.getByText('Muffler').closest('details')?.hidden).toBe(true);
});

it('sorts by available product stock in both directions without losing unsaved edits', async () => {
  const hidden = { ...other, id: 'p3', name: 'Hidden bear', published: false, variants: [
    { ...other.variants[0], id: 'v6', inStock: false, availableQuantity: 20 },
  ] };
  vi.mocked(fetchManagedProducts).mockResolvedValue([other, hidden, product]);
  const { container } = render(<InventoryManager refreshKey={0} onChanged={vi.fn()} />);
  await screen.findByText('Muffler');
  const names = () => Array.from(container.querySelectorAll('details > summary'))
    .map(summary => summary.querySelector('.font-semibold')?.textContent);
  expect(names()).toEqual(['Muffler', 'Bunny', 'Hidden bear']);
  const hiddenProduct = screen.getByText('Hidden bear').closest('summary')!;
  expect(within(hiddenProduct).getByText('Hidden from shop')).toBeTruthy();
  fireEvent.click(screen.getByText('Muffler'));
  const input = screen.getByLabelText('Quantity for Muffler - Burgundy');
  fireEvent.change(input, { target: { value: '2' } });
  fireEvent.change(screen.getByLabelText('Sort by stock'), { target: { value: 'low' } });
  expect(names()).toEqual(['Hidden bear', 'Bunny', 'Muffler']);
  expect(input).toHaveProperty('value', '2');
  fireEvent.change(screen.getByLabelText('Sort by stock'), { target: { value: 'high' } });
  expect(names()).toEqual(['Muffler', 'Bunny', 'Hidden bear']);
  expect(input).toHaveProperty('value', '2');
});

it('updates the order after an inventory save', async () => {
  render(<InventoryManager refreshKey={0} onChanged={vi.fn().mockResolvedValue(undefined)} />);
  fireEvent.click(await screen.findByText('Muffler'));
  const input = screen.getByLabelText('Quantity for Muffler - Burgundy');
  fireEvent.change(input, { target: { value: '0' } });
  fireEvent.click(within(input.closest('div')!).getByRole('button', { name: 'Save' }));
  await screen.findByText('Inventory saved.');
  const details = screen.getByText('Muffler').closest('details')!;
  expect(details.previousElementSibling?.textContent).toContain('Bunny');
});

it('saves an explicit quantity using the loaded baseline and keeps paused stock paused', async () => {
  const onChanged = vi.fn().mockResolvedValue(undefined);
  render(<InventoryManager refreshKey={0} onChanged={onChanged} />);
  fireEvent.click(await screen.findByText('Muffler'));
  const row = screen.getByText('Blue').closest('div')!.parentElement!;
  fireEvent.click(within(row).getByRole('button', { name: 'Increase Muffler - Blue' }));
  const save = within(row).getByRole('button', { name: 'Save' });
  await waitFor(() => {
    expect(within(row).getByLabelText('Quantity for Muffler - Blue')).toHaveProperty('value', '6');
    expect(save).toHaveProperty('disabled', false);
  });
  fireEvent.click(save);
  await waitFor(() => expect(updateVariantInventory).toHaveBeenCalledWith(product.variants[3], 6));
  await screen.findByText('Inventory saved.');
  expect(onChanged).toHaveBeenCalledOnce();
  expect(within(row).getByText('Paused')).toBeTruthy();
});

it('preserves the entered quantity and reports a conflict without claiming success', async () => {
  vi.mocked(updateVariantInventory).mockRejectedValue(new Error('Stock changed since you started editing. Reload the latest inventory and try again.'));
  const onChanged = vi.fn();
  render(<InventoryManager refreshKey={0} onChanged={onChanged} />);
  fireEvent.click(await screen.findByText('Muffler'));
  const input = screen.getByLabelText('Quantity for Muffler - Burgundy');
  fireEvent.change(input, { target: { value: '2' } });
  const row = input.closest('div')!.parentElement!;
  fireEvent.click(within(row).getByRole('button', { name: 'Save' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Stock changed');
  expect(input).toHaveProperty('value', '2');
  expect(onChanged).not.toHaveBeenCalled();
});

it('keeps unsaved changes on reload and requires using the latest stock before saving', async () => {
  render(<InventoryManager refreshKey={0} onChanged={vi.fn()} />);
  fireEvent.click(await screen.findByText('Muffler'));
  const input = screen.getByLabelText('Quantity for Muffler - Burgundy');
  fireEvent.change(input, { target: { value: '2' } });
  vi.mocked(fetchManagedProducts).mockResolvedValue([{ ...product, variants: [
    { ...product.variants[0], availableQuantity: 3 }, ...product.variants.slice(1),
  ] }]);
  fireEvent.click(screen.getByRole('button', { name: 'Reload inventory' }));
  await screen.findByText(/Stock changed while you were editing/);
  expect(input).toHaveProperty('value', '2');
  fireEvent.click(screen.getByRole('button', { name: 'Use latest stock' }));
  expect(input).toHaveProperty('value', '3');
  expect(updateVariantInventory).not.toHaveBeenCalled();
});

it('uses refreshed stock as the baseline for a new edit', async () => {
  render(<InventoryManager refreshKey={0} onChanged={vi.fn().mockResolvedValue(undefined)} />);
  fireEvent.click(await screen.findByText('Muffler'));
  const updated = { ...product.variants[0], availableQuantity: 3 };
  vi.mocked(fetchManagedProducts).mockResolvedValue([{ ...product, variants: [updated, ...product.variants.slice(1)] }]);
  fireEvent.click(screen.getByRole('button', { name: 'Reload inventory' }));
  const input = screen.getByLabelText('Quantity for Muffler - Burgundy');
  await waitFor(() => expect(input).toHaveProperty('value', '3'));
  fireEvent.change(input, { target: { value: '2' } });
  fireEvent.click(within(input.closest('div')!).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(updateVariantInventory).toHaveBeenCalledWith(updated, 2));
  await screen.findByText('Inventory saved.');
});
