import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fetchManagedProducts, fetchPublishedProducts, publishProduct, updateProduct,
  saveProductPriceDiscoveryInputs,
  bulkUpdateProductDescriptions,
  readCatalogueBootstrap,
  deleteVariantGalleryImage,
  reduceVariantStock,
  updateVariantInventory,
  setProductDiscount,
  saveProductVariantEdits,
  addProductVariant,
  addVariantGalleryImage,
  VariantSaveUncertainError,
  type NewProduct, type ProductUpdate,
} from './products';
import { PRODUCT_COLUMNS } from './productColumns';

const { from, rpc, getUser, upload, archive, convert, deleteImages } = vi.hoisted(() => ({
  from: vi.fn(), rpc: vi.fn(), getUser: vi.fn(), upload: vi.fn(), archive: vi.fn(), convert: vi.fn(), deleteImages: vi.fn(),
}));
vi.mock('../lib/supabaseConfig', () => ({
  loadSupabase: async () => ({ from, rpc, auth: { getUser } }),
}));
vi.mock('../utils/imageUploadConversion', () => ({ convertImageForUpload: convert }));
vi.mock('./imageOriginals', () => ({ archiveImageOriginal: archive }));
vi.mock('./r2ImageStorage', () => ({
  uploadImageToR2: upload, cleanupProductImagesFromR2: deleteImages, isR2ImagePath: () => true,
  R2_IMAGE_PATH_PREFIX: 'r2:',
}));

const row = {
  id: 'p1', public_slug: 'bunny', name: 'Bunny', category: 'Accessories', description: 'Crochet bunny',
  price: 300, minimum_order_quantity: 3, show_price: true, featured: false, color: '#B57EDC', in_stock: true,
  image_url: 'https://images.luviacreations.com/products/admin/bunny.webp',
  image_path: 'r2:products/admin/bunny', published: true, published_at: null,
  sort_order: 0, created_at: '2026-10-03T00:00:00Z',
};
const draft: NewProduct = {
  name: row.name, category: row.category, description: row.description, price: row.price,
  showPrice: true, featured: false,
  materials: 'Cotton yarn', includedItems: 'One bunny',
  variants: [{
    name: 'Lavender', color: row.color, price: null, inStock: true, availableQuantity: 2,
    imageFile: new File(['image'], 'bunny.png', { type: 'image/png' }),
  }],
};
const update: ProductUpdate = {
  name: row.name, category: row.category, description: row.description,
  published: true, featured: false, price: row.price, minimumOrderQuantity: 1, showPrice: true,
};

function queueQuery(data: unknown, error: { message: string } | null = null) {
  const response = { data, error };
  const query = {
    select: vi.fn(), eq: vi.fn(), order: vi.fn(), limit: vi.fn(),
    insert: vi.fn(), update: vi.fn(), upsert: vi.fn(), delete: vi.fn(), single: vi.fn(),
    then: (resolve: (value: typeof response) => unknown) => Promise.resolve(response).then(resolve),
  };
  for (const method of ['select', 'eq', 'order', 'limit', 'insert', 'update', 'upsert', 'delete'] as const) {
    query[method].mockReturnValue(query);
  }
  query.single.mockResolvedValue(response);
  from.mockReturnValueOnce(query);
  return query;
}

beforeEach(() => {
  vi.clearAllMocks();
  from.mockReset();
  window.cataloguePrefetch = undefined;
  getUser.mockResolvedValue({ data: { user: { id: 'admin' } }, error: null });
  convert.mockImplementation(async (file: File) => file);
  archive.mockResolvedValue('image-id');
  upload.mockResolvedValue({ imagePath: row.image_path, imageUrl: row.image_url });
});

describe('atomic bulk descriptions', () => {
  const change = {
    id: 'p1', description: 'Reviewed bunny copy.', seoDescription: 'Reviewed bunny summary.',
    originalDescription: 'Old bunny.', originalSeoDescription: '',
  };
  it('uses one RPC and changes no other product fields', async () => {
    rpc.mockResolvedValue({ data: 2, error: null });
    const changes = [change, { ...change, id: 'p2' }];
    expect(await bulkUpdateProductDescriptions(changes)).toBe(2);
    expect(rpc).toHaveBeenCalledWith('bulk_update_product_descriptions', { changes });
    expect(from).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
  });
  it('rejects invalid batch sizes, duplicates and invalid copy before calling the database', async () => {
    for (const changes of [[], [change, change], Array.from({ length: 101 }, (_, id) => ({ ...change, id: String(id) })),
      [{ ...change, description: ' ' }], [{ ...change, description: 'a'.repeat(2001) }],
      [{ ...change, seoDescription: 'a'.repeat(161) }]]) {
      await expect(bulkUpdateProductDescriptions(changes)).rejects.toThrow();
    }
    expect(rpc).not.toHaveBeenCalled();
  });
  it('surfaces conflicts and unexpected save counts', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'Products changed. No changes saved.' } });
    await expect(bulkUpdateProductDescriptions([change])).rejects.toThrow('Products changed');
    rpc.mockResolvedValueOnce({ data: 0, error: null });
    await expect(bulkUpdateProductDescriptions([change])).rejects.toThrow('unexpected bulk-save count');
  });
});

