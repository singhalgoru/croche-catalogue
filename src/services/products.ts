import { loadSupabase } from '../lib/supabaseConfig';
import type {
  CategorySettings,
  Product,
  ProductDetails,
  ProductPricingInputs,
  ProductQuestion,
  ProductVariant,
  ProductVariantImage,
} from '../types/product';
import { convertImageForUpload } from '../utils/imageUploadConversion';
import { archiveImageOriginal } from './imageOriginals';
import { normalizeProductImageUrl } from '../utils/productImageUrl';
import { PRODUCT_COLUMNS } from './productColumns';
import { mapMakingVideo, type MakingVideoRow } from '../utils/makingVideo';
import { getNewProductSortOrder } from './catalogueOrder';
import { getProductPublishError } from '../utils/productPublishValidation';
import { normalizeVariantPricingInputs } from '../utils/variantPricing';
import { parseSpotlightSettings, type SpotlightSettings } from './spotlightSettings';
import type { AdminImageAsset } from './adminImageAssets';
import {
  cleanupProductImagesFromR2,
  isR2ImagePath,
  uploadImageToR2,
} from './r2ImageStorage';

declare global {
  interface Window {
    cataloguePrefetch?: Promise<ProductRow[]>;
  }
}

interface ProductProfitMarginRow {
  profit_margin_percent: number | null;
  gst_percent: number | null;
  time_spent: number | null;
  time_unit: 'hours' | 'minutes' | null;
  labour_rate?: number | null;
  material_cost: number | null;
  shipping_cost: number | null;
  packaging_cost: number | null;
  target_margin_percent: number | null;
}

interface ProductVariantImageRow {
  id: string;
  image_path: string;
  image_url: string;
  sort_order: number;
}

interface ProductVariantRow {
  product_variant_pricing?: { inputs: Partial<ProductPricingInputs> } | { inputs: Partial<ProductPricingInputs> }[] | null;
  id: string;
  public_slug: string;
  name: string;
  color: string;
  price: number | null;
  regular_price?: number | null;
  in_stock: boolean;
  available_quantity: number;
  image_path: string;
  image_url: string;
  sort_order: number;
  product_variant_images?: ProductVariantImageRow[];
}

interface ProductRow {
  product_making_videos?: MakingVideoRow | MakingVideoRow[] | null;
  id: string;
  sku?: string | null;
  public_slug: string;
  sort_order: number;
  name: string;
  card_name?: string | null;
  seo_heading?: string | null;
  seo_title?: string | null;
  category: Product['category'];
  description: string;
  seo_description?: string | null;
  google_product_category?: string | null;
  materials?: string | null;
  dimensions?: string | null;
  included_items?: string | null;
  care_instructions?: string | null;
  custom_faq?: ProductQuestion[];
  featured: boolean;
  price: number | null;
  regular_price?: number | null;
  discount_percent?: number;
  minimum_order_quantity: number;
  product_profit_margins?:
    | ProductProfitMarginRow
    | ProductProfitMarginRow[]
    | null;
  show_price: boolean;
  color: string;
  in_stock: boolean;
  image_path: string;
  image_url: string;
  published: boolean;
  published_at: string | null;
  created_at: string;
  product_variants?: ProductVariantRow[];
}

export interface NewVariant {
  name: string;
  color: string;
  price: number | null;
  priceDiscoveryInputs?: Partial<ProductPricingInputs> | null;
  inStock: boolean;
  availableQuantity: number;
  imageFile: File | null;
  imageAsset?: AdminImageAsset | null;
  /** Additional angle photos, either local files or registered library images. */
  galleryFiles?: Array<File | AdminImageAsset>;
}

export interface NewProduct extends ProductDetails {
  name: string;
  category: Product['category'];
  description: string;
  featured: boolean;
  price: number | null;
  showPrice: boolean;
  minimumOrderQuantity?: number;
  profitMarginPercent?: number;
  gstPercent?: number;
  priceDiscoveryInputs?: ProductPricingInputs;
  variants: NewVariant[];
}

export interface ManagedProduct extends Product {
  imagePath: string;
  published: boolean;
  publishedAt: string | null;
  createdAt: string;
  priceDiscoveryInputs?: ProductPricingInputs | null;
}

export interface ProductUpdate extends ProductDetails {
  googleProductCategory?: string | null;
  name: string;
  category: Product['category'];
  description: string;
  published: boolean;
  featured: boolean;
  price: number | null;
  minimumOrderQuantity: number;
  profitMarginPercent?: number | null;
  gstPercent?: number | null;
  priceDiscoveryInputs?: ProductPricingInputs;
  showPrice: boolean;
}

export interface VariantUpdate {
  name: string;
  color: string;
  price: number | null;
  priceDiscoveryInputs?: Partial<ProductPricingInputs> | null;
  inStock: boolean;
  availableQuantity: number;
  imageFile?: File | null;
  imageAsset?: AdminImageAsset | null;
}

export interface StagedVariantUpdate {
  original: ProductVariant;
  update: VariantUpdate;
}

export class VariantSaveUncertainError extends Error {}

const requireSupabase = async () => {
  const supabase = await loadSupabase();
  if (!supabase) {
    throw new Error(
      'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
    );
  }
  return supabase;
};

const priceDiscoveryColumns = (inputs: ProductPricingInputs) => {
  const labourRate = inputs.labourRate?.trim() ? Number(inputs.labourRate) : null;
  if (labourRate !== null && (!Number.isFinite(labourRate) || labourRate < 0 || labourRate > 10000)) {
    throw new Error('Labour rate must be a finite amount from 0 to 10,000 per hour, or blank for the default.');
  }
  if (
    [
      inputs.timeSpent,
      inputs.materialCost,
      inputs.shippingCost,
      inputs.packagingCost,
      inputs.gstPercent,
      inputs.targetMarginPercent,
    ].some((value) => !value.trim())
  ) {
    throw new Error('Complete the price discovery fields with valid non-negative values before saving.');
  }
  const values = {
    timeSpent: Number(inputs.timeSpent),
    materialCost: Number(inputs.materialCost),
    shippingCost: Number(inputs.shippingCost),
    packagingCost: Number(inputs.packagingCost),
    gstPercent: Number(inputs.gstPercent),
    targetMarginPercent: Number(inputs.targetMarginPercent),
  };
  if (
    Object.values(values).some((value) => !Number.isFinite(value) || value < 0)
    || values.gstPercent > 100
    || values.targetMarginPercent >= 100
    || (inputs.timeUnit !== 'hours' && inputs.timeUnit !== 'minutes')
  ) {
    throw new Error('Complete the price discovery fields with valid non-negative values before saving.');
  }
  return {
    time_spent: values.timeSpent,
    time_unit: inputs.timeUnit,
    labour_rate: labourRate,
    material_cost: values.materialCost,
    shipping_cost: values.shippingCost,
    packaging_cost: values.packagingCost,
    gst_percent: values.gstPercent,
    target_margin_percent: values.targetMarginPercent,
  };
};

