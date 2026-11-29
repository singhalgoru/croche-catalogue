import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import GoogleProductCategoryEditor from './GoogleProductCategoryEditor';
import { suggestGoogleProductCategory } from '../../services/productAnalysis';

vi.mock('../../services/productAnalysis', () => ({ suggestGoogleProductCategory: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const product = { id: 'product', name: 'Bunny Toy', category: 'Toys', description: 'A stuffed bunny.', published: true };

it('requires review before applying the suggestion and blocks stale product details', async () => {
  vi.mocked(suggestGoogleProductCategory).mockResolvedValue({ id: '1259', path: 'Toys > Stuffed Animals', reason: 'A filled toy.' });
  const onChange = vi.fn();
  const props = { product, changed: false, value: '', disabled: false, onChange };
  const view = render(<GoogleProductCategoryEditor {...props} />);
  expect(screen.getByText('Saved feed category: 1253 (automatic rule).')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Suggest Google category with Gemini' }));
  await screen.findByText(/Toys > Stuffed Animals/);
  expect(onChange).not.toHaveBeenCalled();
  view.rerender(<GoogleProductCategoryEditor {...props} changed />);
  expect(screen.getByRole('button', { name: 'Apply category to draft' })).toHaveProperty('disabled', true);
  view.rerender(<GoogleProductCategoryEditor {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'Apply category to draft' }));
  expect(onChange).toHaveBeenCalledWith('1259');
});

it('reports failures and blocks suggestions for unpublished products', async () => {
  vi.mocked(suggestGoogleProductCategory).mockRejectedValue(new Error('Provider unavailable'));
  const props = { product, changed: false, value: '', disabled: false, onChange: vi.fn() };
  const view = render(<GoogleProductCategoryEditor {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'Suggest Google category with Gemini' }));
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Provider unavailable'));
  view.rerender(<GoogleProductCategoryEditor {...props} product={{ ...product, published: false }} />);
  expect(screen.getByRole('button', { name: 'Suggest Google category with Gemini' })).toHaveProperty('disabled', true);
});

it('distinguishes a saved override from an unsaved draft and the automatic fallback', () => {
  const props = { product: { ...product, googleProductCategory: '1259' }, changed: false,
    value: '1259', disabled: false, onChange: vi.fn() };
  const view = render(<GoogleProductCategoryEditor {...props} />);
  expect(screen.getByText('Saved feed category: 1259 (reviewed selection).')).toBeTruthy();
  view.rerender(<GoogleProductCategoryEditor {...props} value="" />);
  expect(screen.getByText('Saved feed category: 1259 (reviewed selection).')).toBeTruthy();
  expect(screen.getByText('Draft category: 1253 (not saved yet).')).toBeTruthy();
  view.rerender(<GoogleProductCategoryEditor {...props} product={{ ...product, category: 'Unknown' }} value="" />);
  expect(screen.getByText('Saved feed category: none (no automatic rule matched).')).toBeTruthy();
});
