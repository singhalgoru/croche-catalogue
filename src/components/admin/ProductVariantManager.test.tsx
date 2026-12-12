import { createRef, useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ProductVariantManager, { type VariantEditorHandle } from './ProductVariantManager';
import { addProductVariant, addVariantGalleryImage, reduceVariantStock, recordVariantSale, setVariantMainImage, type ManagedProduct } from '../../services/products';
import VariantDraftFields from './VariantDraftFields';
import { createEmptyVariant } from './variantDraft';
import { createDefaultPriceInputs } from './priceDiscovery';
import { mockNativeDialog } from './dialogTestSupport';
import { listAdminImageAssets } from '../../services/adminImageAssets';

vi.mock('../../services/adminImageAssets', () => ({ listAdminImageAssets: vi.fn() }));

it('keeps variant pricing collapsed, auto-populates inherited costs and stages only overrides', () => {
  const ref = createRef<VariantEditorHandle>();
  const main = { ...createDefaultPriceInputs(), timeSpent: '2', materialCost: '80', labourRate: '150' };
  const { rerender } = render(<ProductVariantManager ref={ref}
    product={{ ...product, priceDiscoveryInputs: main }} onSaved={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  const toggle = screen.getByRole('button', { name: /Variant price discovery/ });
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByLabelText('Rose Pink materials cost')).toBeNull();
  fireEvent.click(toggle);
  expect(screen.getByLabelText('Rose Pink materials cost')).toHaveProperty('value', '80');
  expect(screen.getByLabelText('Rose Pink labour rate per hour')).toHaveProperty('value', '150');
  expect(ref.current?.prepare()).toEqual([]);
  fireEvent.change(screen.getByLabelText('Rose Pink materials cost'), { target: { value: '0' } });
  expect(ref.current?.prepare()[0].update.priceDiscoveryInputs).toEqual({ materialCost: '0' });
  rerender(<ProductVariantManager ref={ref}
    product={{ ...product, priceDiscoveryInputs: { ...main, shippingCost: '200' } }} onSaved={vi.fn()} />);
  expect(screen.getByLabelText('Rose Pink shipping cost')).toHaveProperty('value', '200');
  fireEvent.change(screen.getByLabelText('Rose Pink materials cost'), { target: { value: '' } });
  expect(screen.getByLabelText('Rose Pink materials cost')).toHaveProperty('value', '80');
  expect(ref.current?.prepare()).toEqual([]);
});

it('restores main-product values for saved variant overrides and applies a recommendation only to that variant', () => {
  const ref = createRef<VariantEditorHandle>();
  render(<ProductVariantManager ref={ref} product={{ ...product,
    priceDiscoveryInputs: { ...createDefaultPriceInputs(), timeSpent: '1', materialCost: '50' },
    variants: [{ ...product.variants[0], priceDiscoveryInputs: { materialCost: '150' } }],
  }} onSaved={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  fireEvent.click(screen.getByRole('button', { name: /Variant price discovery/ }));
  expect(screen.getByLabelText('Rose Pink materials cost')).toHaveProperty('value', '150');
  fireEvent.click(screen.getByRole('button', { name: 'Use main product price discovery values' }));
  expect(screen.getByLabelText('Rose Pink materials cost')).toHaveProperty('value', '50');
  fireEvent.click(screen.getByRole('button', { name: 'Suggest price' }));
  expect(screen.queryByRole('button', { name: 'Save values for this product' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Use variant price' }));
  expect(ref.current?.prepare()[0].update).toEqual(expect.objectContaining({ price: expect.any(Number), priceDiscoveryInputs: {} }));
  expect(product.price).toBe(100);
});

vi.mock('../../services/products', async original => ({
  ...await original<typeof import('../../services/products')>(),
  addProductVariant: vi.fn(),
  addVariantGalleryImage: vi.fn(),
  reduceVariantStock: vi.fn(),
  recordVariantSale: vi.fn(),
  setVariantMainImage: vi.fn(),
}));

const product: ManagedProduct = {
  id: 'p1', name: 'Rose', category: 'Decor', description: 'Handmade rose.',
  price: 100, showPrice: true, inStock: true, color: '#ffffff', image: '/rose.webp',
  imagePath: 'rose.webp', published: true, publishedAt: null, createdAt: '',
  variants: [{
    id: 'v1', name: 'Pink', color: '#ffffff', price: null, inStock: true,
    availableQuantity: 5, image: '/rose.webp', imagePath: 'rose.webp', gallery: [],
  }],
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('retains and validates drafts across variants without individual save buttons', () => {
  const second = { ...product.variants[0], id: 'v2', name: 'Blue', color: '#0000ff' };
  const ref = createRef<VariantEditorHandle>();
  const onPendingChange = vi.fn();
  render(<ProductVariantManager ref={ref} product={{ ...product, variants: [...product.variants, second] }}
    onSaved={vi.fn()} onPendingChange={onPendingChange} />);
  const pink = within(screen.getByRole('group', { name: 'Pink variant' }));
  const blue = within(screen.getByRole('group', { name: 'Blue variant' }));
  fireEvent.click(pink.getByRole('button', { name: 'Edit' }));
  fireEvent.change(pink.getByLabelText('Variant name'), { target: { value: 'Rose pink' } });
  fireEvent.click(blue.getByRole('button', { name: 'Edit' }));
  fireEvent.change(blue.getByLabelText(/Variant price/), { target: { value: '250' } });
  expect(screen.queryByRole('button', { name: 'Save variant' })).toBeNull();
  expect(onPendingChange).toHaveBeenLastCalledWith(true);
  expect(ref.current?.prepare()).toEqual([
    expect.objectContaining({ original: product.variants[0], update: expect.objectContaining({ name: 'Rose pink' }) }),
    expect.objectContaining({ original: second, update: expect.objectContaining({ price: 250 }) }),
  ]);
  fireEvent.click(pink.getByRole('button', { name: 'Edit' }));
  expect(pink.getByLabelText('Variant name')).toHaveProperty('value', 'Rose pink');
  fireEvent.change(pink.getByLabelText('Variant name'), { target: { value: '' } });
  expect(() => ref.current?.prepare()).toThrow('Check the name');
  fireEvent.click(pink.getByRole('button', { name: 'Discard variant edits' }));
  expect(ref.current?.prepare()).toHaveLength(1);
});

it.each([false, true])('preserves %s staged edits after choosing a new main image', async switchVariant => {
  const image = { id: 'g1', image: '/angle.webp', imagePath: 'angle.webp' };
  const pink = { ...product.variants[0], gallery: [image] };
  const blue = { ...pink, id: 'v2', name: 'Blue', gallery: [] };
  const originalProduct = { ...product, variants: [pink, blue] };
  const saved = { ...originalProduct, variants: [{ ...pink, image: image.image, imagePath: image.imagePath }, blue] };
  vi.mocked(setVariantMainImage).mockResolvedValue(saved);
  const ref = createRef<VariantEditorHandle>();
  const onSaved = vi.fn().mockResolvedValue(undefined);
  render(<ProductVariantManager ref={ref} product={originalProduct} onSaved={onSaved} />);
  const group = within(screen.getByRole('group', { name: 'Pink variant' }));
  fireEvent.click(group.getByRole('button', { name: 'Edit' }));
  fireEvent.change(group.getByLabelText('Variant name'), { target: { value: 'Rose pink' } });
  if (switchVariant) fireEvent.click(within(screen.getByRole('group', { name: 'Blue variant' })).getByRole('button', { name: 'Edit' }));
  fireEvent.click(group.getByRole('button', { name: 'Set additional photo 1 as the main image for Pink' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  expect(ref.current?.prepare()).toEqual([expect.objectContaining({
    original: expect.objectContaining({ imagePath: 'angle.webp', name: 'Pink', availableQuantity: 5 }),
    update: expect.objectContaining({ name: 'Rose pink' }),
  })]);
});

it('does not accept an unrelated main-image change as the chosen photo', async () => {
  const image = { id: 'g1', image: '/angle.webp', imagePath: 'angle.webp' };
  const pink = { ...product.variants[0], gallery: [image] };
  const originalProduct = { ...product, variants: [pink] };
  const saved = { ...originalProduct, variants: [{ ...pink, imagePath: 'other.webp' }] };
  vi.mocked(setVariantMainImage).mockResolvedValue(saved);
  const ref = createRef<VariantEditorHandle>();
  const onSaved = vi.fn().mockResolvedValue(undefined);
  render(<ProductVariantManager ref={ref} product={originalProduct} onSaved={onSaved} />);
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  fireEvent.change(screen.getByLabelText('Variant name'), { target: { value: 'Rose pink' } });
  fireEvent.click(screen.getByRole('button', { name: 'Set additional photo 1 as the main image for Pink' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  expect(ref.current?.prepare()[0].original.imagePath).toBe('rose.webp');
});

it.each([6 * 1024 * 1024 + 1, 20 * 1024 * 1024])(
  'accepts a %i-byte primary and gallery image in new-product drafts',
  size => {
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = vi.fn(() => 'blob:source');
      static revokeObjectURL = vi.fn();
    });
    const variant = createEmptyVariant();
    const onChange = vi.fn();
    const { container } = render(<VariantDraftFields variants={[variant]} onChange={onChange} />);
    const file = new File([new Uint8Array(size)], 'large.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Variant image'), { target: { files: [file] } });
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ imageFile: file })]);
    fireEvent.change(container.querySelector('input[type="file"][multiple]')!, { target: { files: [file] } });
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ galleryFiles: [file] })]);
  },
);

it('selects a library image for a new variant and allows switching back to a file', async () => {
  const restoreDialog = mockNativeDialog();
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = vi.fn(() => 'blob:source');
    static revokeObjectURL = vi.fn();
  });
  const asset = { id: 'asset-1', folder: 'flowers', filename: 'rose.jpg',
    image_path: 'r2:products/flowers/rose', image_url: 'https://example.test/rose.webp' };
  vi.mocked(listAdminImageAssets).mockResolvedValue([asset]);
  function Editor() {
    const [variants, setVariants] = useState([createEmptyVariant('Standard')]);
    return <VariantDraftFields variants={variants} onChange={setVariants} />;
  }
  try {
    render(<Editor />);
    fireEvent.click(screen.getByRole('button', { name: 'Choose from asset library' }));
    fireEvent.click(await screen.findByRole('button', { name: 'flowers' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select rose.jpg' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use selected images' }));
    expect(screen.getByText('Library: rose.jpg')).toBeTruthy();
    expect(screen.getByLabelText('Variant image')).not.toHaveProperty('required', true);
    const file = new File(['image'], 'new.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Variant image'), { target: { files: [file] } });
    expect(screen.queryByText('Library: rose.jpg')).toBeNull();
    expect(URL.revokeObjectURL).not.toHaveBeenCalledWith(asset.image_url);
  } finally {
    cleanup();
    restoreDialog();
  }
});