const mapGalleryRow = (row: ProductVariantImageRow): ProductVariantImage => ({
  id: row.id,
  image: normalizeProductImageUrl(row.image_url),
  imagePath: row.image_path,
});

const mapVariantRow = (row: ProductVariantRow): ProductVariant => ({
  id: row.id,
  publicSlug: row.public_slug,
  name: row.name,
  color: row.color,
  price: row.price,
  regularPrice: row.regular_price,
  priceDiscoveryInputs: (Array.isArray(row.product_variant_pricing)
    ? row.product_variant_pricing[0] : row.product_variant_pricing)?.inputs ?? null,
  inStock: row.in_stock && row.available_quantity > 0,
  availableQuantity: row.available_quantity,
  image: normalizeProductImageUrl(row.image_url),
  imagePath: row.image_path,
  gallery: [...(row.product_variant_images ?? [])]
    .sort((left, right) => left.sort_order - right.sort_order)
    .map(mapGalleryRow),
});

const mapProductRow = (row: ProductRow): ManagedProduct => {
  const marginRow = Array.isArray(row.product_profit_margins)
    ? row.product_profit_margins[0]
    : row.product_profit_margins;
  const priceDiscoveryInputs = marginRow
    && marginRow.time_spent !== null
    && marginRow.time_unit !== null
    && marginRow.material_cost !== null
    && marginRow.shipping_cost !== null
    && marginRow.packaging_cost !== null
    && marginRow.gst_percent !== null
    && marginRow.target_margin_percent !== null
    ? {
        timeSpent: String(marginRow.time_spent),
        timeUnit: marginRow.time_unit,
        ...(marginRow.labour_rate == null ? {} : { labourRate: String(marginRow.labour_rate) }),
        materialCost: String(marginRow.material_cost),
        shippingCost: String(marginRow.shipping_cost),
        packagingCost: String(marginRow.packaging_cost),
        gstPercent: String(marginRow.gst_percent),
        targetMarginPercent: String(marginRow.target_margin_percent),
      }
    : null;
  const variants = [...(row.product_variants ?? [])]
    .sort((left, right) => left.sort_order - right.sort_order)
    .map(mapVariantRow);
  const fallbackVariant: ProductVariant = {
    id: `${row.id}-default`,
    name: 'Standard',
    color: row.color,
    price: null,
    inStock: row.in_stock,
    availableQuantity: row.in_stock ? 1 : 0,
    image: normalizeProductImageUrl(row.image_url),
    imagePath: row.image_path,
    gallery: [],
  };
  const resolvedVariants = variants.length > 0 ? variants : [fallbackVariant];
  const primaryVariant = resolvedVariants[0];

  return {
    id: row.id,
    sku: row.sku ?? undefined,
    publicSlug: row.public_slug,
    sortOrder: row.sort_order,
    name: row.name,
    cardName: row.card_name?.trim() || undefined,
    seoHeading: row.seo_heading?.trim() || undefined,
    seoTitle: row.seo_title?.trim() || undefined,
    category: row.category,
    price: row.price,
    regularPrice: row.regular_price,
    discountPercent: row.discount_percent ?? 0,
    minimumOrderQuantity: row.minimum_order_quantity ?? 1,
    profitMarginPercent: marginRow?.profit_margin_percent ?? null,
    gstPercent: marginRow?.gst_percent ?? null,
    priceDiscoveryInputs,
    showPrice: row.show_price,
    description: row.description,
    seoDescription: row.seo_description?.trim() || undefined,
    googleProductCategory: row.google_product_category ?? undefined,
    materials: row.materials?.trim() || undefined,
    dimensions: row.dimensions?.trim() || undefined,
    includedItems: row.included_items?.trim() || undefined,
    careInstructions: row.care_instructions?.trim() || undefined,
    customFaq: row.custom_faq ?? [],
    makingVideo: mapMakingVideo(row.product_making_videos),
    featured: row.featured,
    color: primaryVariant.color,
    inStock: resolvedVariants.some((variant) => variant.inStock),
    image: primaryVariant.image,
    imagePath: primaryVariant.imagePath,
    variants: resolvedVariants,
    published: row.published,
    publishedAt: row.published_at,
    createdAt: row.created_at,
  };
};

const productDetailColumns = (details: ProductDetails) => {
  const columns: {
    card_name?: string | null;
    seo_heading?: string | null;
    seo_title?: string | null;
    seo_description?: string | null;
    materials?: string | null;
    dimensions?: string | null;
    included_items?: string | null;
    care_instructions?: string | null;
    custom_faq?: ProductQuestion[];
  } = {};
  for (const [field, column, maxLength] of [
    ['cardName', 'card_name', 160],
    ['seoHeading', 'seo_heading', 160],
    ['seoTitle', 'seo_title', 60],
  ] as const) {
    const value = details[field];
    if (value === undefined) continue;
    if (typeof value !== 'string' || value.length > maxLength) {
      throw new Error(`Product ${field} must be text of at most ${maxLength} characters.`);
    }
    columns[column] = value.trim() || null;
  }
  if (details.seoDescription !== undefined) {
    if (typeof details.seoDescription !== 'string' || details.seoDescription.length > 160) {
      throw new Error('Product SEO description must be text of at most 160 characters.');
    }
    columns.seo_description = details.seoDescription.trim() || null;
  }
  if (details.customFaq !== undefined) {
    if (!Array.isArray(details.customFaq) || details.customFaq.length > 10
      || details.customFaq.some(item => typeof item.question !== 'string' || typeof item.answer !== 'string'
        || !item.question.trim() || item.question.trim().length > 300
        || !item.answer.trim() || item.answer.trim().length > 1000)) {
      throw new Error('Provide up to 10 complete product questions and answers (300 and 1,000 characters maximum).');
    }
    columns.custom_faq = details.customFaq.map(item => ({
      question: item.question.trim(),
      answer: item.answer.trim(),
    }));
  }
  const fields = [
    ['materials', 'materials'],
    ['dimensions', 'dimensions'],
    ['includedItems', 'included_items'],
    ['careInstructions', 'care_instructions'],
  ] as const;
  for (const [field, column] of fields) {
    const value = details[field];
    if (value === undefined) continue;
    if (typeof value !== 'string' || value.length > 1000) {
      throw new Error(`Product ${field} must be text of at most 1,000 characters.`);
    }
    columns[column] = value.trim() || null;
  }
  return columns;
};

