import { loadSupabase } from '../lib/supabaseConfig';
import { convertImageForUpload } from '../utils/imageUploadConversion';
import { archiveImageOriginal } from './imageOriginals';
import { getImageStorageErrorMessage, uploadImageToR2 } from './r2ImageStorage';
import { LEGACY_ASSET_FOLDER } from './assetFolders';

export { LEGACY_ASSET_FOLDER } from './assetFolders';

export interface AdminImageAsset {
  id: string;
  folder: string;
  filename: string;
  image_path: string;
  image_url: string;
  status?: 'available' | 'deleting';
}

export interface AdminImageSize {
  path: string;
  fullBytes?: number | null;
  publicBytes: number;
  originalBytes: number;
  originalKey: string | null;
  complete: boolean;
}

export async function getAdminImageSizes(paths: string[]): Promise<AdminImageSize[]> {
  if (!paths.length) return [];
  if (paths.length > 10000 || new Set(paths).size !== paths.length) {
    throw new Error('Unable to calculate storage for more than 10,000 distinct images.');
  }
  const client = await loadSupabase();
  if (!client) throw new Error('Supabase is not configured.');
  const { data, error } = await client.functions.invoke('r2-images', { body: { action: 'asset-sizes', paths } });
  if (error) throw new Error(`Unable to calculate image storage: ${await getImageStorageErrorMessage(error)}`);
  const sizes: unknown = data?.sizes;
  const requested = new Set(paths);
  if (!Array.isArray(sizes) || sizes.length !== paths.length
    || sizes.some(item => !item || typeof item.path !== 'string'
      || (item.fullBytes !== undefined && item.fullBytes !== null
        && (!Number.isSafeInteger(item.fullBytes) || item.fullBytes < 0))
      || !Number.isSafeInteger(item.publicBytes) || item.publicBytes < 0
      || !Number.isSafeInteger(item.originalBytes) || item.originalBytes < 0
      || (item.originalKey !== null && typeof item.originalKey !== 'string')
      || (item.originalKey === null && item.originalBytes !== 0)
      || typeof item.complete !== 'boolean')
    || new Set(sizes.map(item => item.path)).size !== paths.length
    || sizes.some(item => !requested.has(item.path))) {
    throw new Error('Image storage returned an invalid size response.');
  }
  return sizes;
}

interface LegacyImage {
  image_path: string;
  image_url: string;
  sort_order: number;
}

interface LegacyProduct {
  name: string;
  image_path: string;
  image_url: string;
  product_variants: Array<LegacyImage & { name: string; product_variant_images: LegacyImage[] }> | null;
}

const PAGE_SIZE = 500;
const FOLDER_PATH = /^[a-z0-9][a-z0-9_-]{0,59}(\/[a-z0-9][a-z0-9_-]{0,59})*$/;
export const isValidAssetFolder = (folder: string) => folder.length <= 240 && FOLDER_PATH.test(folder);

export async function organizeAdminImageAssets(imagePaths: string[], folder: string): Promise<void> {
  if (!isValidAssetFolder(folder)) {
    throw new Error('Use lowercase letters, numbers, hyphens or underscores in each folder name, separated by slashes.');
  }
  if (!imagePaths.length || imagePaths.length > 100 || new Set(imagePaths).size !== imagePaths.length
    || imagePaths.some(path => !path)) {
    throw new Error('Select between 1 and 100 distinct images.');
  }
  const client = await loadSupabase();
  if (!client) throw new Error('Supabase is not configured.');
  const { data, error } = await client.rpc('organize_admin_image_assets', {
    p_image_paths: imagePaths, p_folder: folder,
  });
  if (error) throw new Error(`Unable to organize images: ${error.message}`);
  if (data !== imagePaths.length) throw new Error('Image storage did not confirm every folder change.');
}

export async function getAdminImageUsage(asset: AdminImageAsset): Promise<Array<{ kind: string; location: string }>> {
  const client = await loadSupabase();
  if (!client) throw new Error('Supabase is not configured.');
  const { data, error } = await client.rpc('admin_image_usage', {
    p_image_path: asset.image_path, p_image_url: asset.image_url,
  });
  if (error) throw new Error(`Unable to check image usage: ${error.message}`);
  if (!Array.isArray(data) || data.some(item => !item || typeof item.kind !== 'string' || typeof item.location !== 'string')) {
    throw new Error('Image usage returned an invalid response.');
  }
  return data;
}

