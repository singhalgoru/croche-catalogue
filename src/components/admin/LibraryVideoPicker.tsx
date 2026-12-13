import { useEffect, useRef, useState } from 'react';
import AdminDialog from './AdminDialog';
import { listLibraryVideos, previewProductVideo, type LibraryVideo, type VideoPreview } from '../../services/productVideos';
import { assetFolderLabel, childAssetFolders } from '../../services/assetFolders';

export default function LibraryVideoPicker({ onClose, onSelect }: {
  onClose: () => void;
  onSelect: (video: LibraryVideo) => void;
}) {
  const [videos, setVideos] = useState<LibraryVideo[]>([]);
  const [folder, setFolder] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<LibraryVideo | null>(null);
  const [preview, setPreview] = useState<VideoPreview | null>(null);
  const previewRequest = useRef(0);
  useEffect(() => {
    let active = true;
    void listLibraryVideos().then(
      data => { if (active) { setVideos(data.filter(item => item.product_video_jobs.status === 'review')); setLoading(false); } },
      reason => { if (active) { setError(reason instanceof Error ? reason.message : 'Unable to load videos.'); setLoading(false); } },
    );
    return () => { active = false; };
  }, []);
  const showPreview = async (video: LibraryVideo) => {
    const request = ++previewRequest.current;
    setSelected(video);
    setPreview(null);
    setError('');
    try {
      const result = await previewProductVideo(video.job_id);
      if (request === previewRequest.current) setPreview(result);
    } catch (reason) {
      if (request === previewRequest.current) setError(reason instanceof Error ? reason.message : 'Unable to preview video.');
    }
  };
  return <AdminDialog title="Choose library video" onClose={onClose}>
    <div className="space-y-3 p-4">
      <p className="text-sm">Select a private processed video. A separate product draft is created; review and publish it when ready.</p>
      {folder && <button type="button" className="min-h-11 underline" onClick={() => {
        previewRequest.current += 1;
        setFolder(folder.includes('/') ? folder.slice(0, folder.lastIndexOf('/')) : '');
        setSelected(null); setPreview(null);
      }}>Back to folders</button>}
      {folder && <p className="break-all text-sm">/ {folder}</p>}
      {loading && <p role="status">Loading videos…</p>}
      <div className="flex flex-wrap gap-2">
        {childAssetFolders(videos, folder).map(name => <button key={name} type="button"
          className="min-h-11 rounded-lg border border-cocoa/30 px-3" onClick={() => {
            previewRequest.current += 1; setFolder(name); setSelected(null); setPreview(null);
          }}>{assetFolderLabel(name)}</button>)}
      </div>
      <ul className="space-y-2">
        {videos.filter(video => video.folder === folder).map(video => <li key={video.job_id}>
          <button type="button" onClick={() => void showPreview(video)}
            className="min-h-11 break-all text-left text-sm font-semibold text-cocoa underline">
            {video.filename}
          </button>
        </li>)}
      </ul>
      {selected && <div>
        {preview ? <video src={preview.videoUrl} poster={preview.posterUrl} controls playsInline
          aria-label={`Preview ${selected.filename}`} className="max-h-72 max-w-full" />
          : <p role="status">Loading private preview…</p>}
        <button type="button" disabled={!preview} onClick={() => onSelect(selected)}
          className="mt-2 min-h-11 rounded-full bg-cocoa px-4 text-cream disabled:opacity-50">Use this video</button>
      </div>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </div>
  </AdminDialog>;
}