describe('shared variant saving', () => {
  const asset = { id: 'asset-1', folder: 'flowers', filename: 'rose.jpg',
    image_path: 'r2:products/flowers/rose', image_url: 'https://example.test/rose.webp' };

  it('passes the selected library path to the guarded atomic variant save without uploading', async () => {
    queueQuery([row]);
    const [product] = await fetchManagedProducts();
    const original = product.variants[0];
    rpc.mockResolvedValueOnce({ data: true, error: null });
    queueQuery(row);
    await saveProductVariantEdits(product, [{ original, update: {
      name: original.name, color: original.color, price: original.price,
      inStock: original.inStock, availableQuantity: original.availableQuantity, imageAsset: asset,
    } }]);
    expect(rpc).toHaveBeenCalledWith('save_product_variant_edits', expect.objectContaining({
      p_edits: [expect.objectContaining({ image_path: asset.image_path, image_url: asset.image_url,
        library_image_path: asset.image_path })],
    }));
    expect(upload).not.toHaveBeenCalled();
  });

  it('publishes mixed gallery images in order without uploading the library asset', async () => {
    const file = new File(['image'], 'angle.png', { type: 'image/png' });
    queueQuery([]);
    queueQuery({ id: row.id });
    queueQuery({ id: 'variant-1' });
    const libraryGallery = queueQuery(null);
    const fileGallery = queueQuery(null);
    queueQuery(row);
    await publishProduct({ ...draft, variants: [{ ...draft.variants[0],
      imageFile: null, imageAsset: asset, galleryFiles: [asset, file] }] });
    expect(libraryGallery.insert).toHaveBeenCalledWith(expect.objectContaining({
      image_path: asset.image_path, library_image_path: asset.image_path, sort_order: 0,
    }));
    expect(fileGallery.insert).toHaveBeenCalledWith(expect.objectContaining({ image_path: row.image_path, sort_order: 1 }));
    expect(fileGallery.insert.mock.calls[0][0]).not.toHaveProperty('library_image_path');
    expect(upload).toHaveBeenCalledTimes(1);
    expect(deleteImages).not.toHaveBeenCalled();
  });

  it('retains the library asset when a gallery insert fails and the product is rolled back', async () => {
    queueQuery([]);
    queueQuery({ id: row.id });
    queueQuery({ id: 'variant-1' });
    queueQuery(null, { message: 'The selected library image is no longer available.' });
    const rollback = queueQuery([{ id: row.id }]);
    await expect(publishProduct({ ...draft, variants: [{ ...draft.variants[0],
      imageFile: null, imageAsset: asset, galleryFiles: [asset] }] })).rejects.toThrow('The product was not published');
    expect(rollback.delete).toHaveBeenCalledOnce();
    expect(upload).not.toHaveBeenCalled();
    expect(deleteImages).not.toHaveBeenCalled();
  });

  it('adds a registered image to an existing gallery without uploading or cleaning it', async () => {
    queueQuery([row]);
    const [product] = await fetchManagedProducts();
    const insert = queueQuery(null);
    queueQuery(row);
    await addVariantGalleryImage(product, product.variants[0], asset);
    expect(insert.insert).toHaveBeenCalledWith(expect.objectContaining({
      image_path: asset.image_path, image_url: asset.image_url, library_image_path: asset.image_path,
    }));
    expect(upload).not.toHaveBeenCalled();
    expect(deleteImages).not.toHaveBeenCalled();
  });

  it('creates an existing-product variant with a reused gallery image without uploading that asset', async () => {
    queueQuery([row]);
    const [product] = await fetchManagedProducts();
    queueQuery({ id: 'new-variant' });
    const gallery = queueQuery(null);
    queueQuery(row);
    queueQuery(null);
    queueQuery(row);
    await addProductVariant(product, { ...draft.variants[0], imageFile: null, imageAsset: asset, galleryFiles: [asset] });
    expect(gallery.insert).toHaveBeenCalledWith(expect.objectContaining({
      variant_id: 'new-variant', image_path: asset.image_path, library_image_path: asset.image_path, sort_order: 0,
    }));
    expect(upload).not.toHaveBeenCalled();
    expect(deleteImages).not.toHaveBeenCalled();
  });

  it('retains the selected library image if an incomplete new variant is rolled back', async () => {
    queueQuery([row]);
    const [product] = await fetchManagedProducts();
    const insert = queueQuery({ id: 'new-variant' });
    queueQuery(null, { message: 'Gallery insert failed' });
    queueQuery([{ id: 'new-variant' }]);
    await expect(addProductVariant(product, { ...draft.variants[0], imageFile: null, imageAsset: asset,
      galleryFiles: [new File(['image'], 'angle.png', { type: 'image/png' })] })).rejects.toThrow('variant was not added');
    expect(insert.insert).toHaveBeenCalledWith(expect.objectContaining({ library_image_path: asset.image_path }));
    expect(deleteImages).not.toHaveBeenCalledWith(expect.arrayContaining([asset.image_path]));
  });

  it('loads private variant overrides and saves them with optimistic pricing checks', async () => {
    const variantRow = { ...draft.variants[0], id: 'v1', public_slug: 'pink', sort_order: 0,
      in_stock: true, available_quantity: 2, image_path: row.image_path, image_url: row.image_url,
      product_variant_pricing: [{ inputs: { materialCost: '80' } }] };
    queueQuery([{ ...row, product_variants: [variantRow] }]);
    const [product] = await fetchManagedProducts();
    const original = product.variants[0];
    expect(original.priceDiscoveryInputs).toEqual({ materialCost: '80' });
    rpc.mockResolvedValueOnce({ data: true, error: null });
    queueQuery({ ...row, product_variants: [{ ...variantRow, product_variant_pricing: { inputs: { shippingCost: '0' } } }] });
    const saved = await saveProductVariantEdits(product, [{ original, update: {
      name: original.name, color: original.color, price: original.price, inStock: true,
      availableQuantity: 2, priceDiscoveryInputs: { materialCost: '', shippingCost: '0' },
    } }]);
    expect(rpc).toHaveBeenCalledWith('save_product_variant_edits', expect.objectContaining({
      p_edits: [expect.objectContaining({
        expected_pricing_inputs: { materialCost: '80' }, pricing_inputs: { shippingCost: '0' },
      })],
    }));
    expect(saved.product?.variants[0].priceDiscoveryInputs).toEqual({ shippingCost: '0' });
  });

  it('rejects invalid variant costs before uploads or database writes', async () => {
    queueQuery([row]);
    const [product] = await fetchManagedProducts();
    const original = product.variants[0];
    await expect(saveProductVariantEdits(product, [{ original, update: {
      name: original.name, color: original.color, price: null, inStock: true,
      availableQuantity: 2, priceDiscoveryInputs: { gstPercent: '101' },
      imageFile: draft.variants[0].imageFile,
    } }])).rejects.toThrow('variant price discovery');
    expect(rpc).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
  });
  it('submits all variants in one guarded request and reloads the confirmed product', async () => {
    queueQuery([row]);
    const [product] = await fetchManagedProducts();
    const first = product.variants[0];
    const second = { ...first, id: 'v2', name: 'Blue' };
    rpc.mockResolvedValueOnce({ data: true, error: null });
    queueQuery(row);
    await saveProductVariantEdits(product, [
      { original: first, update: { name: 'Changed', color: first.color, price: null, inStock: true, availableQuantity: 2 } },
      { original: second, update: { name: 'Blue', color: second.color, price: 250, inStock: true, availableQuantity: 1 } },
    ]);
    expect(rpc).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledWith('save_product_variant_edits', expect.objectContaining({
      p_product_id: product.id,
      p_edits: [
        expect.objectContaining({ id: first.id, expected_quantity: first.availableQuantity, name: 'Changed' }),
        expect.objectContaining({ id: second.id, price: 250 }),
      ],
    }));
  });

  it('keeps uploaded images when the database result is uncertain', async () => {
    queueQuery([row]);
    const [product] = await fetchManagedProducts();
    const original = product.variants[0];
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'Connection lost' } });
    await expect(saveProductVariantEdits(product, [{ original, update: {
      name: original.name, color: original.color, price: original.price,
      inStock: original.inStock, availableQuantity: original.availableQuantity,
      imageFile: new File(['image'], 'new.png', { type: 'image/png' }),
    } }])).rejects.toBeInstanceOf(VariantSaveUncertainError);
    expect(deleteImages).not.toHaveBeenCalled();
  });
});