export async function deleteAdminImageAsset(id: string): Promise<void> {
  const client = await loadSupabase();
  if (!client) throw new Error('Supabase is not configured.');
  const { data, error } = await client.functions.invoke('r2-images', { body: { action: 'delete-library', id } });
  if (error) throw new Error(await getImageStorageErrorMessage(error));
  if (data?.deleted !== true) throw new Error(data?.error || 'Image deletion was not confirmed. Refresh and retry.');
}

export async function listAdminImageAssets(): Promise<AdminImageAsset[]> {
  const client = await loadSupabase();
  if (!client) throw new Error('Supabase is not configured.');
  const assets: AdminImageAsset[] = [];
  const seen = new Set<string>();
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await client.from('admin_image_assets')
      .select('id,folder,filename,image_path,image_url,status')
      .order('created_at', { ascending: false }).order('id')
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error(`Unable to load the image library: ${error.message}`);
    const page = data as Array<Omit<AdminImageAsset, 'status'> & { status: 'available' | 'deleting' | 'deleted' }>;
    for (const asset of page) {
      seen.add(asset.image_path);
      if (asset.status !== 'deleted') assets.push({ ...asset, status: asset.status });
    }
    if (page.length < PAGE_SIZE) break;
  }
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await client.from('products')
      .select('name,image_path,image_url,product_variants(name,image_path,image_url,sort_order,product_variant_images(image_path,image_url,sort_order))')
      .order('id').range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error(`Unable to load existing product images: ${error.message}`);
    const page = data as LegacyProduct[];
    for (const product of page) {
      const variants = product.product_variants?.length ? product.product_variants
        : [{ name: 'Standard', image_path: product.image_path, image_url: product.image_url,
          sort_order: 0, product_variant_images: [] }];
      for (const variant of [...variants].sort((a, b) => a.sort_order - b.sort_order)) {
        const images = [variant, ...[...variant.product_variant_images].sort((a, b) => a.sort_order - b.sort_order)];
        for (const [index, image] of images.entries()) {
          if (!image.image_path || !image.image_url || seen.has(image.image_path)) continue;
          seen.add(image.image_path);
          assets.push({
            id: `existing:${image.image_path}`, folder: LEGACY_ASSET_FOLDER, image_path: image.image_path,
            filename: `${product.name} - ${variant.name}${index ? ` - photo ${index + 1}` : ''}`,
            image_url: image.image_url,
          });
        }
      }
      if (product.image_path && product.image_url && !seen.has(product.image_path)) {
        seen.add(product.image_path);
        assets.push({
          id: `existing:${product.image_path}`, folder: LEGACY_ASSET_FOLDER,
          image_path: product.image_path, filename: `${product.name} - Product image`, image_url: product.image_url,
        });
      }
    }
    if (page.length < PAGE_SIZE) break;
  }
  const folders = new Map<string, string>();
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await client.from('admin_image_folders').select('image_path,folder')
      .order('image_path').range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error(`Unable to load image folders: ${error.message}`);
    if (!Array.isArray(data) || data.some(row => !row || typeof row.image_path !== 'string'
      || typeof row.folder !== 'string' || !isValidAssetFolder(row.folder))) {
      throw new Error('Image folders returned an invalid response.');
    }
    for (const row of data) folders.set(row.image_path, row.folder);
    if (data.length < PAGE_SIZE) break;
  }
  for (const asset of assets) {
    const folder = folders.get(asset.image_path);
    if (folder) asset.folder = folder;
  }
  return assets;
}

export async function uploadAdminImageAsset(folder: string, file: File): Promise<void> {
  if (!isValidAssetFolder(folder)) {
    throw new Error('Use lowercase letters, numbers, hyphens or underscores in each folder name, separated by slashes.');
  }
  const filename = file.name.trim();
  if (!filename || filename.length > 255) throw new Error('Choose a file with a name of at most 255 characters.');
  const prepared = await convertImageForUpload(file);
  const imageId = await archiveImageOriginal(file);
  await uploadImageToR2(prepared, imageId, { folder, filename });
}