const getCurrentUser = async () => {
  const client = await requireSupabase();
  const {
    data: { user },
    error,
  } = await client.auth.getUser();

  if (error) throw new Error(`Unable to verify the admin account: ${error.message}`);
  if (!user) throw new Error('You must be signed in to manage catalogue products.');
  return { client, user };
};

const uploadProductImage = async (file: File) => {
  const uploadFile = await convertImageForUpload(file);
  const imageId = await archiveImageOriginal(file);
  return uploadImageToR2(uploadFile, imageId);
};

const removeManagedImage = async (imagePath: string) => {
  if (isR2ImagePath(imagePath)) {
    await cleanupProductImagesFromR2([imagePath]);
    return;
  }
  const client = await requireSupabase();
  const { error } = await client.storage.from('product-images').remove([imagePath]);
  if (error) throw new Error(`Unable to remove a product image: ${error.message}`);
};

const cleanupUploadedImages = async (paths: string[]) => {
  if (paths.length === 0) return;
  await cleanupProductImagesFromR2(paths.filter(isR2ImagePath));
  const storagePaths = paths.filter((path) => !isR2ImagePath(path));
  if (storagePaths.length === 0) return;
  const client = await requireSupabase();
  const { error } = await client.storage.from('product-images').remove(storagePaths);
  if (error) throw new Error(`Image cleanup failed: ${error.message}`);
};

const fetchProductById = async (productId: string): Promise<ManagedProduct> => {
  const client = await requireSupabase();
  const { data, error } = await client
    .from('products')
    .select(PRODUCT_COLUMNS)
    .eq('id', productId)
    .single();
  if (error) throw new Error(`Unable to reload the product: ${error.message}`);
  return mapProductRow(data as ProductRow);
};

const syncProductSummary = async (productId: string) => {
  const product = await fetchProductById(productId);
  const primary = product.variants[0];
  const client = await requireSupabase();
  const { error } = await client
    .from('products')
    .update({
      color: primary.color,
      in_stock: product.variants.some((variant) => variant.inStock),
      image_path: primary.imagePath,
      image_url: primary.image,
      updated_at: new Date().toISOString(),
    })
    .eq('id', productId);
  if (error) throw new Error(`Unable to update the product preview: ${error.message}`);
};

export function readCatalogueBootstrap(): {
  products: Product[];
  categories: CategorySettings[];
  homepage: { title: string; description: string; canonical: string };
  bestsellers: string[];
  spotlight?: SpotlightSettings;
} | null {
  const source = document.getElementById('catalogue-bootstrap')?.textContent;
  if (!source) return null;
  try {
    const data = JSON.parse(source) as {
      products: ProductRow[];
      categories: CategorySettings[];
      homepage: { title: string; description: string; canonical: string };
      bestsellers?: unknown;
      spotlight?: unknown;
    };
    if (!Array.isArray(data.products) || !Array.isArray(data.categories) ||
        !data.homepage || typeof data.homepage.title !== 'string' ||
        typeof data.homepage.description !== 'string' || typeof data.homepage.canonical !== 'string') {
      throw new Error('Invalid catalogue bootstrap data.');
    }
    const bestsellers = Array.isArray(data.bestsellers)
      ? data.bestsellers.filter((id): id is string => typeof id === 'string')
      : [];
    const spotlight = data.spotlight === undefined ? undefined : parseSpotlightSettings(data.spotlight);
    return { products: data.products.map(mapProductRow), categories: data.categories, homepage: data.homepage, bestsellers, spotlight };
  } catch (error) {
    console.error('Unable to read the initial catalogue snapshot:', error);
    return null;
  }
}

export async function fetchPublishedProducts(): Promise<Product[]> {
  const initial = window.cataloguePrefetch;
  window.cataloguePrefetch = undefined;
  if (initial) return (await initial as ProductRow[]).map(mapProductRow);
  const client = await requireSupabase();
  const { data, error } = await client
    .from('products')
    .select(PRODUCT_COLUMNS)
    .eq('published', true)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: false });
  if (error) throw new Error(`Unable to load uploaded products: ${error.message}`);
  return (data as ProductRow[]).map(mapProductRow);
}

export async function fetchManagedProducts(): Promise<ManagedProduct[]> {
  const client = await requireSupabase();
  const { data, error } = await client
    .from('products')
    .select(PRODUCT_COLUMNS)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: false });
  if (error) throw new Error(`Unable to load products for management: ${error.message}`);
  return (data as ProductRow[]).map(mapProductRow);
}

