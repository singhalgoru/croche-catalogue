import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ProductUploadForm from './ProductUploadForm';
import ProductManager from './ProductManager';
import {
  fetchManagedProducts,
  publishProduct,
  saveProductPriceDiscoveryInputs,
  updateProduct,
} from '../../services/products';
import type { ManagedProduct } from '../../services/products';
import { suggestProductGstRate } from '../../services/productAnalysis';
import {
  loadProductDraft, saveProductDraft, clearProductDraft, EMPTY_PRODUCT_DRAFT,
  toStoredProductDraft,
} from './productDraftStore';
import {
  listSharedProductDrafts, saveSharedProductDraft, deleteSharedProductDraft,
  hydrateSharedProductDraft, migrateLocalSavedDrafts,
} from './sharedProductDrafts';
import { getProductVideoJob, uploadProductVideo } from '../../services/productVideos';
import { createDefaultPriceInputs } from './priceDiscovery';
import { createEmptyVariant } from './variantDraft';
import { mockNativeDialog } from './dialogTestSupport';
import { fetchSellerSales, type SellerSale } from '../../services/sellerSales';
import { fetchPatternProductIds } from '../../services/productPatterns';
import { createCategory } from '../../services/categories';

vi.mock('../../services/categories', () => ({ createCategory: vi.fn() }));

vi.mock('../../services/sellerSales', () => ({ fetchSellerSales: vi.fn() }));
vi.mock('../../services/productPatterns', async original => ({
  ...await original<typeof import('../../services/productPatterns')>(),
  fetchPatternProductIds: vi.fn().mockResolvedValue(new Set<string>()),
}));
vi.mock('../../services/productVideos', () => ({
  getProductVideoJob: vi.fn().mockResolvedValue(null), uploadProductVideo: vi.fn(),
  discardProductVideo: vi.fn(), previewProductVideo: vi.fn(), publishProductVideo: vi.fn(), removeProductVideo: vi.fn(),
  validateMusicFile: vi.fn(),
}));
vi.mock('../../services/products', () => ({
  fetchManagedProducts: vi.fn(), publishProduct: vi.fn(), updateProduct: vi.fn(),
  saveProductPriceDiscoveryInputs: vi.fn(), deleteProduct: vi.fn(), reorderProducts: vi.fn(),
}));
vi.mock('../../services/productAnalysis', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../services/productAnalysis')>(),
  suggestProductGstRate: vi.fn(),
}));
vi.mock('./productDraftStore', async (original) => ({
  ...await original<typeof import('./productDraftStore')>(),
  loadProductDraft: vi.fn().mockResolvedValue(null),
  saveProductDraft: vi.fn(), clearProductDraft: vi.fn(),
}));
vi.mock('./sharedProductDrafts', () => ({
  listSharedProductDrafts: vi.fn(), saveSharedProductDraft: vi.fn(), deleteSharedProductDraft: vi.fn(),
  hydrateSharedProductDraft: vi.fn(), migrateLocalSavedDrafts: vi.fn(),
}));
vi.mock('./ProductVariantManager', () => ({ default: () => null }));
vi.mock('./VariantDraftFields', () => ({
  default: ({ variants, onChange }: {
    variants: import('./variantDraft').VariantDraft[];
    onChange: (variants: import('./variantDraft').VariantDraft[]) => void;
  }) => <button type="button" onClick={() => onChange(variants.map(v => ({
    ...v, imageFile: new File(['photo'], 'photo.webp', { type: 'image/webp' }),
  })))}>Attach test photo</button>,
}));
const product: ManagedProduct = {
  id: 'test-product', name: 'Coaster', category: 'Home', description: 'A handmade coaster.',
  price: 100, showPrice: true, inStock: true, color: '#ffffff',
  image: '/coaster.webp', imagePath: 'coaster.webp', variants: [],
  published: true, materials: 'Cotton yarn',
  seoDescription: 'Handmade cotton crochet coaster.',
  publishedAt: null, createdAt: '2026-10-03T00:00:00Z',
};

let restoreDialog: () => void;
beforeEach(() => {
  vi.mocked(fetchSellerSales).mockResolvedValue([]);
  restoreDialog = mockNativeDialog();
  vi.mocked(loadProductDraft).mockResolvedValue(null);
  vi.mocked(saveProductDraft).mockResolvedValue(undefined);
  vi.mocked(migrateLocalSavedDrafts).mockResolvedValue(undefined);
  vi.mocked(listSharedProductDrafts).mockResolvedValue([]);
  vi.mocked(saveSharedProductDraft).mockImplementation(async (draft, variants, id = 'saved-draft') => ({
    ...toStoredProductDraft(draft, variants), id, version: 1,
    variants: variants.map(v => ({ ...v, imageRef: null, galleryRefs: [] })),
  } as never));
  vi.mocked(hydrateSharedProductDraft).mockImplementation(async (shared) => ({
    ...shared, variants: shared.variants.map(v => ({ ...v, imageFile: null, galleryFiles: [] })),
  } as never));
  vi.mocked(deleteSharedProductDraft).mockResolvedValue(undefined);
  vi.mocked(fetchManagedProducts).mockResolvedValue([product]);
  vi.mocked(publishProduct).mockResolvedValue(product);
  vi.mocked(updateProduct).mockResolvedValue(product);
  vi.mocked(saveProductPriceDiscoveryInputs).mockImplementation(async (savedProduct, inputs) => ({
    ...savedProduct,
    priceDiscoveryInputs: inputs,
  }));
});
afterEach(() => { cleanup(); restoreDialog(); vi.clearAllMocks(); });