describe('product detail loading', () => {
  it('loads persisted SKUs while supporting older products without one', async () => {
    queueQuery([{ ...row, sku: 'LUV-000001' }, { ...row, id: 'legacy', sku: null }]);
    const products = await fetchManagedProducts();
    expect(products[0].sku).toBe('LUV-000001');
    expect(products[1].sku).toBeUndefined();
  });
  it('loads only published making-video metadata in live queries and catalogue bootstrap', async () => {
    const video = { video_url: 'https://images.luviacreations.com/making-videos/id/video.mp4',
      poster_url: 'https://images.luviacreations.com/making-videos/id/poster.webp',
      duration_seconds: 20, width: 1280, height: 720 };
    queueQuery([{ ...row, product_making_videos: video }]);
    expect((await fetchPublishedProducts())[0].makingVideo).toEqual({
      videoUrl: video.video_url, posterUrl: video.poster_url, durationSeconds: 20, width: 1280, height: 720,
    });
    expect(PRODUCT_COLUMNS).toContain('product_making_videos(video_url, poster_url, duration_seconds, width, height, title)');
    expect(PRODUCT_COLUMNS).not.toContain('product_video_jobs');
  });
  it('maps regular prices and applies validated discounts only through the admin RPC', async () => {
    queueQuery([{ ...row, price: 240, regular_price: 300, discount_percent: 20 }]);
    const [product] = await fetchManagedProducts();
    expect(product).toMatchObject({ price: 240, regularPrice: 300, discountPercent: 20 });
    rpc.mockResolvedValue({ error: null });
    await setProductDiscount(product.id, 20);
    expect(rpc).toHaveBeenCalledWith('set_product_discount', { target_product_id: product.id, percent_off: 20 });
    await setProductDiscount(product.id, 0);
    expect(rpc).toHaveBeenCalledWith('set_product_discount', { target_product_id: product.id, percent_off: 0 });
  });

  it('rejects invalid discount percentages and surfaces backend permission errors', async () => {
    for (const percent of [-1, 91, NaN, 1.5]) {
      await expect(setProductDiscount('p1', percent)).rejects.toThrow();
    }
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValue({ error: { message: 'Verified admin required.' } });
    await expect(setProductDiscount('p1', 10)).rejects.toThrow('Verified admin required.');
  });

  it('reduces stock using only the dedicated non-sale RPC and returns confirmed inventory', async () => {
    queueQuery([row]);
    const [product] = await fetchManagedProducts();
    const variant = { ...product.variants[0], availableQuantity: 5 };
    rpc.mockResolvedValue({ error: null });
    queueQuery({ ...row, product_variants: [{
      id: variant.id, name: variant.name, color: variant.color, in_stock: true,
      available_quantity: 3, image_url: row.image_url, image_path: row.image_path,
    }] });
    const saved = await reduceVariantStock(product, variant, 2);
    expect(saved.variants[0].availableQuantity).toBe(3);
    expect(rpc).toHaveBeenCalledExactlyOnceWith('reduce_variant_stock', {
      target_variant_id: variant.id, removed_quantity: 2,
    });
  });

  it('rejects invalid stock reductions before making a request', async () => {
    queueQuery([row]);
    const [product] = await fetchManagedProducts();
    const variant = { ...product.variants[0], availableQuantity: 5 };
    for (const quantity of [0, -1, 1.5, NaN, Infinity, 6]) {
      await expect(reduceVariantStock(product, variant, quantity)).rejects.toThrow();
    }
    expect(rpc).not.toHaveBeenCalled();
  });

  it('surfaces server stock-reduction failures without returning success', async () => {
    queueQuery([row]);
    const [product] = await fetchManagedProducts();
    rpc.mockResolvedValue({ error: { message: 'Stock is reserved for an active payment.' } });
    await expect(reduceVariantStock(product, product.variants[0], 1))
      .rejects.toThrow('Unable to reduce stock: Stock is reserved for an active payment.');
  });

  it('updates inventory using a baseline and surfaces conflicts', async () => {
    queueQuery([row]);
    const [product] = await fetchManagedProducts();
    const variant = { ...product.variants[0], availableQuantity: 4, inStock: true };
    rpc.mockResolvedValueOnce({ error: null });
    await updateVariantInventory(variant, 3);
    expect(rpc).toHaveBeenCalledWith('update_variant_inventory', {
      target_variant_id: variant.id, expected_quantity: 4, expected_in_stock: true, new_quantity: 3,
    });
    rpc.mockResolvedValueOnce({ error: { message: 'Stock changed.' } });
    await expect(updateVariantInventory(variant, 2)).rejects.toThrow('Stock changed.');
    for (const quantity of [-1, 1.5, NaN, 2147483648]) {
      await expect(updateVariantInventory(variant, quantity)).rejects.toThrow('whole number');
    }
  });

  it('derives stock from quantity even when the stored availability flag is true', async () => {
    const variant = { ...draft.variants[0], id: 'v1', in_stock: true, available_quantity: 0,
      image_url: row.image_url, image_path: row.image_path, sort_order: 0 };
    queueQuery([{ ...row, product_variants: [variant] }]);
    const [empty] = await fetchPublishedProducts();
    expect(empty.inStock).toBe(false);
    expect(empty.variants[0].inStock).toBe(false);
    queueQuery([{ ...row, product_variants: [variant, { ...variant, id: 'v2', available_quantity: 2 }] }]);
    const [mixed] = await fetchPublishedProducts();
    expect(mixed.inStock).toBe(true);
    expect(mixed.variants.map(item => item.inStock)).toEqual([false, true]);
  });

  it('persists new-product cost inputs privately and the minimum quantity publicly', async () => {
    const inputs = { timeSpent: '1', timeUnit: 'hours' as const, materialCost: '50',
      shippingCost: '100', packagingCost: '10', gstPercent: '5', targetMarginPercent: '45' };
    queueQuery([]);
    const insert = queueQuery({ id: row.id });
    const pricing = queueQuery(null);
    queueQuery({ id: 'variant-1' });
    queueQuery(row);
    await publishProduct({ ...draft, priceDiscoveryInputs: inputs, profitMarginPercent: 29.272,
      gstPercent: 5, minimumOrderQuantity: 4 });
    expect(insert.insert).toHaveBeenCalledWith(expect.objectContaining({ minimum_order_quantity: 4 }));
    expect(insert.insert.mock.calls[0][0]).not.toHaveProperty('material_cost');
    expect(pricing.upsert).toHaveBeenCalledWith(expect.objectContaining({
      product_id: row.id, time_spent: 1, time_unit: 'hours', material_cost: 50,
      shipping_cost: 100, packaging_cost: 10, gst_percent: 5, target_margin_percent: 45,
      profit_margin_percent: 29.272,
    }), { onConflict: 'product_id' });
  });

  it('publishes a registered library image by reference without uploading or deleting it', async () => {
    const asset = { id: 'asset-1', folder: 'flowers', filename: 'rose.jpg',
      image_path: 'r2:products/flowers/rose', image_url: 'https://example.test/rose.webp' };
    queueQuery([]);
    const productInsert = queueQuery({ id: row.id });
    const variantInsert = queueQuery({ id: 'variant-1' });
    queueQuery(row);
    await publishProduct({ ...draft, variants: [{ ...draft.variants[0], imageFile: null, imageAsset: asset }] });
    expect(productInsert.insert).toHaveBeenCalledWith(expect.objectContaining({
      image_path: asset.image_path, image_url: asset.image_url, library_image_path: asset.image_path,
    }));
    expect(variantInsert.insert).toHaveBeenCalledWith(expect.objectContaining({
      image_path: asset.image_path, image_url: asset.image_url, library_image_path: asset.image_path,
    }));
    expect(upload).not.toHaveBeenCalled();
    expect(deleteImages).not.toHaveBeenCalled();
  });

  it('does not clean up a library image if publishing fails', async () => {
    const asset = { id: 'asset-1', folder: 'flowers', filename: 'rose.jpg',
      image_path: 'r2:products/flowers/rose', image_url: 'https://example.test/rose.webp' };
    queueQuery([]);
    queueQuery(null, { message: 'The selected library image is no longer available.' });
    await expect(publishProduct({ ...draft, variants: [{ ...draft.variants[0], imageFile: null, imageAsset: asset }] }))
      .rejects.toThrow('no longer available');
    expect(deleteImages).not.toHaveBeenCalled();
  });

  it('rolls back a new product if its pricing values cannot be saved', async () => {
    queueQuery([]);
    queueQuery({ id: row.id });
    queueQuery(null, { message: 'Pricing write denied' });
    const rollback = queueQuery([{ id: row.id }]);
    await expect(publishProduct({ ...draft, gstPercent: 5 })).rejects.toThrow('The product was not published');
    expect(rollback.delete).toHaveBeenCalledOnce();
    expect(rollback.eq).toHaveBeenCalledWith('id', row.id);
  });

  it('retains uploaded images if removal of an incomplete product cannot be confirmed', async () => {
    queueQuery([]);
    queueQuery({ id: row.id });
    queueQuery(null, { message: 'Variant write failed' });
    queueQuery(null, { message: 'Product removal failed' });
    await expect(publishProduct(draft)).rejects.toThrow('Unable to confirm removal of the incomplete product');
    expect(deleteImages).not.toHaveBeenCalled();
  });

  it('rolls back a product if uploading an additional photo fails', async () => {
    queueQuery([]);
    queueQuery({ id: row.id });
    queueQuery({ id: 'variant-1' });
    const rollback = queueQuery([{ id: row.id }]);
    upload.mockResolvedValueOnce({ imagePath: row.image_path, imageUrl: row.image_url })
      .mockRejectedValueOnce(new Error('Gallery upload failed'));
    await expect(publishProduct({ ...draft, variants: [{
      ...draft.variants[0], galleryFiles: [new File(['image'], 'angle.webp', { type: 'image/webp' })],
    }] })).rejects.toThrow('The product was not published');
    expect(rollback.delete).toHaveBeenCalledOnce();
    expect(deleteImages).toHaveBeenCalledWith([row.image_path]);
  });

  it('retains a completed product and its images if reloading fails', async () => {
    queueQuery([]);
    queueQuery({ id: row.id });
    queueQuery({ id: 'variant-1' });
    queueQuery(null, { message: 'Reload failed' });
    await expect(publishProduct(draft)).rejects.toThrow('do not publish it again');
    expect(deleteImages).not.toHaveBeenCalled();
  });

  it('rejects invalid new-product pricing and minimum quantities before uploading', async () => {
    await expect(publishProduct({ ...draft, minimumOrderQuantity: 0 })).rejects.toThrow('Minimum order');
    await expect(publishProduct({ ...draft, gstPercent: 101 })).rejects.toThrow('GST rate');
    await expect(publishProduct({ ...draft, priceDiscoveryInputs: {
      timeSpent: '', timeUnit: 'hours', materialCost: '50', shippingCost: '100',
      packagingCost: '10', gstPercent: '5', targetMarginPercent: '45',
    } })).rejects.toThrow('Complete the price discovery');
    expect(upload).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
  });

  it('rejects missing publication facts at the service boundary', async () => {
    for (const field of ['name', 'category', 'description', 'materials', 'includedItems'] as const) {
      await expect(publishProduct({ ...draft, [field]: ' ' })).rejects.toThrow();
    }
    await expect(publishProduct({ ...draft, price: null })).rejects.toThrow('positive whole-rupee price');
    await expect(publishProduct({ ...draft, variants: [{ ...draft.variants[0], name: '' }] }))
      .rejects.toThrow('name and image');
    expect(from).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
  });

  it('requires missing facts when republishing without blocking edits to legacy published products', async () => {
    const legacy = { ...row, published: false, materials: null, included_items: null };
    queueQuery([legacy]);
    const [managed] = await fetchManagedProducts();
    await expect(updateProduct(managed, update)).rejects.toThrow('materials');
    expect(from).toHaveBeenCalledTimes(1);
  });

  it('reads the public HTML snapshot without consuming live prefetch data', () => {
    const video = { video_url: 'https://images.luviacreations.com/making-videos/id/video.mp4',
      poster_url: 'https://images.luviacreations.com/making-videos/id/poster.webp',
      duration_seconds: 20, width: 1280, height: 720 };
    const script = document.createElement('script');
    script.id = 'catalogue-bootstrap';
    script.type = 'application/json';
    script.textContent = JSON.stringify({
      products: [{ ...row, product_making_videos: video }], categories: [{ name: row.category, priority: 10 }],
      homepage: { title: 'Catalogue', description: 'Catalogue summary.', canonical: 'https://luviacreations.com/' },
      bestsellers: ['b', 7, 'a'],
    });
    document.head.append(script);
    try {
      expect(readCatalogueBootstrap()?.products[0]).toMatchObject({ id: row.id, image: row.image_url });
      expect(readCatalogueBootstrap()?.products[0].makingVideo?.videoUrl).toBe(video.video_url);
      expect(readCatalogueBootstrap()?.categories).toEqual([{ name: row.category, priority: 10 }]);
      expect(readCatalogueBootstrap()?.bestsellers).toEqual(['b', 'a']);
      expect(from).not.toHaveBeenCalled();
    } finally { script.remove(); }
  });

  it('logs malformed snapshots and falls back to live loading', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const script = document.createElement('script');
    script.id = 'catalogue-bootstrap';
    script.type = 'application/json';
    script.textContent = '{broken';
    document.head.append(script);
    try {
      expect(readCatalogueBootstrap()).toBeNull();
      expect(log).toHaveBeenCalled();
    } finally { script.remove(); log.mockRestore(); }
  });
  it('selects and maps all four details for public and admin products', async () => {
    const detailedRow = {
      ...row, materials: ' Cotton ', dimensions: ' 10 cm ', included_items: ' 1 keychain ',
      seo_description: ' Handmade lavender crochet bunny. ',
      care_instructions: ' Spot clean ',
      custom_faq: [{ question: 'What fits?', answer: 'A phone.' }],
    };
    const published = queueQuery([{ ...detailedRow, product_profit_margins: [] }]);
    const managed = queueQuery([{
      ...detailedRow,
      product_profit_margins: { profit_margin_percent: 46.2, gst_percent: 5 },
    }]);
    const loadedProducts = [await fetchPublishedProducts(), await fetchManagedProducts()];
    expect(loadedProducts[0][0]).toMatchObject({
      materials: 'Cotton', dimensions: '10 cm', includedItems: '1 keychain', careInstructions: 'Spot clean',
      price: 300, profitMarginPercent: null, gstPercent: null, inStock: true,
      minimumOrderQuantity: 3,
      seoDescription: 'Handmade lavender crochet bunny.',
      customFaq: [{ question: 'What fits?', answer: 'A phone.' }],
    });
    expect(loadedProducts[1][0]).toMatchObject({
      materials: 'Cotton', dimensions: '10 cm', includedItems: '1 keychain', careInstructions: 'Spot clean',
      price: 300, profitMarginPercent: 46.2, gstPercent: 5, inStock: true,
      seoDescription: 'Handmade lavender crochet bunny.',
    });
    expect(published.select).toHaveBeenCalledWith(PRODUCT_COLUMNS);
    expect(managed.select).toHaveBeenCalledWith(PRODUCT_COLUMNS);
    expect(PRODUCT_COLUMNS).toContain('included_items, care_instructions');
    expect(PRODUCT_COLUMNS).toContain(
      'product_profit_margins(profit_margin_percent, gst_percent, time_spent, time_unit, labour_rate, material_cost, shipping_cost, packaging_cost, target_margin_percent)',
    );
    expect(PRODUCT_COLUMNS).toContain('public_slug');
    expect(loadedProducts[0][0].publicSlug).toBe('bunny');
    expect(loadedProducts[1][0].publicSlug).toBe('bunny');
  });

  it('keeps old, null and blank rows valid, including catalogue prefetch', async () => {
    window.cataloguePrefetch = Promise.resolve([{
      ...row, materials: null, dimensions: ' ', included_items: '', care_instructions: null,
    }]);
    const [product] = await fetchPublishedProducts();
    expect(product).toMatchObject({
      materials: undefined, dimensions: undefined, includedItems: undefined, careInstructions: undefined,
      price: 300, inStock: true,
    });
    expect(window.cataloguePrefetch).toBeUndefined();
    expect(from).not.toHaveBeenCalled();
    queueQuery([row]);
    expect((await fetchManagedProducts())[0].materials).toBeUndefined();
  });
});

