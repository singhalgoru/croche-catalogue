import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { fetchManagedProducts, type ManagedProduct } from '../../services/products';
import BulkPricingCalculator from './BulkPricingCalculator';

vi.mock('../../services/products', () => ({ fetchManagedProducts: vi.fn() }));
afterEach(cleanup);

const product: ManagedProduct = {
  id: 'p1', name: 'Rose', price: 700, showPrice: true, inStock: true, category: 'Decor', color: '',
  image: '', imagePath: '', description: '', published: true, publishedAt: null, createdAt: '',
  priceDiscoveryInputs: { timeSpent: '2', timeUnit: 'hours', labourRate: '150', materialCost: '100',
    packagingCost: '10', shippingCost: '20', gstPercent: '5', targetMarginPercent: '20' },
  variants: [{ id: 'v1', name: 'Pink', price: 800, color: '', inStock: true, availableQuantity: 5,
    image: '', imagePath: '', gallery: [], priceDiscoveryInputs: { materialCost: '150' } }],
};

it('loads product and variant costs and updates a quote without saving them', async () => {
  vi.mocked(fetchManagedProducts).mockResolvedValue([product]);
  render(<BulkPricingCalculator refreshKey={0} />);
  await screen.findByRole('option', { name: 'Rose' });
  fireEvent.change(screen.getByLabelText('Bulk product'), { target: { value: 'p1' } });
  expect(screen.getByLabelText('Amount for Labour')).toHaveProperty('value', '300');
  fireEvent.change(screen.getByLabelText('Variant'), { target: { value: 'v1' } });
  expect(screen.getByLabelText('Amount for Materials')).toHaveProperty('value', '150');
  expect(screen.getByLabelText('Offered price per unit (₹)')).toHaveProperty('value', '800');
  fireEvent.change(screen.getByLabelText('Bulk quantity'), { target: { value: '100' } });
  expect(screen.getByRole('region', { name: 'Bulk pricing result' })).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Amount for Packaging'), { target: { value: '100' } });
  fireEvent.change(screen.getByLabelText('Basis for Packaging'), { target: { value: 'order' } });
  fireEvent.click(screen.getByRole('button', { name: 'Remove Gateway fee' }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove GST on gateway fee' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add cost head' }));
  fireEvent.change(screen.getByLabelText('Cost name 8'), { target: { value: 'Labels' } });
  fireEvent.change(screen.getByLabelText('Amount for Labels'), { target: { value: '50' } });
  const result = screen.getByRole('region', { name: 'Bulk pricing result' });
  expect(within(result).getByText('Packaging: ₹100.00')).toBeTruthy();
  expect(within(result).getByText('Labels: ₹50.00')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Product GST (%)'), { target: { value: '0' } });
  expect(within(result).getByText(/Sales excluding GST:/).textContent).toContain('₹80,000.00');
  expect(product.priceDiscoveryInputs?.packagingCost).toBe('10');
});

it('requires missing costs instead of treating them as zero', async () => {
  vi.mocked(fetchManagedProducts).mockResolvedValue([{ ...product, priceDiscoveryInputs: null, variants: [] }]);
  render(<BulkPricingCalculator refreshKey={0} />);
  await screen.findByRole('option', { name: 'Rose' });
  fireEvent.change(screen.getByLabelText('Bulk product'), { target: { value: 'p1' } });
  fireEvent.change(screen.getByLabelText('Bulk quantity'), { target: { value: '100' } });
  expect(screen.queryByRole('region', { name: 'Bulk pricing result' })).toBeNull();
  expect(screen.getByRole('status').textContent).toContain('valid GST');
});
