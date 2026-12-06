import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { removeSeasonalCategoryImages, saveSubcollection, uploadSeasonalCategoryImage } from '../../services/categories';
import { fetchManagedProducts } from '../../services/products';
import SubcollectionManager from './SubcollectionManager';
import { mockNativeDialog } from './dialogTestSupport';

vi.mock('../../services/categories', () => ({ saveSubcollection: vi.fn(), uploadSeasonalCategoryImage: vi.fn(), removeSeasonalCategoryImages: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../services/products', () => ({ fetchManagedProducts: vi.fn() }));
let restoreDialog: () => void;
beforeEach(() => { restoreDialog = mockNativeDialog(); });
afterEach(() => { cleanup(); restoreDialog(); vi.clearAllMocks(); });

it('creates a hidden draft with selected parent products and saves it', async () => {
  vi.mocked(fetchManagedProducts).mockResolvedValue([
    { id: 'one', name: 'Rose Gajra', category: 'Hair', published: true },
    { id: 'other', name: 'Bunny', category: 'Toys', published: true },
  ] as Awaited<ReturnType<typeof fetchManagedProducts>>);
  vi.mocked(saveSubcollection).mockResolvedValue('');
  const changed = vi.fn().mockResolvedValue(undefined);
  render(<SubcollectionManager category={{ name: 'Hair', priority: 1 }} onChanged={changed} />);
  fireEvent.click(screen.getByRole('button', { name: 'Add sub-collection to Hair' }));
  const editor = screen.getByRole('dialog', { name: 'New sub-collection in Hair' });
  fireEvent.change(within(editor).getByLabelText('Title'), { target: { value: 'Flower Gajras' } });
  fireEvent.change(within(editor).getByLabelText('Description'), { target: { value: 'Explore floral gajras.' } });
  expect(within(editor).getByText('URL: /collections/flower-gajras/')).toBeTruthy();
  fireEvent.click(await within(editor).findByLabelText('Rose Gajra'));
  expect(within(editor).queryByLabelText('Bunny')).toBeNull();
  fireEvent.click(within(editor).getByRole('button', { name: 'Save sub-collection' }));
  await waitFor(() => expect(saveSubcollection).toHaveBeenCalledWith('Hair', {
    parent: 'Hair', id: '', slug: 'flower-gajras', title: 'Flower Gajras',
    description: 'Explore floral gajras.', visible: false, productIds: ['one'], coverImage: '',
  }));
  expect(await screen.findByText(/Sub-collection saved/)).toBeTruthy();
  expect(changed).toHaveBeenCalledOnce();
});

it('prevents saving when products could not be loaded', async () => {
  vi.mocked(fetchManagedProducts).mockRejectedValue(new Error('Products unavailable'));
  render(<SubcollectionManager category={{ name: 'Hair', priority: 1 }} onChanged={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Add sub-collection to Hair' }));
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Gajras' } });
  fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Gajras.' } });
  expect((await screen.findByRole('alert')).textContent).toContain('Products unavailable');
  expect(screen.getByRole('button', { name: 'Save sub-collection' })).toHaveProperty('disabled', true);
});

it('closes the editor without saving when the modal is dismissed', async () => {
  vi.mocked(fetchManagedProducts).mockResolvedValue([]);
  render(<SubcollectionManager category={{ name: 'Hair', priority: 1 }} onChanged={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Add sub-collection to Hair' }));
  const dialog = screen.getByRole('dialog', { name: 'New sub-collection in Hair' });
  fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'Draft' } });
  fireEvent(dialog, new Event('cancel', { bubbles: true, cancelable: true }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(saveSubcollection).not.toHaveBeenCalled();
});

it('uploads a dedicated tile image and cleans up a replaced one after saving', async () => {
  const oldImage = 'https://images.luviacreations.com/products/admin/old.webp';
  const newImage = 'https://images.luviacreations.com/products/admin/new.webp';
  vi.mocked(fetchManagedProducts).mockResolvedValue([{ id: 'one', name: 'Rose', category: 'Hair', published: true }] as Awaited<ReturnType<typeof fetchManagedProducts>>);
  vi.mocked(uploadSeasonalCategoryImage).mockResolvedValue(newImage);
  vi.mocked(saveSubcollection).mockResolvedValue(oldImage);
  render(<SubcollectionManager category={{ name: 'Hair', priority: 1, subcollections: [{
    id: 'existing', slug: 'roses', title: 'Roses', description: 'Find roses.', visible: true,
    productIds: ['one'], coverImage: oldImage, questions: [], metaTitle: '',
  }] }} onChanged={vi.fn().mockResolvedValue(undefined)} />);
  fireEvent.click(screen.getByRole('button', { name: 'Edit Roses' }));
  expect(screen.getByRole('dialog', { name: 'Edit sub-collection in Hair' })).toBeTruthy();
  const file = new File(['image'], 'cover.png', { type: 'image/png' });
  fireEvent.change(screen.getByLabelText('Sub-collection tile image'), { target: { files: [file] } });
  await screen.findByLabelText('Rose');
  fireEvent.click(screen.getByRole('button', { name: 'Save sub-collection' }));
  await waitFor(() => expect(saveSubcollection).toHaveBeenCalledWith('Hair', expect.objectContaining({ coverImage: newImage, slug: 'roses' })));
  await waitFor(() => expect(removeSeasonalCategoryImages).toHaveBeenCalledWith([oldImage]));
});