export async function publishProduct(product: NewProduct): Promise<Product> {
  if (product.variants.length === 0) throw new Error('Add at least one product variant.');
  const publishError = getProductPublishError(product);
  if (publishError) throw new Error(publishError);
  if (product.variants.some(variant => !variant.name.trim() || (!variant.imageFile && !variant.imageAsset)
    || (variant.imageFile && variant.imageAsset))) {
    throw new Error('Every variant needs a name and image before publishing.');
  }
  const details = productDetailColumns(product);
  const minimumOrderQuantity = product.minimumOrderQuantity ?? 1;
  if (!Number.isInteger(minimumOrderQuantity) || minimumOrderQuantity < 1 || minimumOrderQuantity > 99) {
    throw new Error('Minimum order quantity must be a whole number from 1 to 99.');
  }
  const pricingInputs = product.priceDiscoveryInputs === undefined
    ? undefined : priceDiscoveryColumns(product.priceDiscoveryInputs);
  const variantPricing = product.variants.map(variant => normalizeVariantPricingInputs(variant.priceDiscoveryInputs));
  if (product.profitMarginPercent !== undefined &&
      (!Number.isFinite(product.profitMarginPercent) || product.profitMarginPercent > 100)) {
    throw new Error('Enter a valid profit margin no greater than 100%.');
  }
  if (product.gstPercent !== undefined &&
      (!Number.isFinite(product.gstPercent) || product.gstPercent < 0 || product.gstPercent > 100)) {
    throw new Error('Enter a valid GST rate from 0 to 100%.');
  }
  const { client, user } = await getCurrentUser();
  const { data: firstProduct, error: orderError } = await client
    .from('products')
    .select('sort_order')
    .order('sort_order', { ascending: true })
    .limit(1);
  if (orderError) {
    throw new Error(`Unable to determine the product display order: ${orderError.message}`);
  }
  const firstSortOrder =
    (firstProduct as Array<{ sort_order: number }> | null)?.[0]?.sort_order ?? 0;
  const nextSortOrder = getNewProductSortOrder(firstSortOrder);
  const uploads: Array<{ imagePath: string; imageUrl: string }> = [];
  const uploadedPaths: string[] = [];
  let createdProductId: string | null = null;
  let productInsertStarted = false;
  let productComplete = false;

  try {
    for (const variant of product.variants) {
      if (variant.imageFile) {
        const upload = await uploadProductImage(variant.imageFile);
        uploads.push(upload);
        uploadedPaths.push(upload.imagePath);
      } else if (variant.imageAsset) {
        uploads.push({ imagePath: variant.imageAsset.image_path, imageUrl: variant.imageAsset.image_url });
      } else {
        throw new Error('Every variant needs a name and image before publishing.');
      }
    }

    const primary = product.variants[0];
    const primaryUpload = uploads[0];
    productInsertStarted = true;
    const { data, error: productError } = await client
      .from('products')
      .insert({
        name: product.name,
        category: product.category,
        description: product.description,
        ...details,
        featured: product.featured,
        price: product.price,
        minimum_order_quantity: minimumOrderQuantity,
        show_price: product.showPrice,
        color: primary.color,
        in_stock: product.variants.some((variant) => variant.inStock),
        image_path: primaryUpload.imagePath,
        image_url: primaryUpload.imageUrl,
        ...(primary.imageAsset ? { library_image_path: primaryUpload.imagePath } : {}),
        published: true,
        sort_order: nextSortOrder,
        created_by: user.id,
      })
      .select('id')
      .single();
    if (productError) {
      throw new Error(`Unable to confirm product publication: ${productError.message}`);
    }

    const productId = (data as { id: string }).id;
    createdProductId = productId;

    if (pricingInputs !== undefined || product.profitMarginPercent !== undefined || product.gstPercent !== undefined) {
      const { error: pricingError } = await client.from('product_profit_margins').upsert({
        product_id: productId,
        ...pricingInputs,
        ...(product.profitMarginPercent === undefined ? {} : { profit_margin_percent: product.profitMarginPercent }),
        ...(product.gstPercent === undefined ? {} : { gst_percent: product.gstPercent }),
        updated_at: new Date().toISOString(),
      }, { onConflict: 'product_id' });
      if (pricingError) {
        throw new Error(`Unable to save price discovery: ${pricingError.message}`);
      }
    }

    for (const [index, variant] of product.variants.entries()) {
      const { data: variantData, error: variantError } = await client
        .from('product_variants')
        .insert({
          product_id: productId,
          name: variant.name.trim(),
          color: variant.color,
          price: variant.price,
          in_stock: variant.inStock && variant.availableQuantity > 0,
          available_quantity: variant.availableQuantity,
          image_path: uploads[index].imagePath,
          image_url: uploads[index].imageUrl,
          ...(variant.imageAsset ? { library_image_path: uploads[index].imagePath } : {}),
          sort_order: index,
        })
        .select('id')
        .single();
      if (variantError) {
        throw new Error(`Unable to publish product variants: ${variantError.message}`);
      }

      const variantId = (variantData as { id: string }).id;
      if (Object.keys(variantPricing[index]).length) {
        const { error: pricingError } = await client.from('product_variant_pricing').insert({
          variant_id: variantId, inputs: variantPricing[index],
        });
        if (pricingError) {
          throw new Error(`Unable to save variant price discovery: ${pricingError.message}`);
        }
      }
      const galleryFiles = variant.galleryFiles ?? [];
      for (const [galleryIndex, image] of galleryFiles.entries()) {
        const galleryUpload = image instanceof File ? await uploadProductImage(image)
          : { imagePath: image.image_path, imageUrl: image.image_url };
        if (image instanceof File) uploadedPaths.push(galleryUpload.imagePath);
        const { error: galleryError } = await client.from('product_variant_images').insert({
          variant_id: variantId,
          image_path: galleryUpload.imagePath,
          image_url: galleryUpload.imageUrl,
          ...(!(image instanceof File) ? { library_image_path: image.image_path } : {}),
          sort_order: galleryIndex,
        });
        if (galleryError) {
          throw new Error(`Unable to publish variant gallery images: ${galleryError.message}`);
        }
      }
    }

    productComplete = true;
    return await fetchProductById(productId);
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Unable to publish the product.';
    if (productComplete) {
      throw new Error(`The product was published, but could not be reloaded: ${reason}. Check Manage products; do not publish it again.`);
    }
    if (productInsertStarted && !createdProductId) {
      throw new Error(`${reason}. Uploaded images were retained for safety. Check Manage products before retrying.`);
    }
    if (createdProductId) {
      const rollback = await client.from('products').delete().eq('id', createdProductId).select('id')
        .then(result => result, (failure: unknown) => {
          throw new Error(`${reason}. Unable to confirm removal of the incomplete product: ${failure instanceof Error ? failure.message : 'Connection failed'}. Review it in Manage products before retrying.`);
        });
      const { data, error: rollbackError } = rollback;
      if (rollbackError || !Array.isArray(data) || data.length !== 1) {
        throw new Error(`${reason}. Unable to confirm removal of the incomplete product${rollbackError ? `: ${rollbackError.message}` : '.'} Review it in Manage products before retrying.`);
      }
    }
    try {
      await cleanupUploadedImages(uploadedPaths);
    } catch (cleanupError) {
      throw new Error(
        `${error instanceof Error ? error.message : 'Unable to publish the product.'} ${
          cleanupError instanceof Error ? cleanupError.message : ''
        }`.trim(),
      );
    }
    if (createdProductId) throw new Error(`${reason}. The product was not published.`);
    throw error;
  }
}