it('adds and reorders mixed library and local gallery images without revoking library URLs', async () => {
  const restoreDialog = mockNativeDialog();
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = vi.fn(() => 'blob:local');
    static revokeObjectURL = vi.fn();
  });
  const asset = { id: 'asset-1', folder: 'flowers', filename: 'rose.jpg',
    image_path: 'r2:products/flowers/rose', image_url: 'https://example.test/rose.webp' };
  vi.mocked(listAdminImageAssets).mockResolvedValue([asset]);
  const onChange = vi.fn();
  function Editor() {
    const [variants, setVariants] = useState([createEmptyVariant('Standard')]);
    return <VariantDraftFields variants={variants} onChange={next => { onChange(next); setVariants(next); }} />;
  }
  try {
    render(<Editor />);
    const file = new File(['image'], 'angle.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Add additional angle photos'), { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: 'Choose angles from asset library' }));
    fireEvent.click(await screen.findByRole('button', { name: 'flowers' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select rose.jpg' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use selected images' }));
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ galleryFiles: [file, asset] })]);
    fireEvent.click(screen.getByRole('button', { name: 'Move additional photo 2 left for variant 1' }));
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ galleryFiles: [asset, file] })]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove additional photo 1' }));
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ galleryFiles: [file] })]);
    expect(URL.revokeObjectURL).not.toHaveBeenCalledWith(asset.image_url);
  } finally {
    cleanup();
    restoreDialog();
  }
});

