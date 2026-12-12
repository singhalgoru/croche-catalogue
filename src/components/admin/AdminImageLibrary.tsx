import { useEffect, useState, type FormEvent } from 'react';
import AdminDialog from './AdminDialog';
import { getAdminImageSizes, getAdminImageUsage, listAdminImageAssets, organizeAdminImageAssets, uploadAdminImageAsset, type AdminImageAsset, type AdminImageSize } from '../../services/adminImageAssets';
import { assetFolderLabel, childAssetFolders, folderImageStorage, formatImageStorage, LEGACY_ASSET_FOLDER } from '../../services/assetFolders';
import { getProductCardSrcSet, getProductImageUrl, normalizeProductImageUrl } from '../../utils/productImageUrl';
import { MAX_PRODUCT_IMAGE_SOURCE_SIZE } from '../../utils/imageUploadLimits';

export default function AdminImageLibrary() {
  const [assets, setAssets] = useState<AdminImageAsset[]>([]);
  const [folder, setFolder] = useState('');
  const [selectedFolder, setSelectedFolder] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [loading, setLoading] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [inputKey, setInputKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [usage, setUsage] = useState<{
    asset: AdminImageAsset;
    locations: Array<{ kind: string; location: string }> | null;
    error: string;
  } | null>(null);
  const [checkingUsage, setCheckingUsage] = useState(false);
  const [preview, setPreview] = useState<AdminImageAsset | null>(null);
  const [previewError, setPreviewError] = useState(false);
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [destination, setDestination] = useState('');
  const [organizing, setOrganizing] = useState(false);
  const [sizes, setSizes] = useState<Map<string, AdminImageSize> | null>(null);
  const [sizeError, setSizeError] = useState('');
  const openPreview = (asset: AdminImageAsset) => {
    setPreviewError(false);
    setPreview(asset);
  };
  const navigateFolder = (nextFolder: string) => {
    setSelectedFolder(nextFolder);
    setUsage(null);
    setFolder(nextFolder === LEGACY_ASSET_FOLDER ? '' : nextFolder);
  };
  const refresh = async () => setAssets(await listAdminImageAssets());
  const chooseFiles = (selected: File[]) => {
    if (selected.some(file => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
      || !file.size || file.size > MAX_PRODUCT_IMAGE_SOURCE_SIZE)) {
      setFiles([]);
      setInputKey(value => value + 1);
      setError('Choose non-empty JPG, PNG or WebP images no larger than 20 MB each.');
      return;
    }
    setError('');
    setFiles(selected);
  };

  useEffect(() => {
    let active = true;
    void listAdminImageAssets().then(
      data => { if (active) { setAssets(data); setLoading(false); } },
      reason => { if (active) { setError(reason instanceof Error ? reason.message : 'Unable to load the library.'); setLoading(false); } },
    );
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setSizes(null);
    setSizeError('');
    if (assets.length) {
      void getAdminImageSizes(assets.map(asset => asset.image_path)).then(
        result => { if (active) setSizes(new Map(result.map(size => [size.path, size]))); },
        reason => { if (active) setSizeError(reason instanceof Error ? reason.message : 'Unable to calculate image storage.'); },
      );
    }
    return () => { active = false; };
  }, [assets]);

  const upload = async (event: FormEvent) => {
    event.preventDefault();
    if (!files.length) { setError('Choose at least one image.'); return; }
    setBusy(true);
    setError('');
    setMessage('');
    let completed = 0;
    try {
      for (const file of files) {
        await uploadAdminImageAsset(folder, file);
        completed += 1;
      }
      setFiles([]);
      setInputKey(value => value + 1);
      setSelectedFolder(folder);
      setMessage(`${completed} image${completed === 1 ? '' : 's'} uploaded.`);
    } catch (reason) {
      setFiles([]);
      setInputKey(value => value + 1);
      setError(`${completed} image${completed === 1 ? '' : 's'} uploaded before the error. ${reason instanceof Error ? reason.message : 'Upload failed.'} Review the library before retrying.`);
    } finally {
      try { await refresh(); }
      catch (reason) { setError(current => `${current} ${reason instanceof Error ? reason.message : 'Unable to refresh the library.'}`.trim()); }
      setBusy(false);
    }
  };
  const folders = childAssetFolders(assets, selectedFolder);
  const checkUsage = async (asset: AdminImageAsset) => {
    setCheckingUsage(true);
    setError('');
    setUsage({ asset, locations: null, error: '' });
    try {
      const locations = await getAdminImageUsage(asset);
      setUsage(current => current?.asset.image_path === asset.image_path ? { ...current, locations } : current);
    } catch (reason) {
      setUsage(current => current?.asset.image_path === asset.image_path
        ? { ...current, error: reason instanceof Error ? reason.message : 'Unable to check image usage.' } : current);
    }
    finally { setCheckingUsage(false); }
  };
  const organize = async (event: FormEvent) => {
    event.preventDefault();
    setOrganizing(true);
    setError('');
    setMessage('');
    try {
      await organizeAdminImageAssets(selectedPaths, destination);
      setSelectedPaths([]);
      setSelectedFolder(destination);
      setFolder(destination);
      setMessage(`${selectedPaths.length} image${selectedPaths.length === 1 ? '' : 's'} organized in ${destination}. Image URLs have not changed.`);
      try {
        await refresh();
      } catch (reason) {
        setError(`Images were organized, but the library could not refresh: ${reason instanceof Error ? reason.message : 'Unknown error'}`);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to organize images.');
    } finally {
      setOrganizing(false);
    }
  };
  return <section aria-label="Asset library" className="space-y-4 rounded-2xl bg-white p-4 shadow-sm">
    <h2 className="font-heading text-xl font-bold text-cocoa">Asset library</h2>
    {loading && <p role="status">Loading folders…</p>}
    {!loading && <div>
      {selectedFolder && <div>
        <button type="button" disabled={busy || organizing} onClick={() => navigateFolder('')}
          className="min-h-11 text-sm font-semibold text-cocoa underline">All folders</button>
        {selectedFolder.includes('/') && <button type="button" disabled={busy || organizing}
          onClick={() => navigateFolder(selectedFolder.slice(0, selectedFolder.lastIndexOf('/')))}
          className="ml-3 min-h-11 text-sm font-semibold text-cocoa underline">Parent folder</button>}
        <span className="ml-2 break-all text-sm text-cocoa/70">/ {selectedFolder === LEGACY_ASSET_FOLDER ? assetFolderLabel(selectedFolder) : selectedFolder}</span>
      </div>}
      <h3 className="mb-2 font-semibold text-cocoa">Folders</h3>
      {folders.length ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {folders.map(name => {
          const storage = sizes && folderImageStorage(assets, sizes, name);
          return <button key={name} type="button" disabled={busy || organizing}
          onClick={() => navigateFolder(name)} aria-label={`Open folder ${assetFolderLabel(name)}`}
          aria-describedby={`folder-storage-${name}`}
          className="min-w-0 rounded-xl border border-cocoa/20 bg-cream/50 p-4 text-left hover:border-cocoa">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className="mb-3 h-10 w-10 text-mustard">
            <path d="M3 5a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V5Z" />
          </svg>
          <span className="block break-words font-semibold text-cocoa">{assetFolderLabel(name)}</span>
          <span className="text-xs text-cocoa/70">{assets.filter(asset => asset.folder === name || asset.folder.startsWith(`${name}/`)).length} images</span>
          <span id={`folder-storage-${name}`} className="mt-1 block text-xs text-cocoa/70">
            {sizeError ? 'Storage unavailable' : !storage ? 'Calculating storage…'
              : storage.bytes === null ? 'Storage unavailable'
                : `${formatImageStorage(storage.bytes)}${storage.incomplete ? ` + unknown (${storage.incomplete})` : ''} of image storage`}
          </span>
        </button>; })}
      </div> : !selectedFolder && !error && <p className="text-sm text-cocoa/70">No folders yet. Upload images to create one.</p>}
      {sizeError && <p role="alert" className="mt-2 text-sm text-red-700">{sizeError}</p>}
      {!!folders.length && <p className="mt-2 text-xs text-cocoa/70">Folder storage is a snapshot of listed images and their stored copies, including nested folders and private originals. Unknown sizes and unlisted objects are not included.</p>}
    </div>}
    {!loading && selectedFolder && <div className="space-y-3">
      <h3 className="font-semibold text-cocoa">Images</h3>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {assets.filter(asset => asset.folder === selectedFolder).map(asset =>
          <figure key={asset.id} className="min-w-0">
            <img src={getProductImageUrl(asset.image_url, 480)} srcSet={getProductCardSrcSet(asset.image_url)}
              sizes="(min-width: 640px) 25vw, 50vw" alt={asset.filename}
              onDoubleClick={() => openPreview(asset)} className="aspect-square w-full rounded-lg object-cover" />
            <figcaption className="break-all text-xs"><span>{asset.filename}</span></figcaption>
            <label className="flex min-h-11 items-center gap-2 text-xs">
              <input type="checkbox" aria-label={`Select ${asset.filename} for organization`}
                checked={selectedPaths.includes(asset.image_path)}
                disabled={busy || organizing || (!selectedPaths.includes(asset.image_path) && selectedPaths.length >= 100)}
                onChange={event => setSelectedPaths(current => event.target.checked
                  ? [...current, asset.image_path] : current.filter(path => path !== asset.image_path))} />
              Select
            </label>
            <button type="button" onClick={() => openPreview(asset)} aria-label={`Preview ${asset.filename}`}
              className="mr-3 min-h-11 text-xs font-semibold text-cocoa underline">Preview</button>
            <button type="button" disabled={checkingUsage} onClick={() => void checkUsage(asset)}
              aria-label={`Check usage of ${asset.filename}`}
              className="min-h-11 text-xs font-semibold text-cocoa underline disabled:opacity-50">Check usage</button>
          </figure>)}
      </div>
    </div>}
    {selectedPaths.length > 0 && <form onSubmit={event => void organize(event)} className="space-y-2 rounded-xl border border-cocoa/20 p-3">
      <p className="text-sm font-semibold">{selectedPaths.length} selected (maximum 100).</p>
      <label className="block text-sm font-semibold">Organize into folder
        <input required value={destination} onChange={event => setDestination(event.target.value)}
          list="asset-folder-options" maxLength={240} disabled={busy || organizing}
          pattern="[a-z0-9][a-z0-9_\-]{0,59}(/[a-z0-9][a-z0-9_\-]{0,59})*"
          className="mt-1 block w-full rounded-lg border border-cocoa/30 px-3 py-2" />
      </label>
      <datalist id="asset-folder-options">
        {[...new Set(assets.map(asset => asset.folder).filter(name => name !== LEGACY_ASSET_FOLDER))]
          .sort().map(name => <option key={name} value={name} />)}
      </datalist>
      <p className="text-xs text-cocoa/75">Folders are organizational only; image URLs do not change. Existing product images remain tied to their products and may disappear if removed from the catalogue.</p>
      <button disabled={busy || organizing} className="min-h-11 rounded-full bg-cocoa px-4 py-2 text-sm font-semibold text-cream disabled:opacity-50">
        {organizing ? 'Organizing…' : 'Organize selected images'}
      </button>
      <button type="button" disabled={organizing} onClick={() => setSelectedPaths([])}
        className="ml-3 min-h-11 text-sm font-semibold text-cocoa underline disabled:opacity-50">Clear selection</button>
    </form>}
    <p className="text-sm text-cocoa/75">Upload JPG, PNG or WebP images up to 20 MB each. Use lowercase letters, numbers, hyphens and underscores in folder names; separate nested folders with slashes. Processed images are publicly accessible.</p>
    <form onSubmit={event => void upload(event)} className="space-y-3">
      <label className="block text-sm font-semibold">R2 folder
        <input required value={folder} onChange={event => setFolder(event.target.value)} maxLength={240}
          pattern="[a-z0-9][a-z0-9_\-]{0,59}(/[a-z0-9][a-z0-9_\-]{0,59})*" disabled={busy || organizing}
          className="mt-1 block w-full rounded-lg border border-cocoa/30 px-3 py-2" />
      </label>
      {selectedFolder === LEGACY_ASSET_FOLDER && <p className="text-xs text-cocoa/75">
        Existing product images is a virtual folder. Enter an upload folder above.
      </p>}
      <div aria-label="Drop images to upload" onDragOver={event => { event.preventDefault(); if (!busy && !organizing) setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={event => {
          event.preventDefault();
          setDragging(false);
          if (!busy && !organizing) {
            setInputKey(value => value + 1);
            const dropped = Array.from(event.dataTransfer.files);
            if (!dropped.length) {
              setFiles([]);
              setError('Drop image files rather than folders.');
            } else chooseFiles(dropped);
          }
        }}
        className={`rounded-xl border-2 border-dashed p-4 ${dragging ? 'border-cocoa bg-mustard/20' : 'border-cocoa/30'}`}>
        <p className="mb-2 text-sm text-cocoa/75">Drag and drop images here, or choose files.</p>
        <label className="block text-sm font-semibold">Images
          <input key={inputKey} type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy || organizing}
            onChange={event => chooseFiles(Array.from(event.target.files ?? []))} className="mt-1 block w-full" />
        </label>
        {files.length > 0 && <p className="mt-2 break-words text-xs text-cocoa/75">
          Selected: {files.map(file => file.name).join(', ')}
        </p>}
      </div>
      <button disabled={busy || organizing || !files.length} className="min-h-11 rounded-full bg-cocoa px-4 py-2 text-sm font-semibold text-cream disabled:opacity-50">
        {busy ? 'Uploading…' : `Upload ${files.length || ''} images`}
      </button>
    </form>
    {message && <p role="status">{message}</p>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {usage && <AdminDialog title={`Recorded usage: ${usage.asset.filename}`} onClose={() => setUsage(null)}>
      <div className="space-y-2 p-4 text-sm">
      {usage.error ? <p role="alert" className="text-red-700">{usage.error}</p>
        : !usage.locations ? <p role="status">Checking usage…</p>
          : usage.locations.length ? <ul className="list-inside list-disc">
        {usage.locations.map((item, index) => <li key={`${item.kind}-${item.location}-${index}`}>{item.kind}: {item.location}</li>)}
      </ul> : <p>No matching usage found in the checked sources.</p>}
      <p className="mt-1 text-cocoa/70">External sites and messages cannot be checked. Usage may change after this check.</p>
      </div>
    </AdminDialog>}
    {preview && <AdminDialog title={`Image preview: ${preview.filename}`} onClose={() => setPreview(null)}>
      <div className="flex items-center justify-center p-4">
        {previewError ? <p role="alert">Unable to load the full-size image.</p>
          : <img src={normalizeProductImageUrl(preview.image_url)} alt={`Preview of ${preview.filename}`}
            onError={() => setPreviewError(true)} className="max-h-[75dvh] max-w-full object-contain" />}
      </div>
    </AdminDialog>}
  </section>;
}
