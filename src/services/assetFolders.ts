import type { AdminImageAsset } from './adminImageAssets';

export const LEGACY_ASSET_FOLDER = '__existing_product_images__';

export const assetFolderLabel = (folder: string) =>
  folder === LEGACY_ASSET_FOLDER ? 'Existing product images' : folder.split('/').at(-1) ?? folder;

export const childAssetFolders = (assets: AdminImageAsset[], parent: string) => {
  const prefix = parent ? `${parent}/` : '';
  return [...new Set(assets.flatMap(asset => {
    if (!asset.folder.startsWith(prefix) || asset.folder === parent) return [];
    return [`${prefix}${asset.folder.slice(prefix.length).split('/')[0]}`];
  }))].sort();
};