it('adds a new existing-product variant with a selected library gallery image', async () => {
  const restoreDialog = mockNativeDialog();
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = vi.fn(() => 'blob:main');
    static revokeObjectURL = vi.fn();
  });
  const asset = { id: 'asset-1', folder: 'flowers', filename: 'rose.jpg',
    image_path: 'r2:products/flowers/rose', image_url: 'https://example.test/rose.webp' };
  vi.mocked(listAdminImageAssets).mockResolvedValue([asset]);
  vi.mocked(addProductVariant).mockResolvedValue(product);
  try {
    render(<ProductVariantManager product={product} onSaved={vi.fn().mockResolvedValue(undefined)} />);
    fireEvent.click(screen.getByRole('button', { name: '+ Add variant' }));
    fireEvent.change(screen.getByLabelText('Variant name'), { target: { value: 'Blue' } });
    const main = new File(['image'], 'main.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Variant image'), { target: { files: [main] } });
    fireEvent.click(screen.getByRole('button', { name: 'Choose angles from asset library' }));
    fireEvent.click(await screen.findByRole('button', { name: 'flowers' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select rose.jpg' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use selected images' }));
    fireEvent.click(screen.getByRole('button', { name: /^Add variant$/ }));
    await waitFor(() => expect(addProductVariant).toHaveBeenCalledWith(product, expect.objectContaining({
      name: 'Blue', imageFile: main, galleryFiles: [asset],
    })));
    expect(URL.revokeObjectURL).not.toHaveBeenCalledWith(asset.image_url);
  } finally {
    cleanup();
    restoreDialog();
  }
});

