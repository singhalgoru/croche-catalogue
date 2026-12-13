import { useEffect, useState } from 'react';
import AdminDialog from './AdminDialog';
import { listAdminImageAssets, type AdminImageAsset } from '../../services/adminImageAssets';
import { assetFolderLabel, childAssetFolders } from '../../services/assetFolders';
import { getProductCardSrcSet, getProductImageUrl } from '../../utils/productImageUrl';

export default function ImageAssetPicker({ maxSelection, onSelect, onClose }: {
  maxSelection: number;
  onSelect: (assets: AdminImageAsset[]) => void;
  onClose: () => void;
}) {
  const [assets, setAssets] = useState<AdminImageAsset[]>([]);
  const [folder, setFolder] = useState('');
  const [selected, setSelected] = useState<AdminImageAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void listAdminImageAssets().then(
      data => { if (active) { setAssets(data); setLoading(false); } },
      reason => { if (active) { setError(reason instanceof Error ? reason.message : 'Unable to load images.'); setLoading(false); } },
    );
    return () => { active = false; };
  }, []);
  const selectableAssets = assets.filter(asset => !asset.id.startsWith('existing:') && asset.status !== 'deleting');
  const folders = childAssetFolders(selectableAssets, folder);
  const toggle = (asset: AdminImageAsset) => {
    setSelected(current => {
      if (current.some(item => item.image_path === asset.image_path)) {
        return current.filter(item => item.image_path !== asset.image_path);
      }
      if (maxSelection === 1) return [asset];
      return current.length < maxSelection ? [...current, asset] : current;
    });
  };
  return <AdminDialog title="Select library images" onClose={onClose}>
    <div className="space-y-4 p-4">
      {loading && <p role="status">Loading images…</p>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {assets.some(asset => asset.id.startsWith('existing:')) && <p className="text-sm text-cocoa/75">
        Existing product images are not available for reuse yet.
      </p>}
      {folder && <button type="button" onClick={() => setFolder('')}
        className="min-h-11 text-sm font-semibold underline">All folders</button>}
      {folder.includes('/') && <button type="button" onClick={() => setFolder(folder.slice(0, folder.lastIndexOf('/')))}
        className="ml-3 min-h-11 text-sm font-semibold underline">Parent folder</button>}
      {folder && <p className="break-all text-sm">{folder === '__existing_product_images__' ? assetFolderLabel(folder) : folder}</p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {folders.map(name => <button type="button" key={name} onClick={() => setFolder(name)}
          className="min-h-16 rounded-lg border border-cocoa/30 bg-white px-3 py-2 text-left font-semibold">
          {assetFolderLabel(name)}
        </button>)}
      </div>
      {folder && <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {selectableAssets.filter(asset => asset.folder === folder).map(asset => {
          const checked = selected.some(item => item.image_path === asset.image_path);
          return <button type="button" key={asset.id} aria-pressed={checked}
            aria-label={`Select ${asset.filename}`}
            onClick={() => toggle(asset)}
            onDoubleClick={() => onSelect(maxSelection === 1 ? [asset]
              : selected.some(item => item.image_path === asset.image_path) ? selected : [...selected, asset])}
            disabled={!checked && maxSelection > 1 && selected.length >= maxSelection}
            className={`min-w-0 rounded-lg border-2 p-1 text-left disabled:opacity-50 ${checked ? 'border-cocoa' : 'border-transparent'}`}>
            <img src={getProductImageUrl(asset.image_url, 480)} srcSet={getProductCardSrcSet(asset.image_url)}
              sizes="(min-width: 640px) 25vw, 50vw" alt="" className="aspect-square w-full rounded-lg object-cover" />
            <span className="block break-all text-xs">{asset.filename}</span>
          </button>;
        })}
      </div>}
      {!loading && !error && !selectableAssets.length && <p>No reusable images are available in the library.</p>}
      <p className="text-sm">{selected.length} of {maxSelection} selected. Double-click an image to use it immediately.</p>
      <button type="button" disabled={!selected.length} onClick={() => onSelect(selected)}
        className="min-h-11 rounded-full bg-cocoa px-4 py-2 text-sm font-semibold text-cream disabled:opacity-50">
        Use selected images
      </button>
    </div>
  </AdminDialog>;
}