export async function reorderProducts(productIds: string[]): Promise<void> {
  const client = await requireSupabase();
  const { error } = await client.rpc('reorder_catalogue_products', {
    ordered_product_ids: productIds,
  });
  if (error) throw new Error(`Unable to save product display order: ${error.message}`);
}

export interface ProductDescriptionChange {
  id: string;
  description: string;
  seoDescription: string;
  originalDescription: string;
  originalSeoDescription: string;
}

export async function bulkUpdateProductDescriptions(changes: ProductDescriptionChange[]): Promise<number> {
  if (changes.length === 0 || changes.length > 100 || new Set(changes.map(change => change.id)).size !== changes.length) {
    throw new Error('Select between 1 and 100 distinct products per batch.');
  }
  for (const change of changes) {
    if (!change.description.trim() || change.description.length > 2000) {
      throw new Error('Each product description must contain between 1 and 2,000 characters.');
    }
    productDetailColumns({ seoDescription: change.seoDescription });
  }
  const { client } = await getCurrentUser();
  const { data, error } = await client.rpc('bulk_update_product_descriptions', { changes });
  if (error) throw new Error(`Unable to save bulk descriptions: ${error.message}`);
  if (data !== changes.length) throw new Error('The database returned an unexpected bulk-save count. Refresh products to verify the saved changes.');
  return data;
}

export async function updateProduct(
  product: ManagedProduct,
  update: ProductUpdate,
): Promise<ManagedProduct> {
  if (!product.published && update.published) {
    const publishError = getProductPublishError({
      ...product, ...update,
      materials: update.materials ?? product.materials,
      includedItems: update.includedItems ?? product.includedItems,
    });
    if (publishError) throw new Error(publishError);
    if (product.variants.length === 0 || product.variants.some(variant => !variant.name.trim() || !variant.image)) {
      throw new Error('Every variant needs a name and image before publishing.');
    }
  }
  if (
    !Number.isInteger(update.minimumOrderQuantity)
    || update.minimumOrderQuantity < 1
    || update.minimumOrderQuantity > 99
  ) {
    throw new Error('Minimum order quantity must be a whole number between 1 and 99.');
  }
  if (
    update.profitMarginPercent !== undefined
    && update.profitMarginPercent !== null
    && (!Number.isFinite(update.profitMarginPercent) || update.profitMarginPercent > 100)
  ) {
    throw new Error('Product profit margin must be a finite percentage no greater than 100.');
  }
  if (
    update.gstPercent !== undefined
    && update.gstPercent !== null
    && (!Number.isFinite(update.gstPercent) || update.gstPercent < 0 || update.gstPercent > 100)
  ) {
    throw new Error('Product GST rate must be a finite percentage between 0 and 100.');
  }
  const pricingInputs = update.priceDiscoveryInputs === undefined
    ? undefined
    : priceDiscoveryColumns(update.priceDiscoveryInputs);
  const details = productDetailColumns(update);
  if (update.googleProductCategory && !/^\d{1,10}$/.test(update.googleProductCategory)) {
    throw new Error('Google product category must be a numeric taxonomy ID.');
  }
  const { client } = await getCurrentUser();
  const { data: updatedProduct, error } = await client
    .from('products')
    .update({
      name: update.name,
      category: update.category,
      description: update.description,
      ...details,
      ...(update.googleProductCategory !== undefined ? { google_product_category: update.googleProductCategory || null } : {}),
      published: update.published,
      featured: update.featured,
      price: update.price,
      minimum_order_quantity: update.minimumOrderQuantity,
      show_price: update.showPrice,
      updated_at: new Date().toISOString(),
    })
    .eq('id', product.id)
    .select('id')
    .single();
  if (error) {
    throw new Error(`Unable to update ${product.name}: ${error.message}. No update was confirmed. If your admin verification expired, verify with your authenticator and try saving again.`);
  }
  if (!updatedProduct || updatedProduct.id !== product.id) {
    throw new Error(`Unable to update ${product.name}: no product was updated. Verify your admin access with your authenticator and try saving again.`);
  }
  if (update.profitMarginPercent !== undefined || pricingInputs !== undefined) {
    const marginQuery = client.from('product_profit_margins');
    const marginResult = update.profitMarginPercent === null && pricingInputs === undefined
      ? await marginQuery.delete().eq('product_id', product.id)
      : await marginQuery.upsert({
          product_id: product.id,
        ...(update.profitMarginPercent === undefined
          ? {}
          : { profit_margin_percent: update.profitMarginPercent }),
        ...(update.gstPercent === undefined ? {} : { gst_percent: update.gstPercent }),
        ...pricingInputs,
        updated_at: new Date().toISOString(),
        }, { onConflict: 'product_id' });
    if (marginResult.error) {
      throw new Error(`Unable to save ${product.name}'s profit margin: ${marginResult.error.message}`);
    }
  }
  return fetchProductById(product.id);
}

export async function saveProductPriceDiscoveryInputs(
  product: ManagedProduct,
  inputs: ProductPricingInputs,
): Promise<ManagedProduct> {
  const columns = priceDiscoveryColumns(inputs);
  const { client } = await getCurrentUser();
  const { error } = await client
    .from('product_profit_margins')
    .upsert({
      product_id: product.id,
      ...columns,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'product_id' });
  if (error) {
    throw new Error(`Unable to save price discovery values for ${product.name}: ${error.message}`);
  }
  return fetchProductById(product.id);
}

