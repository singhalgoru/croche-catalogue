import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setCategoryVisibility } from '../../services/categories';
import CategoryManager from './CategoryManager';

vi.mock('../../services/categories', () => ({
  createCategory: vi.fn(), deleteCategory: vi.fn(), renameCategory: vi.fn(),
  updateCategoryPresentation: vi.fn(), setCategoryVisibility: vi.fn(),
}));
vi.mock('./SeasonalCategoryEditor', () => ({ default: () => <div>Category editor open</div> }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(setCategoryVisibility).mockResolvedValue(undefined);
});
afterEach(cleanup);

it('shows plus when collapsed and minus when expanded', () => {
  render(<CategoryManager categories={[]} onChanged={vi.fn()} />);
  const toggle = screen.getByRole('button', { name: /Manage categories/ });
  const icon = toggle.querySelector('[aria-hidden="true"]');
  expect(icon?.textContent).toBe('+');
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(toggle);
  expect(icon?.textContent).toBe('−');
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(toggle);
  expect(icon?.textContent).toBe('+');
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
});

it('shows sub-collections inside their parent category cards', () => {
  const categories = [
    { name: 'Hair', priority: 1, subcollections: [{ id: 'one', slug: 'roses', title: 'Roses', description: 'Roses', visible: true, productIds: ['p1'], coverImage: '', metaTitle: '', questions: [] }] },
    { name: 'Bags', priority: 2 },
    { name: 'Festive', priority: 3, isSeasonal: true },
  ];
  render(<CategoryManager categories={categories} onChanged={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /Manage categories/ }));
  const hair = screen.getByRole('region', { name: 'Sub-collections for Hair' });
  const bags = screen.getByRole('region', { name: 'Sub-collections for Bags' });
  expect(within(hair).getByRole('button', { name: 'Edit Roses' })).toBeTruthy();
  expect(within(hair).getByRole('button', { name: 'Add sub-collection to Hair' })).toBeTruthy();
  expect(within(bags).queryByRole('button', { name: 'Edit Roses' })).toBeNull();
  expect(screen.queryByRole('region', { name: 'Sub-collections for Festive' })).toBeNull();
  fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0]);
  expect(screen.getAllByRole('region', { name: 'Sub-collections for Hair' })).toHaveLength(1);
});

it('hides and restores regular and seasonal categories without removing products', async () => {
  const changed = vi.fn().mockResolvedValue(undefined);
  const categories = [
    { name: 'Bags', priority: 1, visible: true },
    { name: 'Festive', priority: 2, isSeasonal: true, visible: false, productIds: ['p1'] },
  ];
  const { rerender } = render(<CategoryManager categories={categories} onChanged={changed} />);
  fireEvent.click(screen.getByRole('button', { name: /Manage categories/ }));
  expect(screen.getByText('Regular · Visible')).toBeTruthy();
  expect(screen.getByText('Seasonal · Hidden · 1 products')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Hide Bags category' }));
  await waitFor(() => expect(setCategoryVisibility).toHaveBeenCalledWith('Bags', false));
  await screen.findByText('“Bags” is hidden.');
  expect(changed).toHaveBeenCalledOnce();
  rerender(<CategoryManager categories={[{ ...categories[0], visible: false }, categories[1]]} onChanged={changed} />);
  fireEvent.click(screen.getByRole('button', { name: 'Show Bags category' }));
  await waitFor(() => expect(setCategoryVisibility).toHaveBeenCalledWith('Bags', true));
  await screen.findByText('“Bags” is visible.');
  fireEvent.click(screen.getByRole('button', { name: 'Show Festive category' }));
  await waitFor(() => expect(setCategoryVisibility).toHaveBeenCalledWith('Festive', true));
});

it('shows save failures and prevents visibility changes while the category editor is open', async () => {
  vi.mocked(setCategoryVisibility).mockRejectedValue(new Error('Database unavailable'));
  render(<CategoryManager categories={[{ name: 'Bags', priority: 1 }]} onChanged={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /Manage categories/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Hide Bags category' }));
  expect(await screen.findByText('Database unavailable')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Edit image & overview' }));
  expect(screen.getByRole('button', { name: 'Hide Bags category' })).toHaveProperty('disabled', true);
});

it('focuses and scrolls to the category editor when opened or selected again', () => {
  const scroll = vi.fn();
  const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scroll });
  try {
    render(<CategoryManager categories={[{ name: 'Bags', priority: 1 }]} onChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Manage categories/ }));
    const edit = screen.getByRole('button', { name: 'Edit image & overview' });
    fireEvent.click(edit);
    const panel = screen.getByRole('region', { name: 'Edit Bags category' });
    expect(document.activeElement).toBe(panel);
    expect(scroll).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
    edit.focus();
    fireEvent.click(edit);
    expect(document.activeElement).toBe(panel);
    expect(scroll).toHaveBeenCalledTimes(2);
  } finally {
    if (original) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', original);
    else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  }
});
