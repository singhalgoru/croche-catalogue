import { useEffect, useRef, useState, type FormEvent } from 'react';
import AdminDialog from './AdminDialog';
import ProductPatternLibrary from './ProductPatternLibrary';
import { deleteAdminImageAsset, getAdminImageSizes, getAdminImageUsage, listAdminImageAssets, organizeAdminImageAssets, uploadAdminImageAsset, type AdminImageAsset, type AdminImageSize } from '../../services/adminImageAssets';
import { assetFolderLabel, childAssetFolders, folderImageStorage, formatImageStorage, LEGACY_ASSET_FOLDER } from '../../services/assetFolders';
import { getProductCardSrcSet, getProductImageUrl, normalizeProductImageUrl } from '../../utils/productImageUrl';
import { MAX_PRODUCT_IMAGE_SOURCE_SIZE } from '../../utils/imageUploadLimits';
import { DOCX_TYPE, PDF_TYPE, deleteAdminDocument, downloadAdminDocument, listAdminDocuments, uploadAdminDocument, validateDocument, type AdminDocumentAsset } from '../../services/adminDocuments';
import { discardLibraryVideoDraft, listLibraryVideos, previewProductVideo, uploadLibraryVideo, validateMusicFile, validateVideoFile,
  type LibraryVideo, type VideoPreview, type VideoUploadProgress } from '../../services/productVideos';

function VideoThumbnail({ video, active }: { video: LibraryVideo; active: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === 'undefined');
  const [poster, setPoster] = useState('');
  const [failed, setFailed] = useState(false);
  const ready = video.product_video_jobs.status === 'review';
  const processing = ['uploading', 'receiving', 'queued', 'processing'].includes(video.product_video_jobs.status);

  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: '200px' });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!active || !visible || !ready) return;
    let current = true;
    let timer: number | undefined;
    const load = async () => {
      try {
        const preview = await previewProductVideo(video.job_id);
        if (!current) return;
        setPoster(preview.posterUrl);
        setFailed(false);
        timer = window.setTimeout(() => void load(), 240_000);
      } catch {
        if (current) setFailed(true);
      }
    };
    void load();
    return () => { current = false; window.clearTimeout(timer); };
  }, [active, ready, video.job_id, visible]);

  return <div ref={ref} className="relative flex aspect-square items-center justify-center overflow-hidden rounded-lg bg-cocoa/10">
    {active && ready && visible && poster && !failed
      ? <img src={poster} alt={`Video thumbnail: ${video.filename}`} loading="lazy"
        referrerPolicy="no-referrer" className="h-full w-full object-cover" onError={() => setFailed(true)} />
      : <span className="px-2 text-center text-xs text-cocoa/75">
        {ready ? failed ? 'Thumbnail unavailable. Use Preview to retry.' : 'Loading thumbnail…'
          : processing ? 'Video processing' : 'Thumbnail unavailable'}
      </span>}
    {active && ready && !failed && poster && visible && <span aria-hidden="true"
      className="pointer-events-none absolute rounded-full bg-cocoa/75 px-3 py-2 text-white">▶</span>}
  </div>;
}

function DocumentThumbnail({ type }: { type: string }) {
  const isPdf = type === PDF_TYPE;
  const label = isPdf ? 'PDF' : 'DOCX';
  return <div role="img" aria-label={`${label} document`}
    className={`flex aspect-square flex-col items-center justify-center rounded-lg ${isPdf ? 'bg-red-50 text-red-800' : 'bg-blue-50 text-blue-800'}`}>
    <svg aria-hidden="true" viewBox="0 0 48 56" className="h-16 w-14" fill="none">
      <path d="M8 3h22l10 10v40H8z" fill="white" stroke="currentColor" strokeWidth="2" />
      <path d="M30 3v10h10M14 25h20M14 32h20M14 39h14" stroke="currentColor" strokeWidth="2" />
    </svg>
    <span aria-hidden="true" className={`mt-2 rounded px-2 py-1 text-sm font-bold text-white ${isPdf ? 'bg-red-700' : 'bg-blue-700'}`}>{label}</span>
  </div>;
}