it('stages an existing variant library image and preserves it when switching variants', async () => {
  const restoreDialog = mockNativeDialog();
  const asset = { id: 'asset-1', folder: 'flowers', filename: 'rose.jpg',
    image_path: 'r2:products/flowers/rose', image_url: 'https://example.test/rose.webp' };
  vi.mocked(listAdminImageAssets).mockResolvedValue([asset]);
  const second = { ...product.variants[0], id: 'v2', name: 'Blue' };
  const ref = createRef<VariantEditorHandle>();
  try {
    render(<ProductVariantManager ref={ref} product={{ ...product, variants: [...product.variants, second] }} onSaved={vi.fn()} />);
    fireEvent.click(within(screen.getByRole('group', { name: 'Pink variant' })).getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Choose from asset library' }));
    fireEvent.click(await screen.findByRole('button', { name: 'flowers' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select rose.jpg' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use selected images' }));
    expect(screen.getByText('Library: rose.jpg')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('group', { name: 'Blue variant' })).getByRole('button', { name: 'Edit' }));
    expect(ref.current?.prepare()).toEqual([expect.objectContaining({
      original: product.variants[0], update: expect.objectContaining({ imageAsset: asset, imageFile: null }),
    })]);
  } finally {
    cleanup();
    restoreDialog();
  }
});

