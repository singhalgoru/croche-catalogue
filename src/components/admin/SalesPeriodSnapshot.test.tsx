import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import SalesPeriodSnapshot from './SalesPeriodSnapshot';
import type { BusinessExpense } from '../../services/businessExpenses';
import type { SellerSale } from '../../services/sellerSales';
import { mockNativeDialog } from './dialogTestSupport';

let restore: () => void;
beforeEach(() => { restore = mockNativeDialog(); });
afterEach(() => { cleanup(); restore(); });
const expense: BusinessExpense = {
  id: 'test', description: 'Ads', expenseDate: '2025-03-31',
  category: 'Advertising', amount: 25, notes: '',
};

describe('SalesPeriodSnapshot', () => {
  it('shows recorded material, labour and shipping costs for the selected year and quarters', () => {
    const sale: SellerSale = {
      id: 'sale', productId: null, productName: 'Rose', variantName: '', saleDate: '2025-03-31',
      channel: 'offline', quantity: 3, unitPrice: 200, gstPercent: 5,
      materialCost: 20, labourCost: 15, packagingCost: 5, shippingCost: 80,
      gatewayFeePercent: 0, gatewayFeeGstPercent: 18, notes: '', createdAt: '2026-01-01T00:00:00Z',
    };
    render(<SalesPeriodSnapshot sales={[sale]} expenses={[]} available initiallyExpanded />);
    fireEvent.change(screen.getByLabelText('Snapshot year'), { target: { value: '2025' } });
    for (const name of ['Year 2025 · Jan–Dec', 'Q1 · Jan–Mar 2025']) {
      fireEvent.click(screen.getByRole('button', { name: `View breakdown for ${name}` }));
      const article = within(screen.getByRole('dialog', { name: `Sales breakdown · ${name}` }));
      for (const [label, value] of [['Material cost', '₹60'], ['Labour cost', '₹45'], ['Packaging cost', '₹15'], ['Shipping cost', '₹80']]) {
        expect(article.getByText(label).parentElement?.querySelector('dd')?.textContent).toBe(value);
      }
      fireEvent.click(article.getByRole('button', { name: `Close Sales breakdown · ${name}` }));
    }
    fireEvent.click(screen.getByRole('button', { name: 'View breakdown for Q2 · Apr–Jun 2025' }));
    const empty = within(screen.getByRole('dialog', { name: 'Sales breakdown · Q2 · Apr–Jun 2025' }));
    for (const label of ['Material cost', 'Labour cost', 'Packaging cost', 'Shipping cost']) {
      expect(empty.getByText(label).parentElement?.querySelector('dd')?.textContent).toBe('₹0');
    }
  });
  it('is collapsible and allows years with expenses alone', () => {
    render(<SalesPeriodSnapshot sales={[]} expenses={[expense]} available />);
    expect(screen.getByRole('button', { name: 'Sales snapshot' })).toHaveProperty('ariaExpanded', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Sales snapshot' }));
    fireEvent.change(screen.getByLabelText('Snapshot year'), { target: { value: '2025' } });
    expect(within(screen.getByRole('article', { name: 'Year 2025 · Jan–Dec' })).getByText('-₹25')).toBeTruthy();
    const quarter = within(screen.getByRole('article', { name: 'Q1 · Jan–Mar 2025' }));
    expect(quarter.getByText('-₹25')).toBeTruthy();
    expect(quarter.getByText('Margin before business expenses: —')).toBeTruthy();
    expect(quarter.getByText('Margin after business expenses: —')).toBeTruthy();
    expect(within(screen.getByRole('article', { name: 'Q2 · Apr–Jun 2025' })).queryByText('-₹25')).toBeNull();
  });

  it('updates the selected year snapshot when expense data changes', () => {
    const { rerender } = render(<SalesPeriodSnapshot sales={[]} expenses={[expense]} available />);
    fireEvent.click(screen.getByRole('button', { name: 'Sales snapshot' }));
    fireEvent.change(screen.getByLabelText('Snapshot year'), { target: { value: '2025' } });
    rerender(<SalesPeriodSnapshot sales={[]} expenses={[{ ...expense, amount: 50 }]} available />);
    expect(within(screen.getByRole('article', { name: 'Year 2025 · Jan–Dec' })).getByText('-₹50')).toBeTruthy();
    rerender(<SalesPeriodSnapshot sales={[]} expenses={[]} available />);
    expect(screen.getByLabelText('Snapshot year')).toHaveProperty('value', '2025');
    expect(within(screen.getByRole('article', { name: 'Year 2025 · Jan–Dec' })).queryByText('-₹50')).toBeNull();
  });

  it('does not present zero totals while data is unavailable', () => {
    render(<SalesPeriodSnapshot sales={[]} expenses={[]} available={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sales snapshot' }));
    expect(screen.getByRole('status').textContent).toContain('Snapshot unavailable');
    expect(screen.queryByRole('article')).toBeNull();
  });

  it('compares profit with the preceding year and quarter, including losses and zero baselines', () => {
    const expenses = [
      { ...expense, id: 'old', expenseDate: '2024-12-01', amount: 100 },
      { ...expense, id: 'new', expenseDate: '2025-03-01', amount: 50 },
      { ...expense, id: 'q2', expenseDate: '2025-04-01', amount: 100 },
    ];
    render(<SalesPeriodSnapshot sales={[]} expenses={expenses} available initiallyExpanded />);
    fireEvent.change(screen.getByLabelText('Snapshot year'), { target: { value: '2025' } });
    const annual = within(screen.getByRole('article', { name: 'Year 2025 · Jan–Dec' }));
    expect(annual.getByText('↓ −50.0% vs year 2024').className).toContain('text-red-800');
    const q1 = within(screen.getByRole('article', { name: 'Q1 · Jan–Mar 2025' }));
    expect(q1.getByText('↑ +50.0% vs Q4 2024').className).toContain('text-green-700');
    expect(q1.getByText('vs Q4 2024: N/A (previous total is zero)')).toBeTruthy();
    const q2 = within(screen.getByRole('article', { name: 'Q2 · Apr–Jun 2025' }));
    expect(q2.getByText('↓ −100.0% vs Q1 2025').className).toContain('text-red-800');
  });

  it('highlights profit before and after expenses with correctly weighted margins', () => {
    const sale: SellerSale = {
      id: 'sale', productId: null, productName: 'Rose', variantName: '', saleDate: '2025-03-31',
      channel: 'offline', quantity: 2, unitPrice: 105, gstPercent: 5,
      materialCost: 20, labourCost: 10, packagingCost: 5, shippingCost: 10,
      gatewayFeePercent: 0, gatewayFeeGstPercent: 18, notes: '', createdAt: '',
      marketingPercent: 15, returnsReservePercent: 4, overheadPercent: 5,
    };
    render(<SalesPeriodSnapshot sales={[sale]} expenses={[{ ...expense, amount: 150 }]} available initiallyExpanded />);
    fireEvent.change(screen.getByLabelText('Snapshot year'), { target: { value: '2025' } });
    const annual = within(screen.getByRole('article', { name: 'Year 2025 · Jan–Dec' }));
    expect(annual.getByText('Estimated sales profit').parentElement?.querySelector('dd')?.textContent).toBe('₹72');
    const net = annual.getByText('Profit after business expenses').parentElement;
    expect(net?.querySelector('dd')?.textContent).toBe('-₹30');
    expect(net?.querySelector('dd')?.className).toContain('text-red-800');
    expect(annual.getByText('Margin before business expenses: 36.0%')).toBeTruthy();
    expect(annual.getByText('Margin after business expenses: -15.0%')).toBeTruthy();
    const trigger = annual.getByRole('button', { name: 'View breakdown for Year 2025 · Jan–Dec' });
    expect(annual.queryByText('Material cost')).toBeNull();
    trigger.focus();
    fireEvent.click(trigger);
    const dialogElement = screen.getByRole('dialog', { name: 'Sales breakdown · Year 2025 · Jan–Dec' });
    const dialog = within(dialogElement);
    const revenue = within(dialog.getByRole('region', { name: 'Revenue and costs' }));
    expect(revenue.getByText('Profit before allocations').parentElement?.querySelector('dd')?.textContent).toBe('₹120');
    expect(revenue.getByText('Planning allocations').parentElement?.querySelector('dd')?.textContent).toBe('₹48');
    const allocations = within(dialog.getByRole('region', { name: 'Planning allocations' }));
    for (const [label, value] of [['Marketing allocation', '₹30'], ['Returns / damage allocation', '₹8'], ['Overhead allocation', '₹10']]) {
      expect(allocations.getByText(label).parentElement?.querySelector('dd')?.textContent).toBe(value);
    }
    const expenses = within(dialog.getByRole('region', { name: 'Recorded business expenses' }));
    expect(expenses.getByText('Advertising').parentElement?.querySelector('dd')?.textContent).toBe('₹150');
    expect(expenses.getByText('Subscriptions').parentElement?.querySelector('dd')?.textContent).toBe('₹0');
    fireEvent(dialogElement, new Event('cancel', { bubbles: true, cancelable: true }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