export async function addProductVariant(
  product: ManagedProduct,
  variant: NewVariant,
): Promise<ManagedProduct> {
  if ((!variant.imageFile && !variant.imageAsset) || (variant.imageFile && variant.imageAsset)) {
    throw new Error('Choose an image for the new variant.');
  }
  const pricingInputs = normalizeVariantPricingInputs(variant.priceDiscoveryInputs);
  const { client } = await getCurrentUser();
  const upload = variant.imageFile ? await uploadProductImage(variant.imageFile)
    : { imagePath: variant.imageAsset!.image_path, imageUrl: variant.imageAsset!.image_url };
  const galleryUploads: Array<{ imagePath: string; imageUrl: string }> = [];
  let createdVariantId: string | null = null;
  let insertStarted = false;

  try {
    insertStarted = true;
    const { data, error } = await client
      .from('product_variants')
      .insert({
        product_id: product.id,
        name: variant.name.trim(),
        color: variant.color,
        price: variant.price,
        in_stock: variant.inStock && variant.availableQuantity > 0,
        available_quantity: variant.availableQuantity,
        image_path: upload.imagePath,
        image_url: upload.imageUrl,
        ...(variant.imageAsset ? { library_image_path: upload.imagePath } : {}),
        sort_order: product.variants.length,
      })
      .select('id')
      .single();
    if (error) throw new Error(`Unable to add the variant: ${error.message}`);

    const variantId = (data as { id: string }).id;
    createdVariantId = variantId;
    if (Object.keys(pricingInputs).length) {
      const { error: pricingError } = await client.from('product_variant_pricing').insert({
        variant_id: variantId, inputs: pricingInputs,
      });
      if (pricingError) {
        throw new Error(`Unable to save variant price discovery: ${pricingError.message}`);
      }
    }
    const galleryFiles = variant.galleryFiles ?? [];
    for (const [galleryIndex, image] of galleryFiles.entries()) {
      const galleryUpload = image instanceof File ? await uploadProductImage(image)
        : { imagePath: image.image_path, imageUrl: image.image_url };
      if (image instanceof File) galleryUploads.push(galleryUpload);
      const { error: galleryError } = await client.from('product_variant_images').insert({
        variant_id: variantId,
        image_path: galleryUpload.imagePath,
        image_url: galleryUpload.imageUrl,
        ...(!(image instanceof File) ? { library_image_path: image.image_path } : {}),
        sort_order: galleryIndex,
      });
      if (galleryError) throw new Error(`Unable to add the gallery image: ${galleryError.message}`);
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Unable to add the variant.';
    if (insertStarted && !createdVariantId) {
      throw new Error(`${reason}. ${variant.imageFile ? 'The uploaded image was retained for safety. ' : ''}Reopen the product before retrying.`);
    }
    if (createdVariantId) {
      let rollback;
      try {
        rollback = await client.from('product_variants').delete().eq('id', createdVariantId).select('id');
      } catch (rollbackFailure) {
        throw new Error(`${reason}. Unable to confirm removal of the incomplete variant: ${rollbackFailure instanceof Error ? rollbackFailure.message : 'Connection failed'}. Reopen the product before retrying.`);
      }
      const { data, error: rollbackError } = rollback;
      if (rollbackError || !Array.isArray(data) || data.length !== 1) {
        throw new Error(`${reason}. Unable to confirm removal of the incomplete variant${rollbackError ? `: ${rollbackError.message}` : '.'} Reopen the product before retrying.`);
      }
    }
    await cleanupUploadedImages([
      ...(variant.imageFile ? [upload.imagePath] : []),
      ...galleryUploads.map((item) => item.imagePath),
    ]);
    throw new Error(`${reason}. The variant was not added.`);
  }

  try {
    await syncProductSummary(product.id);
    return await fetchProductById(product.id);
  } catch (error) {
    throw new Error(`The variant was added but could not be refreshed: ${error instanceof Error ? error.message : 'Unknown error'}. Reopen the product; do not add it again.`);
  }
}

export async function addVariantGalleryImage(
  product: ManagedProduct,
  variant: ProductVariant,
  image: File | AdminImageAsset,
): Promise<ManagedProduct> {
  const { client } = await getCurrentUser();
  const isFile = image instanceof File;
  const upload = isFile ? await uploadProductImage(image)
    : { imagePath: image.image_path, imageUrl: image.image_url };
  const { error } = await client.from('product_variant_images').insert({
    variant_id: variant.id,
    image_path: upload.imagePath,
    image_url: upload.imageUrl,
    ...(!isFile ? { library_image_path: upload.imagePath } : {}),
    sort_order: variant.gallery.length,
  });
  if (error) {
    throw new Error(`Unable to confirm the gallery image was added: ${error.message}. ${isFile ? 'The uploaded image was retained for safety. ' : ''}Reopen the product before retrying.`);
  }
  try {
    return await fetchProductById(product.id);
  } catch (error) {
    throw new Error(`The gallery image was added but the product could not be refreshed: ${error instanceof Error ? error.message : 'Unknown error'}. Reopen the product; do not add it again.`);
  }
}

export async function deleteVariantGalleryImage(
  product: ManagedProduct,
  image: ProductVariantImage,
): Promise<ManagedProduct> {
  const { client } = await getCurrentUser();
  const { data, error } = await client
    .from('product_variant_images')
    .delete()
    .eq('id', image.id)
    .eq('image_path', image.imagePath)
    .select('id');
  if (error) throw new Error(`Unable to remove the gallery image: ${error.message}`);
  // A blocked row-level-security policy reports success with zero rows
  // affected instead of an error, which previously left the thumbnail
  // looking "stuck" after pressing the remove button. Surface that as a
  // real error instead of silently doing nothing.
  if (!data || data.length === 0) {
    throw new Error(
      'Unable to remove the gallery image: it may have changed, already been removed, or you may not have permission. Refresh and try again.',
    );
  }
  try {
    await removeManagedImage(image.imagePath);
  } catch (reason) {
    throw new Error(`The photo was removed from the product, but its storage cleanup failed. Contact an administrator to retry cleanup for ${image.imagePath}. ${reason instanceof Error ? reason.message : 'Storage cleanup failed.'}`);
  }
  return fetchProductById(product.id);
}

export async function replaceVariantGalleryImage(
  product: ManagedProduct,
  image: ProductVariantImage,
  imageFile: File,
): Promise<ManagedProduct> {
  const { client } = await getCurrentUser();
  const upload = await uploadProductImage(imageFile);
  const { data, error } = await client
    .from('product_variant_images')
    .update({
      image_path: upload.imagePath,
      image_url: upload.imageUrl,
    })
    .eq('id', image.id)
    .select('id');
  if (error) {
    await cleanupUploadedImages([upload.imagePath]);
    throw new Error(`Unable to update the gallery image: ${error.message}`);
  }
  if (!data || data.length === 0) {
    await cleanupUploadedImages([upload.imagePath]);
    throw new Error(
      'Unable to update the gallery image: it may have already been removed or you may not have permission.',
    );
  }
  await removeManagedImage(image.imagePath);
  return fetchProductById(product.id);
}

export async function setVariantMainImage(
  product: ManagedProduct,
  variant: ProductVariant,
  image: ProductVariantImage,
): Promise<ManagedProduct> {
  const { client } = await getCurrentUser();
  // Swap the two rows' image references rather than moving storage files:
  // the chosen gallery image becomes the variant's main photo, and the
  // previous main photo takes its place in the gallery.
  const { data: variantData, error: variantError } = await client
    .from('product_variants')
    .update({
      image_path: image.imagePath,
      image_url: image.image,
      updated_at: new Date().toISOString(),
    })
    .eq('id', variant.id)
    .select('id');
  if (variantError) throw new Error(`Unable to set the main image: ${variantError.message}`);
  if (!variantData || variantData.length === 0) {
    throw new Error('Unable to set the main image: no matching variant row was updated.');
  }

  const { data: galleryData, error: galleryError } = await client
    .from('product_variant_images')
    .update({ image_path: variant.imagePath, image_url: variant.image })
    .eq('id', image.id)
    .select('id');
  if (galleryError) throw new Error(`Unable to set the main image: ${galleryError.message}`);
  // Row-level-security policies that block the update (e.g. a missing
  // UPDATE policy) report success with zero rows affected rather than an
  // error, which previously left the old main image swapped away with no
  // gallery row taking its place. Fail loudly instead of corrupting data.
  if (!galleryData || galleryData.length === 0) {
    throw new Error('Unable to set the main image: no matching gallery row was updated.');
  }

  await syncProductSummary(product.id);
  return fetchProductById(product.id);
}

export async function updateProductVariant(
  product: ManagedProduct,
  variant: ProductVariant,
  update: VariantUpdate,
): Promise<ManagedProduct> {
  if (update.priceDiscoveryInputs !== undefined || update.imageAsset) {
    const saved = await saveProductVariantEdits(product, [{ original: variant, update }]);
    if (!saved.product) throw new Error(saved.warning ?? 'Unable to reload the saved variant.');
    return saved.product;
  }
  const { client } = await getCurrentUser();
  const upload = update.imageFile ? await uploadProductImage(update.imageFile) : null;
  const { error } = await client
    .from('product_variants')
    .update({
      name: update.name.trim(),
      color: update.color,
      price: update.price,
      in_stock: update.inStock && update.availableQuantity > 0,
      available_quantity: update.availableQuantity,
      ...(upload ? { image_path: upload.imagePath, image_url: upload.imageUrl } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq('id', variant.id);

  if (error) {
    if (upload) await cleanupUploadedImages([upload.imagePath]);
    throw new Error(`Unable to update the variant: ${error.message}`);
  }
  if (upload) await removeManagedImage(variant.imagePath);
  await syncProductSummary(product.id);
  return fetchProductById(product.id);
}

export async function saveProductVariantEdits(
  product: ManagedProduct,
  changes: StagedVariantUpdate[],
): Promise<{ product: ManagedProduct | null; warning: string | null }> {
  const pricingInputs = changes.map(({ update }) => update.priceDiscoveryInputs === undefined
    ? undefined : normalizeVariantPricingInputs(update.priceDiscoveryInputs));
  const { client } = await getCurrentUser();
  const uploads: Array<{ imagePath: string; imageUrl: string } | null> = [];
  try {
    for (const { update } of changes) {
      if (update.imageFile && update.imageAsset) throw new Error('Choose either a file or a library image for each variant.');
      uploads.push(update.imageFile ? await uploadProductImage(update.imageFile) : null);
    }
  } catch (failure) {
    try {
      await cleanupUploadedImages(uploads.flatMap(upload => upload ? [upload.imagePath] : []));
    } catch (cleanupFailure) {
      throw new Error(`Image upload failed: ${failure instanceof Error ? failure.message : 'Unknown error'}. Uploaded image cleanup also failed: ${cleanupFailure instanceof Error ? cleanupFailure.message : 'Unknown error'}.`);
    }
    throw failure;
  }
  const edits = changes.map(({ original, update }, index) => ({
    id: original.id,
    expected_name: original.name,
    expected_color: original.color,
    expected_price: original.price,
    expected_in_stock: original.inStock,
    expected_quantity: original.availableQuantity,
    expected_image_path: original.imagePath,
    name: update.name.trim(),
    color: update.color,
    price: update.price,
    in_stock: update.inStock,
    quantity: update.availableQuantity,
    image_path: uploads[index]?.imagePath ?? update.imageAsset?.image_path ?? original.imagePath,
    image_url: uploads[index]?.imageUrl ?? update.imageAsset?.image_url ?? original.image,
    ...(update.imageAsset ? { library_image_path: update.imageAsset.image_path } : {}),
    ...(pricingInputs[index] === undefined ? {} : {
      expected_pricing_inputs: original.priceDiscoveryInputs ?? {},
      pricing_inputs: pricingInputs[index],
    }),
  }));
  let result: Awaited<ReturnType<typeof client.rpc>>;
  try {
    result = await client.rpc('save_product_variant_edits', {
      p_product_id: product.id,
      p_edits: edits,
    });
  } catch (failure) {
    throw new VariantSaveUncertainError(
      `Variant save could not be confirmed: ${failure instanceof Error ? failure.message : 'Connection failed'}. Close and reopen the editor to check the latest values before trying again.`,
    );
  }
  const { data, error } = result;
  if (error || data !== true) {
    throw new VariantSaveUncertainError(
      `Variant save could not be confirmed${error ? `: ${error.message}` : '.'} Close and reopen the editor to check the latest values before trying again.`,
    );
  }
  try {
    return { product: await fetchProductById(product.id), warning: null };
  } catch (failure) {
    return {
      product: null,
      warning: `Variant changes were saved, but the product could not be reloaded: ${failure instanceof Error ? failure.message : 'Unknown error'}. Close and reopen the editor before making further changes.`,
    };
  }
}

export async function recordVariantSale(
  product: ManagedProduct,
  variant: ProductVariant,
  soldQuantity: number,
): Promise<ManagedProduct> {
  const quantity = Math.round(soldQuantity);
  if (quantity < 1) throw new Error('Sold quantity must be at least 1.');
  if (quantity > variant.availableQuantity) {
    throw new Error(`Only ${variant.availableQuantity} item(s) are available.`);
  }

  const { client } = await getCurrentUser();
  const { error } = await client.rpc('record_variant_sale', {
    target_variant_id: variant.id,
    sold_quantity: quantity,
  });
  if (error) throw new Error(`Unable to record the sale: ${error.message}`);
  return fetchProductById(product.id);
}

export async function addVariantStock(
  product: ManagedProduct,
  variant: ProductVariant,
  addedQuantity: number,
): Promise<ManagedProduct> {
  const quantity = Math.round(addedQuantity);
  if (quantity < 1) throw new Error('Added quantity must be at least 1.');

  const { client } = await getCurrentUser();
  const { error } = await client.rpc('add_variant_stock', {
    target_variant_id: variant.id,
    added_quantity: quantity,
  });
  if (error) throw new Error(`Unable to add stock: ${error.message}`);
  return fetchProductById(product.id);
}

export async function reduceVariantStock(
  product: ManagedProduct,
  variant: ProductVariant,
  removedQuantity: number,
): Promise<ManagedProduct> {
  if (!Number.isSafeInteger(removedQuantity) || removedQuantity < 1) {
    throw new Error('Stock reduction must be a whole number of at least 1.');
  }
  if (removedQuantity > variant.availableQuantity) {
    throw new Error(`Only ${variant.availableQuantity} item(s) are available to reduce.`);
  }
  const { client } = await getCurrentUser();
  const { error } = await client.rpc('reduce_variant_stock', {
    target_variant_id: variant.id,
    removed_quantity: removedQuantity,
  });
  if (error) throw new Error(`Unable to reduce stock: ${error.message}`);
  return fetchProductById(product.id);
}

export async function updateVariantInventory(variant: ProductVariant, quantity: number): Promise<void> {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 2147483647) {
    throw new Error('Enter a non-negative whole number up to 2,147,483,647.');
  }
  const { client } = await getCurrentUser();
  const { error } = await client.rpc('update_variant_inventory', {
    target_variant_id: variant.id,
    expected_quantity: variant.availableQuantity,
    expected_in_stock: variant.inStock,
    new_quantity: quantity,
  });
  if (error) throw new Error(`Unable to update inventory: ${error.message}`);
}

export async function setProductDiscount(productId: string, percentOff: number): Promise<void> {
  if (!Number.isInteger(percentOff) || percentOff < 0 || percentOff > 90) {
    throw new Error('Choose a whole percentage from 1 to 90, or 0 to remove the discount.');
  }
  const { client } = await getCurrentUser();
  const { error } = await client.rpc('set_product_discount', {
    target_product_id: productId, percent_off: percentOff,
  });
  if (error) throw new Error(`Unable to update the product discount: ${error.message}`);
}

export async function reorderProductVariants(
  product: ManagedProduct,
  orderedVariantIds: string[],
): Promise<ManagedProduct> {
  if (orderedVariantIds.length !== product.variants.length) {
    throw new Error('Unable to reorder variants: the variant list changed. Refresh and try again.');
  }

  const knownVariantIds = new Set(product.variants.map((variant) => variant.id));
  if (orderedVariantIds.some((id) => !knownVariantIds.has(id))) {
    throw new Error('Unable to reorder variants: one variant no longer exists.');
  }

  const { client } = await getCurrentUser();
  for (const [sortOrder, variantId] of orderedVariantIds.entries()) {
    const { data, error } = await client
      .from('product_variants')
      .update({ sort_order: sortOrder, updated_at: new Date().toISOString() })
      .eq('id', variantId)
      .select('id');
    if (error) throw new Error(`Unable to reorder variants: ${error.message}`);
    if (Array.isArray(data) && data.length === 0) {
      throw new Error('Unable to reorder variants: no matching variant row was updated.');
    }
  }

  await syncProductSummary(product.id);
  return fetchProductById(product.id);
}

export async function reorderVariantGalleryImages(
  product: ManagedProduct,
  variant: ProductVariant,
  orderedImageIds: string[],
): Promise<ManagedProduct> {
  if (orderedImageIds.length !== variant.gallery.length) {
    throw new Error('Unable to reorder angle photos: the image list changed. Refresh and try again.');
  }

  const knownImageIds = new Set(variant.gallery.map((image) => image.id));
  if (orderedImageIds.some((id) => !knownImageIds.has(id))) {
    throw new Error('Unable to reorder angle photos: one photo no longer exists.');
  }

  const { client } = await getCurrentUser();
  for (const [sortOrder, imageId] of orderedImageIds.entries()) {
    const { data, error } = await client
      .from('product_variant_images')
      .update({ sort_order: sortOrder })
      .eq('id', imageId)
      .select('id');
    if (error) throw new Error(`Unable to reorder angle photos: ${error.message}`);
    if (Array.isArray(data) && data.length === 0) {
      throw new Error('Unable to reorder angle photos: no matching photo row was updated.');
    }
  }

  return fetchProductById(product.id);
}

export async function deleteProductVariant(
  product: ManagedProduct,
  variant: ProductVariant,
): Promise<ManagedProduct> {
  if (product.variants.length <= 1) throw new Error('Every product must keep at least one variant.');
  const { client } = await getCurrentUser();
  const { error } = await client.from('product_variants').delete().eq('id', variant.id);
  if (error) throw new Error(`Unable to delete the variant: ${error.message}`);
  await removeManagedImage(variant.imagePath);
  for (const image of variant.gallery) {
    await removeManagedImage(image.imagePath);
  }
  await syncProductSummary(product.id);
  return fetchProductById(product.id);
}

export async function deleteProduct(product: ManagedProduct): Promise<void> {
  const { client } = await getCurrentUser();
  const { error } = await client.from('products').delete().eq('id', product.id);
  if (error) throw new Error(`Unable to delete ${product.name}: ${error.message}`);
  for (const variant of product.variants) {
    await removeManagedImage(variant.imagePath);
    for (const image of variant.gallery) {
      await removeManagedImage(image.imagePath);
    }
  }
}