function AssetDropZone({ label, kind, accept, hint, multiple, disabled, inputKey, files, onFiles, onEmptyDrop }: {
  label: string;
  kind: string;
  accept: string;
  hint: string;
  multiple?: boolean;
  disabled: boolean;
  inputKey: number;
  files: File[];
  onFiles: (files: File[]) => void;
  onEmptyDrop: () => void;
}) {
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  return <div aria-label={`Drop ${kind} to upload`}
    onDragOver={event => { event.preventDefault(); if (!disabled) setDragging(true); }}
    onDragLeave={() => setDragging(false)}
    onDrop={event => {
      event.preventDefault();
      setDragging(false);
      if (disabled) return;
      if (inputRef.current) inputRef.current.value = '';
      const dropped = Array.from(event.dataTransfer.files);
      if (dropped.length) onFiles(dropped);
      else onEmptyDrop();
    }}
    className={`rounded-xl border-2 border-dashed transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-cocoa ${dragging ? 'border-cocoa bg-mustard/20' : 'border-cocoa/30 bg-cream/40 hover:border-cocoa/60'}`}>
    <label className={`flex min-h-40 flex-col items-center justify-center gap-2 p-5 text-center ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}>
      <input ref={inputRef} key={inputKey} type="file" aria-label={label} accept={accept} multiple={multiple} disabled={disabled}
        onChange={event => onFiles(Array.from(event.target.files ?? []))} className="sr-only" />
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="h-9 w-9 text-cocoa">
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 16V4m-4 4 4-4 4 4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
      </svg>
      <span className="text-sm font-semibold text-cocoa">Drag and drop {kind} here</span>
      <span className="text-xs text-cocoa/70">{hint}</span>
      <span className="rounded-full bg-cocoa px-4 py-2 text-sm font-semibold text-cream">Browse {kind}</span>
    </label>
    {files.length > 0 && <p className="break-words px-5 pb-4 text-center text-xs text-cocoa/75" role="status">
      Selected: {files.map(file => file.name).join(', ')}
    </p>}
  </div>;
}

export default function AdminImageLibrary({ active = true }: { active?: boolean }) {
  const [assets, setAssets] = useState<AdminImageAsset[]>([]);
  const [documents, setDocuments] = useState<AdminDocumentAsset[]>([]);
  const [documentsLoading, setDocumentsLoading] = useState(true);
  const [documentError, setDocumentError] = useState('');
  const [documentMessage, setDocumentMessage] = useState('');
  const [documentFiles, setDocumentFiles] = useState<File[]>([]);
  const [documentInputKey, setDocumentInputKey] = useState(0);
  const [documentBusy, setDocumentBusy] = useState(false);
  const [documentToDelete, setDocumentToDelete] = useState<AdminDocumentAsset | null>(null);
  const [filter, setFilter] = useState<'all' | 'images' | 'videos' | 'pdf' | 'docx'>('all');
  const [search, setSearch] = useState('');
  const [videos, setVideos] = useState<LibraryVideo[]>([]);
  const [videoLoading, setVideoLoading] = useState(true);
  const [videoError, setVideoError] = useState('');
  const [videoMessage, setVideoMessage] = useState('');
  const [videoBusy, setVideoBusy] = useState(false);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoInputKey, setVideoInputKey] = useState(0);
  const [videoMusic, setVideoMusic] = useState<'brand' | 'none' | 'custom'>('brand');
  const [musicFile, setMusicFile] = useState<File | null>(null);
  const [musicRights, setMusicRights] = useState(false);
  const [videoProgress, setVideoProgress] = useState<VideoUploadProgress | null>(null);
  const [videoPreview, setVideoPreview] = useState<{ asset: LibraryVideo; preview: VideoPreview } | null>(null);
  const [videoToDelete, setVideoToDelete] = useState<LibraryVideo | null>(null);
  const [folder, setFolder] = useState('');
  const [selectedFolder, setSelectedFolder] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [loading, setLoading] = useState(true);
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
  const [imageToDelete, setImageToDelete] = useState<AdminImageAsset | null>(null);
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
    setSearch('');
    setUsage(null);
    setFolder(nextFolder === LEGACY_ASSET_FOLDER ? '' : nextFolder);
  };
  const imageSizeLabel = (asset: AdminImageAsset) => {
    if (sizeError) return 'Image size unavailable';
    if (!sizes) return 'Calculating image size…';
    const bytes = sizes.get(asset.image_path)?.fullBytes;
    return bytes == null ? 'Image size unavailable' : `Full image size: ${formatImageStorage(bytes)}`;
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
  const chooseVideo = (selected: File[]) => {
    setVideoFile(null);
    if (selected.length > 1) { setVideoError('Choose one MP4 video at a time.'); return; }
    const file = selected[0];
    if (!file) return;
    try { validateVideoFile(file); setVideoFile(file); setVideoError(''); }
    catch (reason) { setVideoInputKey(value => value + 1); setVideoError(reason instanceof Error ? reason.message : 'Invalid video.'); }
  };
  const chooseDocuments = (selected: File[]) => {
    try {
      selected.forEach(validateDocument);
      setDocumentFiles(selected);
      setDocumentError('');
    } catch (reason) {
      setDocumentFiles([]);
      setDocumentInputKey(value => value + 1);
      setDocumentError(reason instanceof Error ? reason.message : 'Invalid document.');
    }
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
    void listAdminDocuments().then(
      data => { if (active) { setDocuments(data); setDocumentsLoading(false); } },
      reason => { if (active) { setDocumentError(reason instanceof Error ? reason.message : 'Unable to load private documents.'); setDocumentsLoading(false); } },
    );
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!active) return;
    let current = true;
    const refreshVideos = async () => {
      try {
        const data = await listLibraryVideos();
        if (current) { setVideos(data); setVideoLoading(false); }
      } catch (reason) {
        if (current) { setVideoError(reason instanceof Error ? reason.message : 'Unable to load videos.'); setVideoLoading(false); }
      }
    };
    void refreshVideos();
    const timer = window.setInterval(() => void refreshVideos(), 10000);
    return () => { current = false; window.clearInterval(timer); };
  }, [active]);

  useEffect(() => {
    if (!active) return;
    let current = true;
    setSizes(null);
    setSizeError('');
    if (assets.length) {
      void getAdminImageSizes(assets.map(asset => asset.image_path)).then(
        result => { if (current) setSizes(new Map(result.map(size => [size.path, size]))); },
        reason => { if (current) setSizeError(reason instanceof Error ? reason.message : 'Unable to calculate image storage.'); },
      );
    }
    return () => { current = false; };
  }, [active, assets]);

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
  const uploadDocuments = async (event: FormEvent) => {
    event.preventDefault();
    if (!documentFiles.length) { setDocumentError('Choose at least one document.'); return; }
    setDocumentBusy(true);
    setDocumentError('');
    setDocumentMessage('');
    let completed = 0;
    try {
      for (const file of documentFiles) {
        await uploadAdminDocument(folder, file);
        completed += 1;
      }
      setSelectedFolder(folder);
      setDocumentMessage(`${completed} document${completed === 1 ? '' : 's'} uploaded privately.`);
    } catch (reason) {
      setDocumentError(`${completed} document${completed === 1 ? '' : 's'} uploaded before the error. ${reason instanceof Error ? reason.message : 'Upload failed.'} Review the library before retrying.`);
    } finally {
      setDocumentFiles([]);
      setDocumentInputKey(value => value + 1);
      try { setDocuments(await listAdminDocuments()); }
      catch (reason) { setDocumentError(current => `${current} ${reason instanceof Error ? reason.message : 'Unable to refresh documents.'}`.trim()); }
      setDocumentBusy(false);
    }
  };
  const downloadDocument = async (asset: AdminDocumentAsset) => {
    setDocumentError('');
    setDocumentBusy(true);
    try { await downloadAdminDocument(asset); }
    catch (reason) { setDocumentError(reason instanceof Error ? reason.message : 'Unable to download the document.'); }
    finally { setDocumentBusy(false); }
  };
  const deleteDocument = async (asset: AdminDocumentAsset) => {
    setDocumentError(''); setDocumentMessage(''); setDocumentBusy(true);
    try {
      await deleteAdminDocument(asset.id);
      setDocumentMessage('Private document deleted.');
      setDocuments(await listAdminDocuments());
    } catch (reason) {
      setDocumentError(reason instanceof Error ? reason.message : 'Unable to delete the document.');
      try { setDocuments(await listAdminDocuments()); }
      catch (refreshError) {
        setDocumentError(current => `${current} ${refreshError instanceof Error ? refreshError.message : 'Unable to refresh documents.'}`.trim());
      }
    } finally { setDocumentBusy(false); }
  };
  const uploadVideo = async (event: FormEvent) => {
    event.preventDefault();
    if (!videoFile) { setVideoError('Choose an MP4 video.'); return; }
    if (videoMusic === 'custom' && (!musicFile || !musicRights)) {
      setVideoError('Choose your music file and confirm permission.'); return;
    }
    setVideoBusy(true); setVideoError(''); setVideoMessage('');
    try {
      await uploadLibraryVideo(folder, videoFile, videoMusic === 'brand' ? { source: 'brand' }
        : videoMusic === 'custom' && musicFile ? { file: musicFile, rightsConfirmed: musicRights } : undefined,
      setVideoProgress);
      setSelectedFolder(folder);
      setVideoMessage('Video uploaded privately and queued for processing.');
    } catch (reason) {
      setVideoError(reason instanceof Error ? reason.message : 'Video upload failed. Check the library before retrying.');
    } finally {
      setVideoFile(null); setVideoInputKey(value => value + 1); setVideoProgress(null);
      try { setVideos(await listLibraryVideos()); }
      catch (reason) { setVideoError(current => `${current} ${reason instanceof Error ? reason.message : 'Unable to refresh videos.'}`.trim()); }
      setVideoBusy(false);
    }
  };
  const showVideoPreview = async (asset: LibraryVideo) => {
    setVideoBusy(true); setVideoError('');
    try { setVideoPreview({ asset, preview: await previewProductVideo(asset.job_id) }); }
    catch (reason) { setVideoError(reason instanceof Error ? reason.message : 'Unable to preview video.'); }
    finally { setVideoBusy(false); }
  };
  const discardVideoDraft = async (asset: LibraryVideo) => {
    setVideoBusy(true); setVideoError(''); setVideoMessage('');
    try {
      const result = await discardLibraryVideoDraft(asset.job_id);
      setVideoMessage(result.discarded ? 'Library video deleted.' : 'Deletion requested; cleanup is still pending.');
      setVideos(await listLibraryVideos());
    } catch (reason) { setVideoError(reason instanceof Error ? reason.message : 'Unable to discard upload.'); }
    finally { setVideoBusy(false); }
  };
  const deleteImage = async (asset: AdminImageAsset) => {
    setBusy(true); setError(''); setMessage('');
    try {
      await deleteAdminImageAsset(asset.id);
      setSelectedPaths(current => current.filter(path => path !== asset.image_path));
      setMessage('Library image deleted.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to delete the image.');
    } finally {
      try { await refresh(); }
      catch (reason) { setError(current => `${current} ${reason instanceof Error ? reason.message : 'Unable to refresh the library.'}`.trim()); }
      setBusy(false);
    }
  };
  const folders = childAssetFolders([...assets, ...documents, ...videos], selectedFolder);
  const query = search.trim().toLocaleLowerCase();
  const matches = (asset: { filename: string; folder: string }) => query
    ? `${asset.filename} ${asset.folder} ${assetFolderLabel(asset.folder)}`.toLocaleLowerCase().includes(query)
    : asset.folder === selectedFolder;
  const visibleImages = (filter === 'all' || filter === 'images') ? assets.filter(matches) : [];
  const visibleVideos = (filter === 'all' || filter === 'videos') ? videos.filter(matches) : [];
  const visibleDocuments = (filter === 'all' || filter === 'pdf' || filter === 'docx')
    ? documents.filter(asset => matches(asset)
      && (filter === 'all' || asset.media_type === (filter === 'pdf' ? PDF_TYPE : DOCX_TYPE))) : [];
  const searchFolder = (asset: { filename: string; folder: string }) => <button type="button"
    disabled={busy || organizing} onClick={() => navigateFolder(asset.folder)}
    aria-label={`Open folder of ${asset.filename}`}
    className="block min-h-11 break-all text-left text-xs text-cocoa underline">
    Folder: {asset.folder === LEGACY_ASSET_FOLDER ? assetFolderLabel(asset.folder) : asset.folder}
  </button>;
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
    {!loading && <label className="block text-sm font-semibold">Search assets
      <input type="search" value={search} onChange={event => setSearch(event.target.value)}
        placeholder="Search filenames or folders" className="mt-1 block w-full rounded-lg border border-cocoa/30 px-3 py-2" />
    </label>}
    {loading && <p role="status">Loading folders…</p>}
    {!loading && !query && <div>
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
          const imageCount = assets.filter(asset => asset.folder === name || asset.folder.startsWith(`${name}/`)).length;
          const folderDocuments = documents.filter(asset => asset.folder === name || asset.folder.startsWith(`${name}/`));
          const videoCount = videos.filter(asset => asset.folder === name || asset.folder.startsWith(`${name}/`)).length;
          const storage = imageCount ? sizes && folderImageStorage(assets, sizes, name) : { bytes: 0, incomplete: 0 };
          return <button key={name} type="button" disabled={busy || organizing}
          onClick={() => navigateFolder(name)} aria-label={`Open folder ${assetFolderLabel(name)}`}
          aria-describedby={`folder-storage-${name}`}
          className="min-w-0 rounded-xl border border-cocoa/20 bg-cream/50 p-4 text-left hover:border-cocoa">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className="mb-3 h-10 w-10 text-mustard">
            <path d="M3 5a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V5Z" />
          </svg>
          <span className="block break-words font-semibold text-cocoa">{assetFolderLabel(name)}</span>
          <span className="text-xs text-cocoa/70">{imageCount} images{videoCount > 0 && `, ${videoCount} videos`}{folderDocuments.length > 0 && `, ${folderDocuments.length} documents`}</span>
          <span id={`folder-storage-${name}`} className="mt-1 block text-xs text-cocoa/70">
            {sizeError ? 'Storage unavailable' : !storage ? 'Calculating storage…'
              : storage.bytes === null ? 'Storage unavailable'
                : `${formatImageStorage(storage.bytes)}${storage.incomplete ? ` + unknown (${storage.incomplete})` : ''} of image storage`}
          </span>
          {folderDocuments.length > 0 && <span className="mt-1 block text-xs text-cocoa/70">
            {formatImageStorage(folderDocuments.reduce((sum, item) => sum + item.size_bytes, 0))} registered document storage
          </span>}
        </button>; })}
      </div> : !selectedFolder && !error && !documentsLoading && !documentError && !videoLoading && !videoError && <p className="text-sm text-cocoa/70">No folders yet. Upload assets to create one.</p>}
      {sizeError && <p role="alert" className="mt-2 text-sm text-red-700">{sizeError}</p>}
      {!!folders.length && <p className="mt-2 text-xs text-cocoa/70">Folder storage is a snapshot of listed images and their stored copies, including nested folders and private originals. Unknown sizes and unlisted objects are not included.</p>}
    </div>}
    {!loading && (selectedFolder || query) && <div className="space-y-3">
      <label className="block text-sm font-semibold">Asset type
        <select value={filter} onChange={event => {
          const value = event.target.value;
          if (value === 'all' || value === 'images' || value === 'videos' || value === 'pdf' || value === 'docx') setFilter(value);
        }} className="ml-2 rounded-lg border border-cocoa/30 px-2 py-1">
          <option value="all">All assets</option>
          <option value="images">Images</option>
          <option value="videos">Videos</option>
          <option value="pdf">PDF documents</option>
          <option value="docx">DOCX documents</option>
        </select>
      </label>
      {!!query && sizeError && <p role="alert" className="text-sm text-red-700">{sizeError}</p>}
      {!!query && (error || documentError || videoError) && <p role="status" className="text-sm text-cocoa/70">
        Search results may be incomplete because some assets could not be loaded.
      </p>}
      {query && !documentsLoading && !videoLoading && !visibleImages.length && !visibleVideos.length && !visibleDocuments.length
        && !error && !documentError && !videoError && <p role="status" className="text-sm text-cocoa/70">No matching assets.</p>}
      {(filter === 'all' || filter === 'images') && <>
      <h3 className="font-semibold text-cocoa">Images</h3>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {visibleImages.map(asset =>
          <figure key={asset.id} className="min-w-0">
            <img src={active ? getProductImageUrl(asset.image_url, 480) : undefined}
              srcSet={active ? getProductCardSrcSet(asset.image_url) : undefined} loading="lazy"
              sizes="(min-width: 640px) 25vw, 50vw" alt={asset.filename}
              onDoubleClick={() => openPreview(asset)} className="aspect-square w-full rounded-lg object-cover" />
            <figcaption className="break-all text-xs"><span>{asset.filename}</span></figcaption>
            <p className="text-xs text-cocoa/70">{imageSizeLabel(asset)}</p>
            {!!query && searchFolder(asset)}
            <label className="flex min-h-11 items-center gap-2 text-xs">
              <input type="checkbox" aria-label={`Select ${asset.filename} for organization`}
                checked={selectedPaths.includes(asset.image_path)}
                disabled={busy || organizing || asset.status === 'deleting' || (!selectedPaths.includes(asset.image_path) && selectedPaths.length >= 100)}
                onChange={event => setSelectedPaths(current => event.target.checked
                  ? [...current, asset.image_path] : current.filter(path => path !== asset.image_path))} />
              Select
            </label>
            <button type="button" onClick={() => openPreview(asset)} aria-label={`Preview ${asset.filename}`}
              className="mr-3 min-h-11 text-xs font-semibold text-cocoa underline">Preview</button>
            <button type="button" disabled={checkingUsage} onClick={() => void checkUsage(asset)}
              aria-label={`Check usage of ${asset.filename}`}
              className="min-h-11 text-xs font-semibold text-cocoa underline disabled:opacity-50">Check usage</button>
            {!asset.id.startsWith('existing:') && <button type="button" disabled={busy || organizing}
              onClick={() => setImageToDelete(asset)} aria-label={`Delete ${asset.filename}`}
              className="ml-3 min-h-11 text-xs font-semibold text-red-700 underline disabled:opacity-50">
              {asset.status === 'deleting' ? 'Retry deletion' : 'Delete'}
            </button>}
          </figure>)}
      </div>
      </>}
      {(filter === 'all' || filter === 'videos') && <>
        <h3 className="font-semibold text-cocoa">Private videos</h3>
        {videoLoading ? <p role="status">Loading videos…</p> : <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {visibleVideos.map(asset => <li key={asset.job_id}
            className="min-w-0">
            <VideoThumbnail video={asset} active={active} />
            <p className="break-all text-xs">{asset.filename} — {asset.product_video_jobs.status}</p>
            {!!query && searchFolder(asset)}
            {asset.product_video_jobs.error && <p className="break-words text-xs text-red-700">{asset.product_video_jobs.error}</p>}
            {asset.product_video_jobs.status === 'review' && <button type="button" disabled={videoBusy}
              aria-label={`Preview ${asset.filename}`}
              onClick={() => void showVideoPreview(asset)} className="mr-3 min-h-11 text-xs font-semibold text-cocoa underline disabled:opacity-50">
              Preview
            </button>}
            {['uploading', 'receiving', 'queued', 'processing', 'review', 'failed', 'discarding'].includes(asset.product_video_jobs.status)
              && <button type="button" disabled={videoBusy} onClick={() => setVideoToDelete(asset)}
                aria-label={`${asset.product_video_jobs.status === 'discarding' ? 'Retry deletion of' : 'Delete'} ${asset.filename}`}
                className="min-h-11 text-xs font-semibold text-red-700 underline disabled:opacity-50">
                {asset.product_video_jobs.status === 'discarding' ? 'Retry deletion' : 'Delete'}
              </button>}
          </li>)}
        </ul>}
      </>}
      {(filter === 'all' || filter === 'pdf' || filter === 'docx') && <>
        <h3 className="font-semibold text-cocoa">Private documents</h3>
        {documentsLoading ? <p role="status">Loading private documents…</p> : <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {visibleDocuments.map(asset => <li key={asset.id} className="min-w-0">
              <DocumentThumbnail type={asset.media_type} />
              <p className="break-all text-xs">{asset.filename} ({formatImageStorage(asset.size_bytes)})</p>
              {!!query && searchFolder(asset)}
              {asset.status === 'deleting' && <p className="text-xs">Deletion pending</p>}
              <button type="button" disabled={documentBusy || asset.status !== 'available'} onClick={() => void downloadDocument(asset)}
                aria-label={`Download ${asset.filename}`} className="mr-3 min-h-11 text-xs font-semibold text-cocoa underline disabled:opacity-50">Download</button>
              <button type="button" disabled={documentBusy} onClick={() => setDocumentToDelete(asset)}
                aria-label={`Delete ${asset.filename}`} className="min-h-11 text-xs font-semibold text-red-700 underline disabled:opacity-50">
                {asset.status === 'deleting' ? 'Retry deletion' : 'Delete'}
              </button>
            </li>)}
        </ul>}
      </>}
    </div>}
    <ProductPatternLibrary active={active} />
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
      <AssetDropZone label="Images" kind="images" accept="image/jpeg,image/png,image/webp"
        hint="JPG, PNG or WebP, up to 20 MB each" multiple disabled={busy || organizing}
        inputKey={inputKey} files={files} onFiles={chooseFiles}
        onEmptyDrop={() => { setFiles([]); setError('Drop image files rather than folders.'); }} />
      <button disabled={busy || organizing || !files.length} className="min-h-11 rounded-full bg-cocoa px-4 py-2 text-sm font-semibold text-cream disabled:opacity-50">
        {busy ? 'Uploading…' : `Upload ${files.length || ''} images`}
      </button>
    </form>
    <form onSubmit={event => void uploadVideo(event)} className="space-y-3 rounded-xl border border-cocoa/20 p-3">
      <h3 className="font-semibold text-cocoa">Upload private video</h3>
      <p className="text-sm text-cocoa/75">MP4 up to 500 MB and 60 seconds. Processing removes source audio and adds the Luvia watermark. Videos stay private until published on a product. Video folders are organizational; storage keys do not change.</p>
      <label className="block text-sm font-semibold">Video folder
        <input required value={folder} onChange={event => setFolder(event.target.value)} maxLength={240}
          pattern="[a-z0-9][a-z0-9_\-]{0,59}(/[a-z0-9][a-z0-9_\-]{0,59})*" disabled={videoBusy}
          className="mt-1 block w-full rounded-lg border border-cocoa/30 px-3 py-2" />
      </label>
      <label className="block text-sm font-semibold">Background music
        <select value={videoMusic} disabled={videoBusy} onChange={event => {
          if (event.target.value === 'brand' || event.target.value === 'none' || event.target.value === 'custom') setVideoMusic(event.target.value);
        }} className="ml-2 rounded-lg border border-cocoa/30 px-2 py-1">
          <option value="brand">Luvia instrumental</option>
          <option value="none">No music</option>
          <option value="custom">Upload my own music</option>
        </select>
      </label>
      {videoMusic === 'custom' && <>
        <label className="block text-sm font-semibold">Music file
          <input type="file" accept=".mp3,.m4a,.wav,audio/mpeg,audio/mp4,audio/wav,audio/x-wav" disabled={videoBusy}
            onChange={event => {
              const file = event.target.files?.[0];
              setMusicFile(null); setMusicRights(false);
              if (!file) return;
              try { validateMusicFile(file); setMusicFile(file); setVideoError(''); }
              catch (reason) { setVideoError(reason instanceof Error ? reason.message : 'Invalid music file.'); }
            }} />
        </label>
        <label className="block text-sm"><input type="checkbox" checked={musicRights} disabled={videoBusy}
          onChange={event => setMusicRights(event.target.checked)} /> I own this music or have permission to use it.</label>
      </>}
      <AssetDropZone label="Video file" kind="video" accept=".mp4,video/mp4"
        hint="One MP4, up to 500 MB and 60 seconds" disabled={videoBusy}
        inputKey={videoInputKey} files={videoFile ? [videoFile] : []} onFiles={chooseVideo}
        onEmptyDrop={() => { setVideoFile(null); setVideoError('Drop a video file rather than a folder.'); }} />
      {videoProgress && <p role="status">Uploading video: {Math.floor(videoProgress.uploadedBytes / videoProgress.totalBytes * 100)}% confirmed. Keep this tab open.</p>}
      <button disabled={videoBusy || !videoFile} className="min-h-11 rounded-full bg-cocoa px-4 py-2 text-sm font-semibold text-cream disabled:opacity-50">
        {videoBusy ? 'Working…' : 'Upload video'}
      </button>
      {videoMessage && <p role="status">{videoMessage}</p>}
      {videoError && <p role="alert" className="text-sm text-red-700">{videoError}</p>}
    </form>
    <form onSubmit={event => void uploadDocuments(event)} className="space-y-3 rounded-xl border border-cocoa/20 p-3">
      <h3 className="font-semibold text-cocoa">Upload private documents</h3>
      <p className="text-sm text-cocoa/75">PDF or DOCX, up to 10 MB per file. Documents remain private and are available only to admins.</p>
      <label className="block text-sm font-semibold">Document folder
        <input required value={folder} onChange={event => setFolder(event.target.value)} maxLength={240}
          pattern="[a-z0-9][a-z0-9_\-]{0,59}(/[a-z0-9][a-z0-9_\-]{0,59})*" disabled={documentBusy}
          className="mt-1 block w-full rounded-lg border border-cocoa/30 px-3 py-2" />
      </label>
      <AssetDropZone label="Documents" kind="documents"
        accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        hint="PDF or DOCX, up to 10 MB each" multiple disabled={documentBusy}
        inputKey={documentInputKey} files={documentFiles} onFiles={chooseDocuments}
        onEmptyDrop={() => { setDocumentFiles([]); setDocumentError('Drop document files rather than folders.'); }} />
      <button disabled={documentBusy || !documentFiles.length} className="min-h-11 rounded-full bg-cocoa px-4 py-2 text-sm font-semibold text-cream disabled:opacity-50">
        {documentBusy ? 'Working…' : documentFiles.length === 1 ? 'Upload 1 document'
          : `Upload ${documentFiles.length || ''} documents`}
      </button>
      {documentMessage && <p role="status">{documentMessage}</p>}
      {documentError && <p role="alert" className="text-sm text-red-700">{documentError}</p>}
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
    {videoPreview && <AdminDialog title={`Video preview: ${videoPreview.asset.filename}`} onClose={() => setVideoPreview(null)}>
      <div className="p-4">
        <video src={videoPreview.preview.videoUrl} poster={videoPreview.preview.posterUrl} controls playsInline
          className="mx-auto max-h-[75dvh] max-w-full" aria-label={`Preview of ${videoPreview.asset.filename}`} />
        <p className="text-sm">Private preview expires after five minutes.</p>
      </div>
    </AdminDialog>}
    {imageToDelete && <AdminDialog title="Delete library image" onClose={() => setImageToDelete(null)}>
      <div className="space-y-3 p-4 text-sm">
        <p>Delete {imageToDelete.filename}, its public copies and private original? Recorded use blocks deletion. External uses cannot be detected, and cached public copies may remain accessible.</p>
        <button type="button" disabled={busy} className="min-h-11 rounded-full bg-red-700 px-4 text-white disabled:opacity-50"
          onClick={() => { const asset = imageToDelete; setImageToDelete(null); void deleteImage(asset); }}>Delete image</button>
      </div>
    </AdminDialog>}
    {videoToDelete && <AdminDialog title="Delete library video" onClose={() => setVideoToDelete(null)}>
      <div className="space-y-3 p-4 text-sm">
        <p>Delete {videoToDelete.filename} and its private original and processed files? Deletion is blocked while a product uses this video. External links cannot be checked.</p>
        <button type="button" disabled={videoBusy} className="min-h-11 rounded-full bg-red-700 px-4 text-white disabled:opacity-50"
          onClick={() => {
            const asset = videoToDelete;
            setVideoToDelete(null);
            void discardVideoDraft(asset);
          }}>Delete video</button>
      </div>
    </AdminDialog>}
    {documentToDelete && <AdminDialog title="Delete private document" onClose={() => setDocumentToDelete(null)}>
      <div className="space-y-3 p-4 text-sm">
        <p>Delete {documentToDelete.filename} from private storage? This cannot be undone from the library.</p>
        <button type="button" disabled={documentBusy} className="min-h-11 rounded-full bg-red-700 px-4 text-white disabled:opacity-50"
          onClick={() => {
            const asset = documentToDelete;
            setDocumentToDelete(null);
            void deleteDocument(asset);
          }}>Delete document</button>
      </div>
    </AdminDialog>}
  </section>;
}
