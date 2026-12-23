import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ProductPatternLibrary from './ProductPatternLibrary';

const { list, download } = vi.hoisted(() => ({ list: vi.fn(), download: vi.fn() }));
vi.mock('../../services/productPatterns', () => ({ listProductPatterns: list, downloadProductPattern: download }));
const pattern = { product_id: 'product', product_name: 'Lotus flower', revision: 'revision', filename: 'Lotus.docx',
  pdf_filename: 'Lotus.pdf', size: 1024, pdf_size: 2048, language: 'hi', updated_at: '2026-12-23T00:00:00Z' };
beforeEach(() => {
  vi.resetAllMocks();
  list.mockResolvedValue([pattern]);
  download.mockResolvedValue(undefined);
});
afterEach(cleanup);

it('shows existing patterns, searches product names and filenames, and downloads the exact saved revision', async () => {
  render(<ProductPatternLibrary active />);
  await screen.findByText('Lotus flower');
  expect(screen.getByText('Word: Lotus.docx (1.0 KiB)')).toBeTruthy();
  expect(screen.getByText('PDF: Lotus.pdf (2.0 KiB)')).toBeTruthy();
  expect(download).not.toHaveBeenCalled();
  const search = screen.getByLabelText('Search product patterns');
  fireEvent.change(search, { target: { value: '  LOTUS.PDF  ' } });
  expect(screen.getByText('Lotus flower')).toBeTruthy();
  fireEvent.change(search, { target: { value: 'missing' } });
  expect(screen.queryByText('Lotus flower')).toBeNull();
  expect(screen.getByText('No matching product patterns.')).toBeTruthy();
  fireEvent.change(search, { target: { value: 'flower' } });
  fireEvent.click(screen.getByRole('button', { name: 'Download Word pattern for Lotus flower' }));
  await waitFor(() => expect(download).toHaveBeenLastCalledWith('product', 'revision', 'word'));
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download PDF pattern for Lotus flower' }).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Download PDF pattern for Lotus flower' }));
  await waitFor(() => expect(download).toHaveBeenLastCalledWith('product', 'revision', 'pdf'));
});

it('reports load errors, retries and refreshes patterns when returning to Asset library', async () => {
  list.mockRejectedValueOnce(new Error('Patterns unavailable'));
  const { rerender } = render(<ProductPatternLibrary active />);
  expect((await screen.findByRole('alert')).textContent).toBe('Patterns unavailable');
  expect(screen.queryByText('No product patterns uploaded yet.')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh patterns' }));
  await screen.findByText('Lotus flower');
  rerender(<ProductPatternLibrary active={false} />);
  list.mockResolvedValue([]);
  expect(list).toHaveBeenCalledTimes(2);
  rerender(<ProductPatternLibrary active />);
  await screen.findByText('No product patterns uploaded yet.');
  expect(screen.queryByText('Lotus flower')).toBeNull();
});

it('reports stale revision download failures and permits refreshing before retrying', async () => {
  download.mockRejectedValueOnce(new Error('Pattern changed. Refresh before downloading.'));
  render(<ProductPatternLibrary active />);
  fireEvent.click(await screen.findByRole('button', { name: 'Download PDF pattern for Lotus flower' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Pattern changed.');
  list.mockResolvedValue([{ ...pattern, revision: 'replacement' }]);
  fireEvent.click(screen.getByRole('button', { name: 'Refresh patterns' }));
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download PDF pattern for Lotus flower' }).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Download PDF pattern for Lotus flower' }));
  await waitFor(() => expect(download).toHaveBeenLastCalledWith('product', 'replacement', 'pdf'));
});