describe('Product detail admin integration', () => {
  it('offers bulk Pinterest tools in Manage products for the shown variants', async () => {
    vi.mocked(fetchManagedProducts).mockResolvedValue([{ ...product, variants: [{
      id: 'pink', name: 'Pink', color: '', price: null, inStock: true, availableQuantity: 1,
      image: '/pink.webp', imagePath: '', gallery: [],
    }] }]);
    render(<ProductManager categories={['Home']} refreshKey={0} onChanged={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: /Manage products/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Bulk Pinterest photos and prompts' }));
    expect(await screen.findByLabelText('Coaster - Pink')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download selected photos and prompts' })).toBeTruthy();
    expect(screen.getByLabelText('Choose Pinterest photos')).toHaveProperty('multiple', true);
  });

  it('counts and filters products with a saved margin of at least 20%', async () => {
    vi.mocked(fetchManagedProducts).mockResolvedValue([
      { ...product, profitMarginPercent: 19.99 },
      { ...product, id: 'exact', name: 'Exact', profitMarginPercent: 20 },
      { ...product, id: 'high', name: 'High', profitMarginPercent: 35, published: false },
      { ...product, id: 'unknown', name: 'Unknown', profitMarginPercent: null },
    ]);
    render(<ProductManager categories={['Home']} refreshKey={0} onChanged={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: '2 20% or higher margin' }));
    expect(screen.getByRole('heading', { name: 'Exact' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'High' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Coaster' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Unknown' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Move Exact up' })).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: '1 0% to below 20% margin' }));
    expect(screen.getByRole('heading', { name: 'Coaster' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'High' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show all products' }));
    expect(screen.getByRole('heading', { name: 'Unknown' })).toBeTruthy();
  });

  it('counts hidden products and opens the hidden-product filter', async () => {
    vi.mocked(fetchManagedProducts).mockResolvedValue([
      product,
      { ...product, id: 'hidden', name: 'Hidden item', published: false },
      { ...product, id: 'hidden2', name: 'Hidden item two', published: false },
    ]);
    render(<ProductManager categories={['Home']} refreshKey={0} onChanged={vi.fn()} />);
    const hidden = await screen.findByRole('button', { name: '2 Hidden products' });
    expect(screen.getByRole('button', { name: /Manage products/ })).toHaveProperty('ariaExpanded', 'false');
    fireEvent.click(hidden);
    expect(screen.getByRole('heading', { name: 'Hidden item' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Hidden item two' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Coaster' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Search products'), { target: { value: 'two' } });
    expect(screen.getByRole('button', { name: '2 Hidden products' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Hidden item' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Hidden item two' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Search products'), { target: { value: '' } });
    vi.mocked(fetchManagedProducts).mockResolvedValue([product]);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByText('No products match hidden products.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Hidden products/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show all products' }));
    expect(screen.getByRole('heading', { name: 'Coaster' })).toBeTruthy();
  });

  it('hides zero-count attention and pattern cards', async () => {
    vi.mocked(fetchPatternProductIds).mockResolvedValue(new Set());
    vi.mocked(fetchManagedProducts).mockResolvedValue([{
      ...product, profitMarginPercent: 20,
      priceDiscoveryInputs: { ...createDefaultPriceInputs(), timeSpent: '0', materialCost: '0' },
    }]);
    render(<ProductManager categories={['Home']} refreshKey={0} onChanged={vi.fn()} />);
    expect(await screen.findByRole('button', { name: '1 20% or higher margin' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: '1 No pattern attached' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Missing pricing costs/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Hidden products/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^\d+ Pattern attached$/ })).toBeNull();
  });

  it('filters products by attached or missing artisan pattern', async () => {
    vi.mocked(fetchPatternProductIds).mockResolvedValue(new Set([product.id]));
    vi.mocked(fetchManagedProducts).mockResolvedValue([product, { ...product, id: 'other', name: 'Other' }]);
    render(<ProductManager categories={['Home']} refreshKey={0} onChanged={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: '1 Pattern attached' }));
    expect(screen.getByRole('heading', { name: 'Coaster' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Other' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '1 No pattern attached' }));
    expect(screen.getByRole('heading', { name: 'Other' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Coaster' })).toBeNull();
  });
  it('shows assigned SKUs read-only and finds products by SKU', async () => {
    vi.mocked(fetchManagedProducts).mockResolvedValue([{ ...product, sku: 'LUV-000001' }]);
    render(<ProductManager categories={['Home']} refreshKey={0} onChanged={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: /Manage products/ }));
    fireEvent.change(screen.getByLabelText('Search products'), { target: { value: 'luv-000001' } });
    expect(screen.getByText('SKU: LUV-000001')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'SKU' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Search products'), { target: { value: 'LUV-999999' } });
    expect(screen.queryByText('SKU: LUV-000001')).toBeNull();
  });
  it('reports a failed local draft migration while still loading shared drafts', async () => {
    vi.mocked(migrateLocalSavedDrafts).mockRejectedValueOnce(new Error('Local drafts could not be shared'));
    vi.mocked(listSharedProductDrafts).mockResolvedValueOnce([{
      id: 'shared-draft', version: 1, savedAt: Date.now(),
      draft: { name: 'Already shared' }, variants: [],
    }]);
    render(<ProductUploadForm categories={['Home']} onPublished={vi.fn()} onCategoryCreated={vi.fn()} />);
    expect(await screen.findByText('Local drafts could not be shared')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Drafts (1)' })).toBeTruthy();
  });

  it('creates and selects a category without losing the product draft', async () => {
    vi.mocked(createCategory).mockResolvedValueOnce(undefined);
    const onCategoryCreated = vi.fn();
    const { rerender } = render(<ProductUploadForm categories={['Home']} onPublished={vi.fn()} onCategoryCreated={onCategoryCreated} />);
    fireEvent.click(screen.getByRole('button', { name: /Add product/ }));
    fireEvent.change(screen.getByLabelText('Product name'), { target: { value: 'New handmade item' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add a new category' }));
    fireEvent.change(screen.getByLabelText('New category name'), { target: { value: '  Hats  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create and select category' }));
    await waitFor(() => expect(onCategoryCreated).toHaveBeenCalledWith('Hats'));
    expect(createCategory).toHaveBeenCalledWith('Hats');
    rerender(<ProductUploadForm categories={['Home', 'Hats']} onPublished={vi.fn()} onCategoryCreated={onCategoryCreated} />);
    expect(screen.getByLabelText('Category')).toHaveProperty('value', 'Hats');
    expect(screen.getByLabelText('Product name')).toHaveProperty('value', 'New handmade item');
  });

  it('reports a failed category creation without changing the product draft', async () => {
    vi.mocked(createCategory).mockRejectedValueOnce(new Error('The category already exists.'));
    const onCategoryCreated = vi.fn();
    render(<ProductUploadForm categories={['Home']} onPublished={vi.fn()} onCategoryCreated={onCategoryCreated} />);
    fireEvent.click(screen.getByRole('button', { name: /Add product/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add a new category' }));
    fireEvent.change(screen.getByLabelText('New category name'), { target: { value: 'Hats' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create and select category' }));
    expect(await screen.findByText('The category already exists.')).toBeTruthy();
    expect(screen.getByLabelText('Category')).toHaveProperty('value', 'Home');
    expect(onCategoryCreated).not.toHaveBeenCalled();
  });

  it('saves an incomplete product without publishing and reopens it from the drafts tile', async () => {
    render(<ProductUploadForm categories={['Home']} onPublished={vi.fn()} onCategoryCreated={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Add product/ }));
    fireEvent.change(screen.getByLabelText('Product name'), { target: { value: 'Work in progress' } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save draft' })).toHaveProperty('disabled', false));
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Draft saved for all admins on every device. Open Drafts to continue.')).toBeTruthy();
    expect(publishProduct).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Drafts (1)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue Work in progress' }));
    await waitFor(() => expect(screen.getByLabelText('Product name')).toHaveProperty('value', 'Work in progress'));
    expect(saveProductDraft).toHaveBeenCalledWith(expect.objectContaining({ name: 'Work in progress' }), expect.any(Array), true, 'saved-draft');
    fireEvent.change(screen.getByLabelText('Product name'), { target: { value: 'Updated work' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(saveSharedProductDraft).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: 'Updated work' }), expect.any(Array), 'saved-draft',
    ));
    expect(await screen.findByRole('button', { name: 'Drafts (1)' })).toBeTruthy();
  });

  it('keeps form values and displays explicit storage errors on failed draft save', async () => {
    vi.mocked(saveSharedProductDraft).mockRejectedValueOnce(new Error('Draft storage full'));
    render(<ProductUploadForm categories={['Home']} onPublished={vi.fn()} onCategoryCreated={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Add product/ }));
    fireEvent.change(screen.getByLabelText('Product name'), { target: { value: 'Keep me' } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save draft' })).toHaveProperty('disabled', false));
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Draft storage full')).toBeTruthy();
    expect(screen.getByLabelText('Product name')).toHaveProperty('value', 'Keep me');
    expect(publishProduct).not.toHaveBeenCalled();
  });

  it('deletes a saved draft from the quick-access list', async () => {
    vi.mocked(listSharedProductDrafts).mockResolvedValue([{
      ...toStoredProductDraft({ ...EMPTY_PRODUCT_DRAFT, name: 'Old draft' }, [createEmptyVariant('Standard')]),
      id: 'old-draft', version: 1, variants: [],
    } as never]);
    render(<ProductUploadForm categories={['Home']} onPublished={vi.fn()} onCategoryCreated={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Drafts (1)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete Old draft' }));
    await waitFor(() => expect(deleteSharedProductDraft).toHaveBeenCalledWith('old-draft'));
    expect(await screen.findByText(/No saved drafts yet/)).toBeTruthy();
  });

  it('removes the saved draft after publishing and does not recreate it on catalogue refresh failure', async () => {
    vi.mocked(loadProductDraft).mockResolvedValue({
      ...toStoredProductDraft({
        ...EMPTY_PRODUCT_DRAFT, name: 'Coaster', description: 'A handmade coaster.',
        materials: 'Cotton yarn', includedItems: 'One coaster',
      }, [{ ...createEmptyVariant('Standard'), imageFile: new File(['photo'], 'photo.webp', { type: 'image/webp' }) }]),
      savedDraftId: 'published-draft',
    });
    const refresh = vi.fn().mockRejectedValue(new Error('Offline'));
    const original = URL.createObjectURL;
    URL.createObjectURL = vi.fn().mockReturnValue('blob:draft');
    try {
      render(<ProductUploadForm categories={['Home']} onPublished={refresh} onCategoryCreated={vi.fn()} />);
      await screen.findByDisplayValue('Coaster');
      fireEvent.submit((await screen.findByRole('button', { name: 'Publish product with 1 variant' })).closest('form')!);
      await screen.findByRole('button', { name: 'Retry catalogue refresh' });
      expect(deleteSharedProductDraft).toHaveBeenCalledWith('published-draft');
      expect(publishProduct).toHaveBeenCalledTimes(1);
      expect(saveSharedProductDraft).not.toHaveBeenCalled();
    } finally {
      URL.createObjectURL = original;
    }
  });

  it('prefills unset product GST from session defaults and supports resetting them', async () => {
    render(<ProductManager categories={['Home']} refreshKey={0} onChanged={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: /Manage products/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Price discovery defaults' }));
    expect(screen.getByLabelText('Default product GST (%)')).toHaveProperty('value', '5');
    expect(screen.getByLabelText('Marketing reserve (% of net sales)')).toHaveProperty('value', '15');
    fireEvent.change(screen.getByLabelText('Marketing reserve (% of net sales)'), { target: { value: '20' } });
    fireEvent.change(screen.getByLabelText('Default product GST (%)'), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: /^Edit$/ }));
    fireEvent.click(screen.getByRole('button', { name: /Price discoveryEstimate/ }));
    expect(screen.getByLabelText('Coaster GST rate for estimate')).toHaveProperty('value', '12');
    fireEvent.click(screen.getByRole('button', { name: 'Reset defaults' }));
    expect(screen.getByLabelText('Marketing reserve (% of net sales)')).toHaveProperty('value', '15');
    expect(screen.getByLabelText('Default product GST (%)')).toHaveProperty('value', '5');
    expect(screen.getByLabelText('Coaster GST rate for estimate')).toHaveProperty('value', '5');
    fireEvent.change(screen.getByLabelText('Coaster GST rate for estimate'), { target: { value: '18' } });
    fireEvent.change(screen.getByLabelText('Default product GST (%)'), { target: { value: '12' } });
    expect(screen.getByLabelText('Coaster GST rate for estimate')).toHaveProperty('value', '18');
  });
  it('saves a changed product price and displays the confirmed value', async () => {
    vi.mocked(updateProduct).mockResolvedValue({ ...product, price: 120 });
    render(<ProductManager categories={['Home']} refreshKey={0} onChanged={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: /Manage products/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Edit$/ }));
    const saveButton = screen.getByRole('button', { name: 'Save changes' });
    expect(saveButton.parentElement?.parentElement).toBe(screen.getByRole('button', { name: 'Close Edit Coaster' }).parentElement);
    expect(saveButton.getAttribute('form')).toBe(`edit-product-${product.id}`);
    expect(saveButton).toHaveProperty('disabled', true);
    expect(saveButton.parentElement?.getAttribute('title')).toBe('No changes to save');
    fireEvent.change(screen.getByLabelText('Price (₹)'), { target: { value: '120' } });
    expect(saveButton).toHaveProperty('disabled', false);
    fireEvent.click(saveButton);
    await waitFor(() => expect(updateProduct).toHaveBeenCalledWith(product, expect.objectContaining({ price: 120 })));
    expect(await screen.findByText('Coaster was updated.')).toBeTruthy();
    expect(saveButton).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByLabelText('Price (₹)'), { target: { value: '130' } });
    expect(saveButton).toHaveProperty('disabled', false);
    fireEvent.change(screen.getByLabelText('Price (₹)'), { target: { value: '120' } });
    expect(saveButton).toHaveProperty('disabled', true);
    expect(screen.getByText('₹120')).toBeTruthy();
  });
  it('keeps the price draft and shows an error when a save is not confirmed', async () => {
    vi.mocked(updateProduct).mockRejectedValue(new Error('No product was updated. Verify your admin access.'));
    render(<ProductManager categories={['Home']} refreshKey={0} onChanged={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: /Manage products/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Edit$/ }));
    fireEvent.change(screen.getByLabelText('Price (₹)'), { target: { value: '120' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect((await screen.findByRole('alert')).textContent).toContain('No product was updated');
    expect(screen.getByLabelText('Price (₹)')).toHaveProperty('value', '120');
    expect(screen.queryByText('Coaster was updated.')).toBeNull();
  });
  it('shows all-time linked pieces sold, including hidden products, and refreshes without resetting edits', async () => {
    const sale: SellerSale = {
      id: 'sale-1', productId: product.id, productName: 'Old product name', variantName: 'Pink',
      saleDate: '2025-01-01', channel: 'offline', quantity: 3, unitPrice: 100, gstPercent: 0,
      materialCost: 0, labourCost: 0, packagingCost: 0, shippingCost: 0,
      gatewayFeePercent: 0, gatewayFeeGstPercent: 18, notes: '', createdAt: '2025-01-01T00:00:00Z',
    };
    vi.mocked(fetchManagedProducts).mockResolvedValue([
      { ...product, published: false }, { ...product, id: 'other', name: 'Other' },
    ]);
    vi.mocked(fetchSellerSales).mockResolvedValue([
      sale, { ...sale, id: 'second', variantName: 'White', channel: 'online', quantity: 4, saleDate: '2026-10-09' },
      { ...sale, id: 'manual', productId: null, productName: product.name, quantity: 99 },
    ]);
    const onChanged = vi.fn();
    const view = render(<ProductManager categories={['Home']} refreshKey={0} salesRefreshKey={0} onChanged={onChanged} />);
    fireEvent.click(await screen.findByRole('button', { name: /Manage products/ }));
    expect(await screen.findByLabelText('Coaster pieces sold')).toHaveProperty('textContent', 'Pieces sold (all time): 7');
    expect(screen.getByLabelText('Other pieces sold')).toHaveProperty('textContent', 'Pieces sold (all time): 0');
    fireEvent.click(screen.getAllByRole('button', { name: /^Edit$/ })[0]);
    fireEvent.change(screen.getByLabelText('Product name'), { target: { value: 'Unsaved edit' } });
    vi.mocked(fetchSellerSales).mockResolvedValue([{ ...sale, quantity: 2 }]);
    view.rerender(<ProductManager categories={['Home']} refreshKey={0} salesRefreshKey={1} onChanged={onChanged} />);
    await waitFor(() => expect(screen.getByLabelText('Coaster pieces sold').textContent).toBe('Pieces sold (all time): 2'));
    expect(screen.getByLabelText('Product name')).toHaveProperty('value', 'Unsaved edit');
    expect(fetchManagedProducts).toHaveBeenCalledTimes(1);
  });

  it('reports sold-count load failures rather than claiming zero sales', async () => {
    vi.mocked(fetchSellerSales).mockRejectedValue(new Error('Unable to load sales: network failed'));
    render(<ProductManager categories={['Home']} refreshKey={0} onChanged={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: /Manage products/ }));
    await waitFor(() => expect(screen.getByLabelText('Coaster pieces sold').textContent).toContain('Unavailable'));
    expect(screen.getByRole('alert').textContent).toContain('network failed');
    vi.mocked(fetchSellerSales).mockResolvedValue([]);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(screen.getByLabelText('Coaster pieces sold').textContent).toBe('Pieces sold (all time): 0'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('opens the negative-margin filter and excludes zero and positive margins', async () => {
    vi.mocked(fetchManagedProducts).mockResolvedValue([
      { ...product, profitMarginPercent: -0.01 },
      { ...product, id: 'zero', name: 'Zero', profitMarginPercent: 0 },
      { ...product, id: 'positive', name: 'Positive', profitMarginPercent: 10 },
    ]);
    render(<ProductManager categories={['Home']} refreshKey={0} onChanged={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: '1 Negative margin' }));
    expect(screen.getByRole('heading', { name: 'Coaster' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Zero' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Positive' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Move Coaster up' })).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: '2 0% to below 20% margin' }));
    expect(screen.getByRole('heading', { name: 'Zero' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Positive' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Coaster' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show all products' }));
    expect(screen.getByRole('heading', { name: 'Positive' })).toBeTruthy();
  });

  it('filters attention groups from the collapsed manager and combines them with search', async () => {
    const pricedProduct: ManagedProduct = {
      ...product, profitMarginPercent: 19.99,
      priceDiscoveryInputs: {
        ...createDefaultPriceInputs(), timeSpent: '0', materialCost: '0',
      },
    };
    vi.mocked(fetchManagedProducts).mockResolvedValue([
      pricedProduct,
      { ...product, id: 'bunny', name: 'Bunny', profitMarginPercent: 35, inStock: false },
    ]);
    render(<ProductManager categories={['Home']} refreshKey={0} onChanged={vi.fn()} />);
    const lowMargin = await screen.findByRole('button', { name: '1 0% to below 20% margin' });
    expect(screen.getByRole('button', { name: /Manage products/ })).toHaveProperty('ariaExpanded', 'false');
    fireEvent.click(lowMargin);
    expect(screen.getByRole('heading', { name: 'Coaster' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Bunny' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Move Coaster up' })).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByLabelText('Search products'), { target: { value: 'Bunny' } });
    expect(screen.getByText(/No products need attention/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '1 Missing pricing costs' }));
    expect(screen.getByLabelText('Search products')).toHaveProperty('value', '');
    expect(screen.getByRole('heading', { name: 'Bunny' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '1 Low / out of stock' }));
    expect(screen.getByText(/Product marked out of stock/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show all products' }));
    expect(screen.getByRole('heading', { name: 'Coaster' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Bunny' })).toBeTruthy();
  });

  it('shows prominent profit margin and a 20 percent suggested price without changing the product', async () => {
    vi.mocked(fetchManagedProducts).mockResolvedValue([{
      ...product,
      profitMarginPercent: 20,
      priceDiscoveryInputs: {
        timeSpent: '1', timeUnit: 'hours', materialCost: '50',
        shippingCost: '100', packagingCost: '10', gstPercent: '5', targetMarginPercent: '60',
      },
    }]);
    render(<ProductManager categories={['Home']} refreshKey={0} onChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Manage products/ }));
    const margin = await screen.findByLabelText('Coaster profit margin');
    expect(margin.textContent).toContain('Profit margin: 20.0%');
    expect(margin.textContent).not.toContain('Saved');
    expect(screen.getByText('Profit margin: 20.0%').className).toContain('text-base');
    expect(screen.getByLabelText('Coaster suggested price for minimum 20% margin').textContent).toContain('₹517');
    expect(screen.getByText('GST included · Estimate for 1 piece')).toBeTruthy();
    expect(updateProduct).not.toHaveBeenCalled();
  });

  it('explains missing cost data instead of guessing the minimum-margin price', async () => {
    render(<ProductManager categories={['Home']} refreshKey={0} onChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Manage products/ }));
    expect((await screen.findByLabelText('Coaster suggested price for minimum 20% margin')).textContent)
      .toContain('Complete valid time, cost and GST inputs');
  });

  it('opens product entry in a dialog and retains entered details when closed and reopened', async () => {
    render(<ProductUploadForm categories={['Home']} onPublished={vi.fn()} onCategoryCreated={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Add product/ }));
    expect(screen.getByRole('dialog', { name: 'Add product' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Product name'), { target: { value: 'Rose' } });
    expect(screen.getByLabelText('Materials')).toHaveProperty('required', true);
    expect(screen.getByLabelText("What's included")).toHaveProperty('required', true);
    expect(screen.getByLabelText('Dimensions')).toHaveProperty('required', false);
    for (const label of ['Product name', 'Category', 'Description', 'Materials', "What's included",
      'Minimum order quantity (pieces)']) {
      expect(screen.getByLabelText(label)).toHaveProperty('required', true);
    }
    const priceInput = screen.getByLabelText('Price (₹)');
    expect(priceInput.closest('label')?.querySelector('.text-red-600')).toBeNull();
    fireEvent.click(screen.getByLabelText('Show this price in the catalogue'));
    expect(priceInput.closest('label')?.querySelector('.text-red-600')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close Add product' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Add product/ }));
    expect(screen.getByLabelText('Product name')).toHaveProperty('value', 'Rose');
    fireEvent.click(screen.getByRole('button', { name: 'Attach test photo' }));
    const form = screen.getByRole('button', { name: 'Publish product with 1 variant' }).closest('form');
    if (!form) throw new Error('Missing product upload form');
    fireEvent.submit(form);
    expect(screen.getByRole('alert').textContent).toContain('description');
    expect(publishProduct).not.toHaveBeenCalled();
  });

  it('discovers a GST-inclusive price for a new product and publishes saved costs, overrides and minimum quantity', async () => {
    vi.mocked(publishProduct).mockResolvedValueOnce({ ...product, sku: 'LUV-000001' });
    render(<ProductUploadForm categories={['Home']} onPublished={vi.fn().mockResolvedValue(undefined)} onCategoryCreated={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Add product/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Attach test photo' }));
    fireEvent.change(screen.getByLabelText('Product name'), { target: { value: 'Coaster' } });
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'A handmade coaster.' } });
    fireEvent.change(screen.getByLabelText('Materials'), { target: { value: 'Cotton yarn' } });
    fireEvent.change(screen.getByLabelText("What's included"), { target: { value: 'One coaster' } });
    fireEvent.click(screen.getByRole('button', { name: /Price discovery/ }));
    expect(screen.getByLabelText('Coaster GST rate for estimate')).toHaveProperty('value', '5');
    fireEvent.change(screen.getByLabelText('Coaster time spent'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Coaster materials cost'), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Suggest price' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use in product editor' }));
    expect(Number((screen.getByLabelText('Price (₹)') as HTMLInputElement).value)).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('Price (₹)'), { target: { value: '400' } });
    fireEvent.change(screen.getByLabelText('Minimum order quantity (pieces)'), { target: { value: '3' } });
    const form = screen.getByRole('button', { name: 'Publish product with 1 variant' }).closest('form');
    if (!form) throw new Error('Missing product upload form');
    fireEvent.submit(form);
    await waitFor(() => expect(publishProduct).toHaveBeenCalled());
    expect(vi.mocked(publishProduct).mock.calls[0][0]).toMatchObject({
      price: 400, showPrice: true, minimumOrderQuantity: 3, gstPercent: 5,
      profitMarginPercent: expect.closeTo(4.6525, 2),
      priceDiscoveryInputs: { timeSpent: '1', timeUnit: 'hours', materialCost: '50',
        shippingCost: '100', packagingCost: '10', gstPercent: '5', targetMarginPercent: '20' },
    });
    expect(saveProductPriceDiscoveryInputs).not.toHaveBeenCalled();
    expect(await screen.findByText(/was published to the catalogue\. SKU: LUV-000001\./)).toBeTruthy();
  });

  it('keeps incomplete pricing in the draft and prevents publishing until it is completed', async () => {
    render(<ProductUploadForm categories={['Home']} onPublished={vi.fn()} onCategoryCreated={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Add product/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Attach test photo' }));
    fireEvent.change(screen.getByLabelText('Product name'), { target: { value: 'Coaster' } });
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'A handmade coaster.' } });
    fireEvent.change(screen.getByLabelText('Materials'), { target: { value: 'Cotton yarn' } });
    fireEvent.change(screen.getByLabelText("What's included"), { target: { value: 'One coaster' } });
    fireEvent.click(screen.getByRole('button', { name: /Price discovery/ }));
    fireEvent.change(screen.getByLabelText('Coaster time spent'), { target: { value: '2' } });
    const form = screen.getByRole('button', { name: 'Publish product with 1 variant' }).closest('form');
    if (!form) throw new Error('Missing product upload form');
    fireEvent.submit(form);
    expect(await screen.findByText('Complete the price discovery cost and time fields before publishing.')).toBeTruthy();
    expect(publishProduct).not.toHaveBeenCalled();
  });

  it('restores draft pricing and surfaces explicit draft-save failures', async () => {
    vi.mocked(loadProductDraft).mockResolvedValue({
      draft: { ...EMPTY_PRODUCT_DRAFT, name: 'Coaster', minimumOrderQuantity: 3,
        priceDiscoveryInputs: { ...createDefaultPriceInputs(), timeSpent: '2', materialCost: '80' } },
      variants: [createEmptyVariant('Standard')], savedAt: Date.now(),
    });
    render(<ProductUploadForm categories={['Home']} onPublished={vi.fn()} onCategoryCreated={vi.fn()} />);
    await waitFor(() => expect(screen.getByLabelText('Product name')).toHaveProperty('value', 'Coaster'));
    fireEvent.click(await screen.findByRole('button', { name: /Price discovery/ }));
    expect(screen.getByLabelText('Coaster time spent')).toHaveProperty('value', '2');
    expect(screen.getByLabelText('Minimum order quantity (pieces)')).toHaveProperty('value', '3');
    vi.mocked(saveProductDraft).mockRejectedValueOnce(new Error('Draft storage full'));
    fireEvent.click(screen.getByRole('button', { name: 'Save values in draft' }));
    expect(await screen.findByText('Draft storage full')).toBeTruthy();
    expect(publishProduct).not.toHaveBeenCalled();
  });

  it('includes optional details when publishing a new product', async () => {
    render(<ProductUploadForm categories={['Home']} onPublished={vi.fn().mockResolvedValue(undefined)} onCategoryCreated={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Add product/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Attach test photo' }));
    fireEvent.change(screen.getByLabelText('Product name'), { target: { value: 'Coaster' } });
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'A handmade coaster.' } });
    fireEvent.change(screen.getByLabelText('SEO description'), { target: { value: 'Handmade cotton crochet coaster.' } });
    fireEvent.change(screen.getByLabelText('Materials'), { target: { value: 'Cotton yarn' } });
    fireEvent.change(screen.getByLabelText('Dimensions'), { target: { value: 'Approx. 10 cm' } });
    fireEvent.change(screen.getByLabelText("What's included"), { target: { value: 'One coaster' } });
    fireEvent.change(screen.getByLabelText('Care instructions'), { target: { value: 'Gentle hand wash' } });
    const form = screen.getByRole('button', { name: 'Publish product with 1 variant' }).closest('form');
    if (!form) throw new Error('Missing product upload form');
    fireEvent.submit(form);
    await waitFor(() => expect(publishProduct).toHaveBeenCalled());
    expect(vi.mocked(publishProduct).mock.calls[0][0]).toMatchObject({
      materials: 'Cotton yarn', dimensions: 'Approx. 10 cm',
      seoDescription: 'Handmade cotton crochet coaster.',
      includedItems: 'One coaster', careInstructions: 'Gentle hand wash',
    });
  });

  it('hands a newly saved product directly to video upload without recreating it after a video error', async () => {
    render(<ProductUploadForm categories={['Home']} onPublished={vi.fn().mockResolvedValue(undefined)} onCategoryCreated={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Add product/ }));
    expect(screen.getByRole('region', { name: 'Making video for new product' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Browse video' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Attach test photo' }));
    for (const [label, value] of [['Product name', 'Coaster'], ['Description', 'A handmade coaster.'],
      ['Materials', 'Cotton yarn'], ["What's included", 'One coaster']]) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    fireEvent.submit(screen.getByRole('button', { name: 'Publish product then add video' }).closest('form')!);
    expect(await screen.findByRole('heading', { name: 'Add a making video for Coaster' })).toBeTruthy();
    expect(clearProductDraft).toHaveBeenCalled();
    expect(publishProduct).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(getProductVideoJob).toHaveBeenCalledWith(product.id));
    const input = screen.getByLabelText('Upload or replace making video') as HTMLInputElement;
    await waitFor(() => expect(input.disabled).toBe(false));
    const video = new File(['video'], 'video.mp4', { type: 'video/mp4' });
    vi.mocked(uploadProductVideo).mockRejectedValueOnce(new Error('Music upload failed; discard draft and retry.'));
    fireEvent.change(input, { target: { files: [video] } });
    expect((await screen.findByRole('alert')).textContent).toContain('Music upload failed');
    expect(uploadProductVideo).toHaveBeenCalledWith(product.id, video, { source: 'brand' }, expect.any(Function));
    expect(publishProduct).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Publish product then add video' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add another product' }));
    expect(screen.getByLabelText('Product name')).toHaveProperty('value', '');
    expect(screen.getByRole('button', { name: 'Publish product then add video' })).toBeTruthy();
  });

  it('keeps the saved product handoff when catalogue refresh fails and retries only the refresh', async () => {
    const onPublished = vi.fn().mockRejectedValueOnce(new Error('Refresh offline')).mockResolvedValue(undefined);
    render(<ProductUploadForm categories={['Home']} onPublished={onPublished} onCategoryCreated={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Add product/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Attach test photo' }));
    for (const [label, value] of [['Product name', 'Coaster'], ['Description', 'A handmade coaster.'],
      ['Materials', 'Cotton yarn'], ["What's included", 'One coaster']]) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    fireEvent.submit(screen.getByRole('button', { name: 'Publish product with 1 variant' }).closest('form')!);
    expect((await screen.findByRole('alert')).textContent).toContain('Product was published');
    expect(screen.getByRole('heading', { name: 'Add a making video for Coaster' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry catalogue refresh' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Retry catalogue refresh' })).toBeNull());
    expect(onPublished).toHaveBeenCalledTimes(2);
    expect(publishProduct).toHaveBeenCalledTimes(1);
  });

  it('loads existing details and includes edits when saving', async () => {
    render(<ProductManager categories={['Home']} refreshKey={0} onChanged={vi.fn().mockResolvedValue(undefined)} />);
    await waitFor(() => expect(fetchManagedProducts).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: /Manage products/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Edit$/ }));
    expect(screen.getByLabelText('Materials')).toHaveProperty('value', 'Cotton yarn');
    expect(screen.getByLabelText('SEO description')).toHaveProperty('value', product.seoDescription);
    fireEvent.change(screen.getByLabelText('SEO description'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText("What's included"), { target: { value: 'Set of two' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(updateProduct).toHaveBeenCalled());
    expect(vi.mocked(updateProduct).mock.calls[0][1]).toMatchObject({
      materials: 'Cotton yarn', includedItems: 'Set of two', dimensions: '', careInstructions: '',
      seoDescription: '',
    });
  });

  it('calculates an indicative price and places it in the editor without saving automatically', async () => {
    const onPricingChanged = vi.fn();
    render(<ProductManager categories={['Home']} refreshKey={0} onChanged={vi.fn().mockResolvedValue(undefined)}
      onPricingChanged={onPricingChanged} />);
    await waitFor(() => expect(fetchManagedProducts).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: /Manage products/ }));
    fireEvent.click(screen.getByRole('button', { name: /Estimate costs and a selling price/ }));
    expect(screen.getByLabelText('Coaster packaging cost')).toHaveProperty('value', '10');
    expect(screen.getByLabelText('Coaster target profit margin')).toHaveProperty('value', '20');
    fireEvent.change(screen.getByLabelText('Coaster target profit margin'), { target: { value: '45' } });
    fireEvent.change(screen.getByLabelText('Coaster time spent'), { target: { value: '120' } });
    fireEvent.change(screen.getByLabelText('Coaster time unit'), { target: { value: 'minutes' } });
    fireEvent.change(screen.getByLabelText('Coaster materials cost'), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save values for this product' }));
    await waitFor(() => expect(saveProductPriceDiscoveryInputs).toHaveBeenCalledWith(
      product,
      expect.objectContaining({
        timeSpent: '120',
        timeUnit: 'minutes',
        materialCost: '100',
        shippingCost: '100',
        packagingCost: '10',
        gstPercent: '5',
        targetMarginPercent: '45',
      }),
    ));
    expect(await screen.findByText('Price discovery values saved for this product.')).toBeTruthy();
    expect(onPricingChanged).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Suggest price' })).toBeTruthy();
    vi.mocked(suggestProductGstRate).mockResolvedValue({
      source: 'GST Accelerator HSN lookup · CBIC-sourced rates',
      candidates: [{
        hsnCode: '580810',
        hsnDescription: 'Hand-made braids in the piece',
        gstRate: 5,
        igstRate: 5,
        cgstRate: 2.5,
        sgstRate: 2.5,
        cessRate: 0,
        confidence: 0.84,
        notificationRef: '09/2025-CT(Rate)',
        conditionApplied: 'No additional conditions',
        conditionWarning: null,
        needsReview: true,
      }],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Get GST rate & HSN' }));
    expect(await screen.findByText('HSN 580810 — Hand-made braids in the piece')).toBeTruthy();
    expect(screen.getByText(/Match confidence 84%/)).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Use 5% GST rate in estimate' }));
    fireEvent.click(screen.getByRole('button', { name: 'Suggest price' }));
    expect(await screen.findByText('Suggested customer price: ₹1,545 including GST')).toBeTruthy();
    const sellingPrice = screen.getByLabelText('Coaster customer price including GST');
    fireEvent.change(sellingPrice, { target: { value: '1100' } });
    expect(screen.getByText('Product profit margin')).toBeTruthy();
    expect(screen.getByText('33.8%')).toBeTruthy();
    expect(screen.getByText('Product profit margin').parentElement?.className).toContain('text-green-800');
    fireEvent.change(sellingPrice, { target: { value: '400' } });
    expect(screen.getByText('Product profit margin').parentElement?.className).toContain('text-red-800');
    fireEvent.change(sellingPrice, { target: { value: '1100' } });
    expect(screen.getByText('₹354')).toBeTruthy();
    fireEvent.change(sellingPrice, { target: { value: '' } });
    expect(screen.getByLabelText('Coaster customer price including GST')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Use in product editor' })).toHaveProperty('disabled', true);
    fireEvent.change(sellingPrice, { target: { value: '1100' } });
    fireEvent.click(screen.getByRole('button', { name: 'Use in product editor' }));
    expect(screen.getByLabelText('Price (₹)')).toHaveProperty('value', '1100');
    expect(updateProduct).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Price (₹)'), { target: { value: '1200' } });
    expect(screen.getByLabelText('Coaster price override GST and margin').textContent)
      .toContain('₹57 GST is included');
    expect(screen.getByLabelText('Coaster price override GST and margin').textContent)
      .toContain('gateway fee: ₹35');
    expect(screen.getByLabelText('Coaster price override GST and margin').textContent)
      .toContain('37.0%');
    vi.mocked(updateProduct).mockResolvedValueOnce({
      ...product,
      price: 1200,
      profitMarginPercent: 37.0275,
      gstPercent: 5,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(updateProduct).toHaveBeenCalled());
    expect(vi.mocked(updateProduct).mock.calls.at(-1)?.[1].profitMarginPercent).toBeCloseTo(37.0275, 2);
    expect(vi.mocked(updateProduct).mock.calls.at(-1)?.[1].gstPercent).toBe(5);
    expect((await screen.findByLabelText('Coaster profit margin')).textContent).toContain('37.0%');
    expect(screen.getByText(/Profit margin: 37.0%/).className).toContain('text-green-800');
    expect((await screen.findByLabelText('Coaster profit margin')).textContent).toContain('GST 5% (₹57 included)');
    expect(suggestProductGstRate).toHaveBeenCalledWith({
      name: 'Coaster', category: 'Home', description: 'A handmade coaster.',
      materials: 'Cotton yarn', includedItems: '',
    });
  });

  it('starts each product at an independently editable 5% GST estimate', async () => {
    const secondProduct: ManagedProduct = {
      ...product,
      id: 'second-product',
      name: 'Bunny',
      category: 'Toys',
      description: 'A crochet bunny toy.',
      profitMarginPercent: 52,
      priceDiscoveryInputs: {
        timeSpent: '3',
        timeUnit: 'hours',
        materialCost: '160',
        shippingCost: '90',
        packagingCost: '12',
        gstPercent: '12',
        targetMarginPercent: '52',
      },
    };
    vi.mocked(fetchManagedProducts).mockResolvedValue([product, secondProduct]);
    render(<ProductManager categories={['Home', 'Toys']} refreshKey={0} onChanged={vi.fn().mockResolvedValue(undefined)} />);
    await waitFor(() => expect(fetchManagedProducts).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: /Manage products/ }));

    fireEvent.click(screen.getAllByRole('button', { name: /Price discovery/ })[1]);
    const coasterRate = screen.getByLabelText('Coaster GST rate for estimate');
    expect(screen.getByLabelText('Coaster target profit margin')).toHaveProperty('value', '20');
    expect(coasterRate).toHaveProperty('value', '5');
    fireEvent.change(coasterRate, { target: { value: '12' } });

    fireEvent.click(screen.getAllByRole('button', { name: /Price discovery/ })[1]);
    fireEvent.click(screen.getAllByRole('button', { name: /Price discovery/ })[2]);
    const bunnyRate = screen.getByLabelText('Bunny GST rate for estimate');
    expect(bunnyRate).toHaveProperty('value', '12');
    expect(screen.getByLabelText('Bunny target profit margin')).toHaveProperty('value', '52');
    expect(screen.getByLabelText('Bunny time spent')).toHaveProperty('value', '3');
    expect(screen.getByLabelText('Bunny materials cost')).toHaveProperty('value', '160');
    expect(screen.getByLabelText('Bunny shipping cost')).toHaveProperty('value', '90');
    expect(screen.getByLabelText('Bunny packaging cost')).toHaveProperty('value', '12');
    fireEvent.click(screen.getAllByRole('button', { name: /Price discovery/ })[1]);
    expect(screen.getByLabelText('Coaster GST rate for estimate')).toHaveProperty('value', '12');
  });
});