it('selects a library angle and adds it to the correct existing variant', async () => {
  const restoreDialog = mockNativeDialog();
  const asset = { id: 'asset-1', folder: 'flowers', filename: 'rose.jpg',
    image_path: 'r2:products/flowers/rose', image_url: 'https://example.test/rose.webp' };
  vi.mocked(listAdminImageAssets).mockResolvedValue([asset]);
  vi.mocked(addVariantGalleryImage).mockResolvedValue(product);
  try {
    render(<ProductVariantManager product={product} onSaved={vi.fn().mockResolvedValue(undefined)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Choose angle from asset library' }));
    fireEvent.click(await screen.findByRole('button', { name: 'flowers' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select rose.jpg' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use selected images' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add library photo' }));
    await waitFor(() => expect(addVariantGalleryImage).toHaveBeenCalledWith(product, product.variants[0], asset));
  } finally {
    cleanup();
    restoreDialog();
  }
});

it('accepts a 20 MB managed gallery photo and explicitly rejects one byte over the source limit', () => {
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = vi.fn(() => 'blob:source');
    static revokeObjectURL = vi.fn();
  });
  render(<ProductVariantManager product={product} onSaved={vi.fn()} />);
  const input = screen.getByLabelText('Add an additional photo to Pink');
  fireEvent.change(input, { target: { files: [new File([new Uint8Array(20 * 1024 * 1024)], 'large.png', { type: 'image/png' })] } });
  expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  fireEvent.change(input, { target: { files: [new File([new Uint8Array(20 * 1024 * 1024 + 1)], 'too-large.png', { type: 'image/png' })] } });
  expect(screen.getByRole('alert').textContent).toContain('non-empty image no larger than 20 MB');
  expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
});

it('shows a 16 MB angle selection, upload progress, and a retryable failure beside the picker', async () => {
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = vi.fn(() => 'blob:source');
    static revokeObjectURL = vi.fn();
  });
  let rejectUpload: (error: Error) => void = () => { throw new Error('Upload did not start'); };
  vi.mocked(addVariantGalleryImage).mockImplementationOnce(() => new Promise((_, reject) => { rejectUpload = reject; }));
  render(<ProductVariantManager product={product} onSaved={vi.fn()} />);
  const file = new File([new Uint8Array(16 * 1024 * 1024)], 'angle.png', { type: 'image/png' });
  fireEvent.change(screen.getByLabelText('Add an additional photo to Pink'), { target: { files: [file] } });
  expect(screen.getByText(/angle.png selected — not uploaded yet/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Upload angle photo' }));
  expect(screen.getByText(/Preparing and uploading the angle photo/)).toBeTruthy();
  expect(addVariantGalleryImage).toHaveBeenCalledWith(product, product.variants[0], file);
  rejectUpload(new Error('Upload connection lost'));
  expect((await screen.findByRole('alert')).textContent).toContain('Upload connection lost');
  expect(screen.getByRole('button', { name: 'Upload angle photo' })).toBeTruthy();
});

it('shows explicit feedback for invalid angle photos and selections exceeding remaining draft slots', () => {
  const variant = { ...createEmptyVariant(), galleryFiles: Array.from({ length: 5 }, () => new File(['x'], 'existing.png', { type: 'image/png' })),
    galleryPreviewUrls: ['1', '2', '3', '4', '5'] };
  const onChange = vi.fn();
  render(<VariantDraftFields variants={[variant]} onChange={onChange} />);
  const input = screen.getByLabelText('Add additional angle photos');
  fireEvent.change(input, { target: { files: [new File(['x'], 'one.png', { type: 'image/png' }), new File(['x'], 'two.png', { type: 'image/png' })] } });
  expect(screen.getByRole('alert').textContent).toContain('Only 1 more angle photo');
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { files: [new File(['x'], 'image.heic', { type: 'image/heic' })] } });
  expect(screen.getByRole('alert').textContent).toContain('JPG, PNG or WebP');
});

it('offers a separate reduction and reports confirmed success without recording a sale', async () => {
  const saved = { ...product, variants: [{ ...product.variants[0], availableQuantity: 3 }] };
  vi.mocked(reduceVariantStock).mockResolvedValue(saved);
  const onSaved = vi.fn().mockResolvedValue(undefined);
  render(<ProductVariantManager product={product} onSaved={onSaved} />);
  expect(screen.getByText('Stock adjustment (not a sale)')).toBeTruthy();
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Quantity to reduce for Pink' }), {
    target: { value: '2' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Reduce stock for Pink' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved,
    'Reduced stock by 2 for "Pink". No sale was recorded.'));
  expect(reduceVariantStock).toHaveBeenCalledExactlyOnceWith(product, product.variants[0], 2);
  expect(recordVariantSale).not.toHaveBeenCalled();
});

it('keeps the quantity and displays the backend failure without a success notification', async () => {
  vi.mocked(reduceVariantStock).mockRejectedValue(new Error('2 item(s) are reserved for active payments.'));
  const onSaved = vi.fn();
  render(<ProductVariantManager product={product} onSaved={onSaved} />);
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Quantity to reduce for Pink' }), {
    target: { value: '4' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Reduce stock for Pink' }));
  expect(await screen.findByText('2 item(s) are reserved for active payments.')).toBeTruthy();
  expect(screen.getByRole('spinbutton', { name: 'Quantity to reduce for Pink' })).toHaveProperty('value', '4');
  expect(onSaved).not.toHaveBeenCalled();
  expect(recordVariantSale).not.toHaveBeenCalled();
});

it('disables stock reduction at zero and sets native whole-number input limits', () => {
  const { rerender } = render(<ProductVariantManager product={product} onSaved={vi.fn()} />);
  const input = screen.getByRole('spinbutton', { name: 'Quantity to reduce for Pink' });
  expect(input.getAttribute('min')).toBe('1');
  expect(input.getAttribute('max')).toBe('5');
  expect(input.getAttribute('step')).toBe('1');
  rerender(<ProductVariantManager product={{
    ...product, variants: [{ ...product.variants[0], availableQuantity: 0, inStock: false }],
  }} onSaved={vi.fn()} />);
  expect(screen.getByRole('button', { name: 'Reduce stock for Pink' })).toHaveProperty('disabled', true);
  expect(input).toHaveProperty('disabled', true);
});
