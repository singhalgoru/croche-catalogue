import { loadSupabase } from '../lib/supabaseConfig';
import { convertImageForUpload } from '../utils/imageUploadConversion';
import { archiveImageOriginal } from './imageOriginals';
import { uploadImageToR2 } from './r2ImageStorage';
import { LEGACY_ASSET_FOLDER } from './assetFolders';

export { LEGACY_ASSET_FOLDER } from './assetFolders';

export interface AdminImageAsset {
  id: string;
  folder: string;
  filename: string;
  image_path: string;
  image_url: string;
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

export async function listAdminImageAssets(): Promise<AdminImageAsset[]> {
  const client = await loadSupabase();
  if (!client) throw new Error('Supabase is not configured.');
  const assets: AdminImageAsset[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await client.from('admin_image_assets')
      .select('id,folder,filename,image_path,image_url')
      .order('created_at', { ascending: false }).order('id')
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error(`Unable to load the image library: ${error.message}`);
    const page = data as AdminImageAsset[];
    assets.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  const seen = new Set(assets.map(asset => asset.image_path));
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