describe('product detail persistence', () => {
  it('cleans up another admin photo after deleting its shared gallery row', async () => {
    queueQuery([row]);
    const [product] = await fetchManagedProducts();
    const deletion = queueQuery([{ id: 'gallery-1' }]);
    queueQuery(row);
    const imagePath = 'r2:products/original-admin/gallery-photo';
    await deleteVariantGalleryImage(product, { id: 'gallery-1', image: '/gallery.png', imagePath });
    expect(deletion.eq).toHaveBeenCalledWith('image_path', imagePath);
    expect(deleteImages).toHaveBeenCalledWith([imagePath]);
  });
  it('does not delete storage for an angle photo that changed or was already removed', async () => {
    queueQuery([row]);
    const [product] = await fetchManagedProducts();
    queueQuery([]);
    await expect(deleteVariantGalleryImage(product, {
      id: 'gallery-1', image: '/gallery.png', imagePath: 'r2:products/admin/old',
    })).rejects.toThrow('may have changed');
    expect(deleteImages).not.toHaveBeenCalled();
  });
  it('reports the partial removal and exact cleanup path if storage deletion fails', async () => {
    queueQuery([row]);
    const [product] = await fetchManagedProducts();
    queueQuery([{ id: 'gallery-1' }]);
    deleteImages.mockRejectedValueOnce(new Error('R2 unavailable'));
    await expect(deleteVariantGalleryImage(product, {
      id: 'gallery-1', image: '/gallery.png', imagePath: 'r2:products/admin/old',
    })).rejects.toThrow('storage cleanup failed. Contact an administrator to retry cleanup for r2:products/admin/old');
  });
  it('confirms a price change from 100 to 120 before reloading the product', async () => {
    queueQuery([{ ...row, price: 100 }]);
    const [product] = await fetchManagedProducts();
    const write = queueQuery({ id: row.id });
    queueQuery({ ...row, price: 120 });
    const saved = await updateProduct(product, { ...update, price: 120 });
    expect(write.update).toHaveBeenCalledWith(expect.objectContaining({ price: 120 }));
    expect(write.select).toHaveBeenCalledWith('id');
    expect(write.single).toHaveBeenCalled();
    expect(saved.price).toBe(120);
  });
  it('rejects a no-row update instead of reporting the unchanged product as saved', async () => {
    queueQuery([{ ...row, price: 100 }]);
    const [product] = await fetchManagedProducts();
    queueQuery(null);
    await expect(updateProduct(product, { ...update, price: 120, profitMarginPercent: 35 }))
      .rejects.toThrow('no product was updated');
    expect(from).toHaveBeenCalledTimes(2);
  });
  it('surfaces a blocked save with guidance to verify admin access', async () => {
    queueQuery([row]);
    const [product] = await fetchManagedProducts();
    queueQuery(null, { message: 'Cannot coerce the result to a single JSON object' });
    await expect(updateProduct(product, { ...update, price: 120 }))
      .rejects.toThrow('verify with your authenticator');
  });
  it('saves and reloads SEO summaries at the exact 160-character limit', async () => {
    const seoDescription = `${'a'.repeat(159)}.`;
    queueQuery([row]);
    const [product] = await fetchManagedProducts();
    const write = queueQuery({ id: row.id });
    queueQuery({ ...row, seo_description: seoDescription });
    const saved = await updateProduct(product, { ...update, seoDescription });
    expect(write.update.mock.calls[0][0].seo_description).toBe(seoDescription);
    expect(saved.seoDescription).toBe(seoDescription);
    await expect(updateProduct(product, { ...update, seoDescription: `${seoDescription}x` }))
      .rejects.toThrow('SEO description');
  });
  it('saves and reloads separately editable search copy and validates its limits', async () => {
    queueQuery([row]);
    const [product] = await fetchManagedProducts();
    const write = queueQuery({ id: row.id });
    queueQuery({ ...row, card_name: 'Card name', seo_heading: 'Page heading', seo_title: 'Search title' });
    const saved = await updateProduct(product, {
      ...update, cardName: ' Card name ', seoHeading: ' Page heading ', seoTitle: ' Search title ',
    });
    expect(write.update).toHaveBeenCalledWith(expect.objectContaining({
      card_name: 'Card name', seo_heading: 'Page heading', seo_title: 'Search title',
    }));
    expect(saved).toMatchObject({ cardName: 'Card name', seoHeading: 'Page heading', seoTitle: 'Search title' });
    await expect(updateProduct(product, { ...update, seoTitle: 'x'.repeat(61) }))
      .rejects.toThrow('seoTitle');
  });
  it('saves and reloads custom questions, rejecting incomplete entries', async () => {
    queueQuery([row]);
    const [product] = await fetchManagedProducts();
    const write = queueQuery({ id: row.id });
    const faq = [{ question: 'What fits?', answer: 'A phone.' }];
    queueQuery({ ...row, custom_faq: faq });
    const saved = await updateProduct(product, {
      ...update, customFaq: [{ question: ' What fits? ', answer: ' A phone. ' }],
    });
    expect(write.update).toHaveBeenCalledWith(expect.objectContaining({ custom_faq: faq }));
    expect(saved.customFaq).toEqual(faq);
    await expect(updateProduct(product, { ...update, customFaq: [{ question: 'Question?', answer: ' ' }] }))
      .rejects.toThrow('complete product questions');
  });
  it('stores trimmed snake-case details during upload and returns them on reload', async () => {
    queueQuery([]);
    const insert = queueQuery({ id: row.id });
    queueQuery({ id: 'variant-1' });
    queueQuery({ ...row, materials: 'Cotton', dimensions: '10 cm', included_items: '1 keychain', care_instructions: 'Spot clean' });
    const product = await publishProduct({
      ...draft, materials: ' Cotton ', dimensions: ' 10 cm ', includedItems: ' 1 keychain ', careInstructions: ' Spot clean ',
      seoDescription: ' Handmade lavender crochet bunny. ',
    });
    expect(insert.insert).toHaveBeenCalledWith(expect.objectContaining({
      materials: 'Cotton', dimensions: '10 cm', included_items: '1 keychain', care_instructions: 'Spot clean',
      price: 300, in_stock: true,
      seo_description: 'Handmade lavender crochet bunny.',
    }));
    expect(product.includedItems).toBe('1 keychain');
  });

  it('allows edits to clear details without overwriting omitted fields', async () => {
    queueQuery([{ ...row, materials: 'Cotton', dimensions: '10 cm' }]);
    const [product] = await fetchManagedProducts();
    const write = queueQuery({ id: row.id });
    queueQuery({ ...row, materials: null, dimensions: '10 cm', included_items: '1 keychain', care_instructions: 'Spot clean' });
    const edited = await updateProduct(product, {
      ...update, materials: ' ', includedItems: ' 1 keychain ', careInstructions: ' Spot clean ',
      seoDescription: '',
    });

    const payload = write.update.mock.calls[0][0];
    expect(payload).toMatchObject({ materials: null, included_items: '1 keychain', care_instructions: 'Spot clean', price: 300 });
    expect(payload.minimum_order_quantity).toBe(1);
    expect(payload).not.toHaveProperty('dimensions');
    expect(payload.seo_description).toBeNull();
    expect(payload).not.toHaveProperty('in_stock');
    expect(payload).not.toHaveProperty('available_quantity');
    expect(edited.materials).toBeUndefined();
    expect(edited.dimensions).toBe('10 cm');
  });

  it('persists the calculated product margin without affecting other product fields', async () => {
    queueQuery([row]);
    const [product] = await fetchManagedProducts();
    const write = queueQuery({ id: row.id });
    const marginWrite = queueQuery(null);
    queueQuery({
      ...row,
      product_profit_margins: { profit_margin_percent: 45.125, gst_percent: 5 },
    });

    const saved = await updateProduct(product, {
      ...update,
      profitMarginPercent: 45.125,
      gstPercent: 5,
    });

    expect(write.update.mock.calls[0][0]).not.toHaveProperty('profit_margin_percent');
    expect(marginWrite.upsert.mock.calls[0][0]).toMatchObject({ profit_margin_percent: 45.125 });
    expect(marginWrite.upsert.mock.calls[0][0]).toMatchObject({ gst_percent: 5 });
    expect(saved.profitMarginPercent).toBe(45.125);
    expect(saved.gstPercent).toBe(5);
  });

  it('saves and reloads every price discovery input for an individual product', async () => {
    queueQuery([row]);
    const [product] = await fetchManagedProducts();
    const write = queueQuery(null);
    const savedInputs = {
      timeSpent: '2.5',
      timeUnit: 'hours' as const,
      labourRate: '175.5',
      materialCost: '160',
      shippingCost: '100',
      packagingCost: '10',
      gstPercent: '5',
      targetMarginPercent: '45',
    };
    queueQuery({
      ...row,
      product_profit_margins: {
        profit_margin_percent: null,
        gst_percent: 5,
        time_spent: 2.5,
        time_unit: 'hours',
        labour_rate: 175.5,
        material_cost: 160,
        shipping_cost: 100,
        packaging_cost: 10,
        target_margin_percent: 45,
      },
    });

    const saved = await saveProductPriceDiscoveryInputs(product, savedInputs);

    expect(write.upsert.mock.calls[0][0]).toMatchObject({
      product_id: product.id,
      time_spent: 2.5,
      time_unit: 'hours',
      labour_rate: 175.5,
      material_cost: 160,
      shipping_cost: 100,
      packaging_cost: 10,
      gst_percent: 5,
      target_margin_percent: 45,
    });
    expect(saved.priceDiscoveryInputs).toEqual(savedInputs);
  });

  it('clears a product labour override and rejects invalid rates before writing', async () => {
    queueQuery([row]);
    const [product] = await fetchManagedProducts();
    const inputs = { timeSpent: '2', timeUnit: 'hours' as const, materialCost: '50',
      shippingCost: '100', packagingCost: '10', gstPercent: '5', targetMarginPercent: '45' };
    for (const labourRate of ['-1', 'Infinity', 'NaN', '10000.01']) {
      await expect(saveProductPriceDiscoveryInputs(product, { ...inputs, labourRate })).rejects.toThrow('Labour rate');
    }
    const write = queueQuery(null); queueQuery(row);
    await saveProductPriceDiscoveryInputs(product, { ...inputs, labourRate: '' });
    expect(write.upsert).toHaveBeenCalledWith(expect.objectContaining({ labour_rate: null }), { onConflict: 'product_id' });
  });

  it('rejects invalid calculated margins before writing', async () => {
    queueQuery([row]);
    const [product] = await fetchManagedProducts();
    for (const profitMarginPercent of [Number.NaN, Number.POSITIVE_INFINITY, 100.01]) {
      await expect(updateProduct(product, { ...update, profitMarginPercent }))
        .rejects.toThrow('finite percentage no greater than 100');
    }
    expect(from).toHaveBeenCalledTimes(1);
  });

  it('does not invent optional details when publishing', async () => {
    queueQuery([]);
    const insert = queueQuery({ id: row.id });
    queueQuery({ id: 'variant-1' });
    queueQuery(row);
    await publishProduct(draft);
    expect(insert.insert.mock.calls[0][0]).toHaveProperty('materials', 'Cotton yarn');
    expect(insert.insert.mock.calls[0][0]).not.toHaveProperty('dimensions');
    expect(insert.insert.mock.calls[0][0]).not.toHaveProperty('seo_description');
    expect(insert.insert.mock.calls[0][0]).not.toHaveProperty('sku');
  });

  it('rejects overlong details before uploads and propagates database errors', async () => {
    await expect(publishProduct({ ...draft, seoDescription: 'x'.repeat(161) })).rejects.toThrow('SEO description');
    await expect(publishProduct({ ...draft, dimensions: 'x'.repeat(1001) })).rejects.toThrow('at most');
    expect(upload).not.toHaveBeenCalled();
    queueQuery([row]);
    const [product] = await fetchManagedProducts();
    await expect(updateProduct(product, { ...update, materials: 'x'.repeat(1001) })).rejects.toThrow('at most');
    queueQuery(null, { message: 'Database unavailable' });
    await expect(updateProduct(product, { ...update, dimensions: '10 cm' })).rejects.toThrow('Database unavailable');
  });

  it('accepts the exact database detail limit', async () => {
    queueQuery([]);
    const insert = queueQuery({ id: row.id });
    queueQuery({ id: 'variant-1' });
    queueQuery(row);
    await publishProduct({ ...draft, materials: 'x'.repeat(1000) });
    expect(insert.insert.mock.calls[0][0].materials).toHaveLength(1000);
  });
});
