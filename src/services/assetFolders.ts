import type { AdminImageAsset, AdminImageSize } from './adminImageAssets';

export const LEGACY_ASSET_FOLDER = '__existing_product_images__';

export const assetFolderLabel = (folder: string) =>
  folder === LEGACY_ASSET_FOLDER ? 'Existing product images' : folder.split('/').at(-1) ?? folder;

export const childAssetFolders = (assets: Array<Pick<AdminImageAsset, 'folder'>>, parent: string) => {
  const prefix = parent ? `${parent}/` : '';
  return [...new Set(assets.flatMap(asset => {
    if (!asset.folder.startsWith(prefix) || asset.folder === parent) return [];
    return [`${prefix}${asset.folder.slice(prefix.length).split('/')[0]}`];
  }))].sort();
};

export const folderImageStorage = (assets: AdminImageAsset[], sizes: Map<string, AdminImageSize>, folder: string) => {
  let bytes = 0;
  let incomplete = 0;
  const originals = new Map<string, number>();
  for (const asset of assets) {
    if (asset.folder !== folder && !asset.folder.startsWith(`${folder}/`)) continue;
    const size = sizes.get(asset.image_path);
    if (!size) { incomplete += 1; continue; }
    bytes += size.publicBytes;
    if (size.originalKey) {
      if (originals.has(size.originalKey) && originals.get(size.originalKey) !== size.originalBytes) {
        return { bytes: null, incomplete };
      }
      if (!originals.has(size.originalKey)) {
        originals.set(size.originalKey, size.originalBytes);
        bytes += size.originalBytes;
      }
    }
    if (!size.complete) incomplete += 1;
  }
  if (!Number.isSafeInteger(bytes)) return { bytes: null, incomplete };
  return { bytes, incomplete };
};

export const formatImageStorage = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KiB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
};
