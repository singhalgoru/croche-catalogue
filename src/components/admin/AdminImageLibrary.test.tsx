import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import AdminImageLibrary from './AdminImageLibrary';
import { mockNativeDialog } from './dialogTestSupport';

const mocks = vi.hoisted(() => ({ list: vi.fn(), upload: vi.fn(), usage: vi.fn(), organize: vi.fn(), sizes: vi.fn(), remove: vi.fn() }));
const docs = vi.hoisted(() => ({ list: vi.fn(), upload: vi.fn(), download: vi.fn(), remove: vi.fn(), validate: vi.fn() }));
const videos = vi.hoisted(() => ({ list: vi.fn(), upload: vi.fn(), preview: vi.fn(), discard: vi.fn(), validate: vi.fn() }));
vi.mock('../../services/productPatterns', () => ({
  listProductPatterns: vi.fn().mockResolvedValue([]), downloadProductPattern: vi.fn(),
}));
vi.mock('../../services/adminImageAssets', () => ({
  LEGACY_ASSET_FOLDER: '__existing_product_images__',
  listAdminImageAssets: mocks.list,
  uploadAdminImageAsset: mocks.upload,
  getAdminImageUsage: mocks.usage,
  getAdminImageSizes: mocks.sizes,
  organizeAdminImageAssets: mocks.organize,
  deleteAdminImageAsset: mocks.remove,
}));
vi.mock('../../services/adminDocuments', () => ({
  PDF_TYPE: 'application/pdf',
  DOCX_TYPE: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  listAdminDocuments: docs.list, uploadAdminDocument: docs.upload,
  downloadAdminDocument: docs.download, deleteAdminDocument: docs.remove, validateDocument: docs.validate,
}));
vi.mock('../../services/productVideos', () => ({
  listLibraryVideos: videos.list, uploadLibraryVideo: videos.upload, previewProductVideo: videos.preview,
  discardLibraryVideoDraft: videos.discard, validateMusicFile: vi.fn(), validateVideoFile: videos.validate,
}));

let restoreDialog: () => void;
beforeEach(() => {
  restoreDialog = mockNativeDialog();
  mocks.sizes.mockResolvedValue([]);
  docs.list.mockResolvedValue([]);
  videos.list.mockResolvedValue([]);
});
afterEach(() => { cleanup(); restoreDialog(); vi.clearAllMocks(); });

it('confirms image deletion and reports blocked references', async () => {
  mocks.list.mockResolvedValue([{ id: '1', folder: 'roses', filename: 'rose.jpg',
    image_path: 'one', image_url: 'https://example.test/one.webp' }]);
  mocks.remove.mockRejectedValueOnce(new Error('This image is still in use.'));
  render(<AdminImageLibrary />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open folder roses' }));
  fireEvent.click(screen.getByRole('button', { name: 'Delete rose.jpg' }));
  expect(mocks.remove).not.toHaveBeenCalled();
  expect(screen.getByText(/External uses cannot be detected/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Delete image' }));
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'This image is still in use.');
  expect(mocks.remove).toHaveBeenCalledWith('1');
});

it('filters and previews videos and requests deletion only after confirmation', async () => {
  mocks.list.mockResolvedValue([]);
  videos.list.mockResolvedValue([{ job_id: 'v1', folder: 'roses', filename: 'making.mp4',
    product_video_jobs: { id: 'v1', status: 'review', error: null } }]);
  videos.preview.mockResolvedValue({ videoUrl: 'https://example.test/video', posterUrl: 'https://example.test/poster' });
  videos.discard.mockResolvedValue({ discarded: true });
  render(<AdminImageLibrary />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open folder roses' }));
  fireEvent.change(screen.getByLabelText('Asset type'), { target: { value: 'videos' } });
  expect((await screen.findByRole('img', { name: 'Video thumbnail: making.mp4' })).getAttribute('src'))
    .toBe('https://example.test/poster');
  fireEvent.click(screen.getByRole('button', { name: 'Preview making.mp4' }));
  expect(await screen.findByRole('dialog', { name: 'Video preview: making.mp4' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Close Video preview: making.mp4' }));
  fireEvent.click(screen.getByRole('button', { name: 'Delete making.mp4' }));
  expect(videos.discard).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Delete video' }));
  await waitFor(() => expect(videos.discard).toHaveBeenCalledWith('v1'));
});

it('shows video thumbnail failures and processing states without hiding actions', async () => {
  mocks.list.mockResolvedValue([]);
  videos.list.mockResolvedValue([
    { job_id: 'v1', folder: 'roses', filename: 'ready.mp4', product_video_jobs: { id: 'v1', status: 'review', error: null } },
    { job_id: 'v2', folder: 'roses', filename: 'pending.mp4', product_video_jobs: { id: 'v2', status: 'queued', error: null } },
    { job_id: 'v3', folder: 'roses', filename: 'failed.mp4', product_video_jobs: { id: 'v3', status: 'failed', error: 'Processing failed' } },
  ]);
  videos.preview.mockRejectedValue(new Error('Preview unavailable'));
  render(<AdminImageLibrary />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open folder roses' }));
  expect(await screen.findByText('Thumbnail unavailable. Use Preview to retry.')).toBeTruthy();
  expect(screen.getByText('Video processing')).toBeTruthy();
  expect(screen.getByText('Thumbnail unavailable')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Preview ready.mp4' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Delete pending.mp4' })).toBeTruthy();
  expect(videos.preview).toHaveBeenCalledTimes(1);
});

it('pauses asset polling and thumbnails outside the library without losing the folder', async () => {
  mocks.list.mockResolvedValue([{ id: '1', folder: 'roses', filename: 'rose.jpg',
    image_path: 'one', image_url: 'https://example.test/one.webp' }]);
  videos.list.mockResolvedValue([{ job_id: 'v1', folder: 'roses', filename: 'making.mp4',
    product_video_jobs: { id: 'v1', status: 'review', error: null } }]);
  videos.preview.mockResolvedValue({ videoUrl: 'https://example.test/video', posterUrl: 'https://example.test/poster' });
  const { rerender } = render(<AdminImageLibrary active />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open folder roses' }));
  await screen.findByRole('img', { name: 'Video thumbnail: making.mp4' });
  await waitFor(() => expect(mocks.sizes).toHaveBeenCalled());
  const lists = videos.list.mock.calls.length;
  const previews = videos.preview.mock.calls.length;
  const sizes = mocks.sizes.mock.calls.length;
  rerender(<AdminImageLibrary active={false} />);
  expect(screen.getByRole('img', { name: 'rose.jpg' }).getAttribute('src')).toBeNull();
  expect(screen.queryByRole('img', { name: 'Video thumbnail: making.mp4' })).toBeNull();
  vi.useFakeTimers();
  try {
    await act(async () => { await vi.advanceTimersByTimeAsync(250_000); });
    expect(videos.list).toHaveBeenCalledTimes(lists);
    expect(videos.preview).toHaveBeenCalledTimes(previews);
    expect(mocks.sizes).toHaveBeenCalledTimes(sizes);
  } finally { vi.useRealTimers(); }
  rerender(<AdminImageLibrary active />);
  expect((screen.getByLabelText('R2 folder') as HTMLInputElement).value).toBe('roses');
  await waitFor(() => expect(videos.list.mock.calls.length).toBeGreaterThan(lists));
  await waitFor(() => expect(videos.preview.mock.calls.length).toBeGreaterThan(previews));
});

it('browses and filters private documents alongside images and downloads them', async () => {
  mocks.list.mockResolvedValue([{ id: '1', folder: 'roses', filename: 'rose.jpg',
    image_path: 'one', image_url: 'https://example.test/one.webp' }]);
  docs.list.mockResolvedValue([
    { id: 'a', folder: 'roses', filename: 'guide.pdf', media_type: 'application/pdf', size_bytes: 1024, status: 'available' },
    { id: 'b', folder: 'roses', filename: 'notes.docx', media_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size_bytes: 2048, status: 'available' },
  ]);
  render(<AdminImageLibrary />);
  expect(await screen.findByText('3.0 KiB registered document storage')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Open folder roses' }));
  expect(screen.getByText('rose.jpg')).toBeTruthy();
  expect(screen.getByText(/guide.pdf/)).toBeTruthy();
  expect(screen.getByRole('img', { name: 'PDF document' })).toBeTruthy();
  expect(screen.getByRole('img', { name: 'DOCX document' })).toBeTruthy();
  expect(screen.getByRole('img', { name: 'PDF document' }).className)
    .not.toBe(screen.getByRole('img', { name: 'DOCX document' }).className);
  fireEvent.change(screen.getByLabelText('Asset type'), { target: { value: 'pdf' } });
  expect(screen.queryByText('rose.jpg')).toBeNull();
  expect(screen.queryByText(/notes.docx/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Download guide.pdf' }));
  await waitFor(() => expect(docs.download).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' })));
});

it('searches names and folders across all asset types and opens a result folder', async () => {
  mocks.list.mockResolvedValue([
    { id: '1', folder: 'flowers/roses', filename: 'red.jpg', image_path: 'one', image_url: 'https://example.test/one.webp' },
    { id: '2', folder: 'tulips', filename: 'rose.jpg', image_path: 'two', image_url: 'https://example.test/two.webp' },
  ]);
  docs.list.mockResolvedValue([{ id: 'd', folder: 'flowers/roses', filename: 'guide.pdf',
    media_type: 'application/pdf', size_bytes: 20, status: 'available' }]);
  videos.list.mockResolvedValue([{ job_id: 'v', folder: 'flowers/roses', filename: 'making.mp4',
    product_video_jobs: { id: 'v', status: 'queued', error: null } }]);
  render(<AdminImageLibrary />);
  await screen.findByRole('button', { name: 'Open folder flowers' });
  fireEvent.change(screen.getByLabelText('Search assets'), { target: { value: '  ROSE  ' } });
  expect(screen.getByText('red.jpg')).toBeTruthy();
  expect(screen.getByText('rose.jpg')).toBeTruthy();
  expect(screen.getByText(/guide.pdf/)).toBeTruthy();
  expect(screen.getByText(/making.mp4/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Asset type'), { target: { value: 'pdf' } });
  expect(screen.queryByText('red.jpg')).toBeNull();
  expect(screen.getByRole('button', { name: 'Download guide.pdf' })).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Search assets'), { target: { value: 'missing' } });
  expect(screen.getByText('No matching assets.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Search assets'), { target: { value: 'guide' } });
  fireEvent.click(screen.getByRole('button', { name: 'Open folder of guide.pdf' }));
  expect((screen.getByLabelText('Search assets') as HTMLInputElement).value).toBe('');
  expect((screen.getByLabelText('R2 folder') as HTMLInputElement).value).toBe('flowers/roses');
  expect(screen.getByText(/guide.pdf/)).toBeTruthy();
});

it('opens folders to browse one thumbnail per logical image', async () => {
  mocks.list.mockResolvedValue([
    { id: '1', folder: 'flowers/roses', filename: 'rose.jpg', image_url: 'https://images.luviacreations.com/products/flowers/roses/one.webp' },
    { id: '2', folder: 'tulips', filename: 'tulip.jpg', image_url: 'https://images.luviacreations.com/products/tulips/two.webp' },
    { id: '3', folder: '__existing_product_images__', filename: 'Old rose', image_url: 'https://example.test/old.webp' },
  ]);
  render(<AdminImageLibrary />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open folder flowers' }));
  expect((screen.getByLabelText('R2 folder') as HTMLInputElement).value).toBe('flowers');
  expect(screen.queryByText('rose.jpg')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Open folder roses' }));
  expect((screen.getByLabelText('R2 folder') as HTMLInputElement).value).toBe('flowers/roses');
  expect(screen.getByText('rose.jpg')).toBeTruthy();
  const image = screen.getByRole('img', { name: 'rose.jpg' });
  expect(image.getAttribute('src')).toContain('one-w480.webp');
  expect(image.getAttribute('srcset')).toContain('one-w960.webp 960w');
  expect(image.getAttribute('sizes')).toBe('(min-width: 640px) 25vw, 50vw');
  expect(document.querySelectorAll('figure img')).toHaveLength(1);
  expect(screen.queryByText('tulip.jpg')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Parent folder' }));
  expect((screen.getByLabelText('R2 folder') as HTMLInputElement).value).toBe('flowers');
  expect(screen.queryByText('rose.jpg')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'All folders' }));
  expect((screen.getByLabelText('R2 folder') as HTMLInputElement).value).toBe('');
  fireEvent.click(screen.getByRole('button', { name: 'Open folder Existing product images' }));
  expect((screen.getByLabelText('R2 folder') as HTMLInputElement).value).toBe('');
  expect(screen.getByText(/Existing product images is a virtual folder/)).toBeTruthy();
  expect(screen.getByText('Old rose')).toBeTruthy();
  expect(document.querySelectorAll('figure img')).toHaveLength(1);
});

it('shows nested folder storage with an explicit warning when sizes are incomplete', async () => {
  mocks.list.mockResolvedValue([
    { id: '1', folder: 'flowers/roses', filename: 'one.jpg', image_path: 'one', image_url: 'https://example.test/one.webp' },
    { id: '2', folder: 'flowers', filename: 'two.jpg', image_path: 'two', image_url: 'https://example.test/two.webp' },
  ]);
  mocks.sizes.mockResolvedValue([
    { path: 'one', fullBytes: 256, publicBytes: 1024, originalBytes: 1024, originalKey: 'shared', complete: true },
    { path: 'two', fullBytes: null, publicBytes: 512, originalBytes: 1024, originalKey: 'shared', complete: false },
  ]);
  render(<AdminImageLibrary />);
  expect(await screen.findByText('2.5 KiB + unknown (1) of image storage')).toBeTruthy();
  expect(screen.getByText(/unlisted objects are not included/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Open folder flowers' }));
  expect(await screen.findByText('2.0 KiB of image storage')).toBeTruthy();
  expect(screen.getByText('Image size unavailable')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Open folder roses' }));
  expect(screen.getByText('Full image size: 256 B')).toBeTruthy();
});

it('reports storage lookup errors instead of showing zero bytes', async () => {
  mocks.list.mockResolvedValue([{ id: '1', folder: 'roses', filename: 'rose.jpg',
    image_path: 'one', image_url: 'https://example.test/one.webp' }]);
  mocks.sizes.mockRejectedValueOnce(new Error('Storage listing denied'));
  render(<AdminImageLibrary />);
  expect((await screen.findByRole('alert')).textContent).toBe('Storage listing denied');
  expect(screen.getByText('Storage unavailable')).toBeTruthy();
});

it('shows recorded usage and warns that external use cannot be checked', async () => {
  mocks.list.mockResolvedValue([
    { id: '1', folder: 'roses', filename: 'rose.jpg', image_path: 'r2:products/roses/one', image_url: 'https://example.test/one.webp' },
  ]);
  mocks.usage.mockResolvedValue([{ kind: 'Product', location: 'Rose' }, { kind: 'Order', location: 'ORD-1' }]);
  render(<AdminImageLibrary />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open folder roses' }));
  fireEvent.click(screen.getByRole('button', { name: 'Check usage of rose.jpg' }));
  expect(screen.getByRole('dialog', { name: 'Recorded usage: rose.jpg' })).toBeTruthy();
  expect(await screen.findByText('Product: Rose')).toBeTruthy();
  expect(screen.getByText('Order: ORD-1')).toBeTruthy();
  expect(screen.getByText(/External sites and messages cannot be checked/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Close Recorded usage: rose.jpg' }));
  expect(screen.queryByRole('dialog', { name: 'Recorded usage: rose.jpg' })).toBeNull();
});

it('shows lookup errors inside the usage modal', async () => {
  mocks.list.mockResolvedValue([{ id: '1', folder: 'roses', filename: 'rose.jpg',
    image_path: 'r2:products/roses/one', image_url: 'https://example.test/one.webp' }]);
  mocks.usage.mockRejectedValueOnce(new Error('Usage unavailable'));
  render(<AdminImageLibrary />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open folder roses' }));
  fireEvent.click(screen.getByRole('button', { name: 'Check usage of rose.jpg' }));
  expect((await screen.findByRole('alert')).textContent).toBe('Usage unavailable');
  expect(screen.getByRole('dialog', { name: 'Recorded usage: rose.jpg' })).toBeTruthy();
});

it('does not reopen the usage modal if it is closed while checking', async () => {
  mocks.list.mockResolvedValue([{ id: '1', folder: 'roses', filename: 'rose.jpg',
    image_path: 'r2:products/roses/one', image_url: 'https://example.test/one.webp' }]);
  let resolveUsage: (locations: Array<{ kind: string; location: string }>) => void = () => {};
  mocks.usage.mockImplementationOnce(() => new Promise(resolve => { resolveUsage = resolve; }));
  render(<AdminImageLibrary />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open folder roses' }));
  fireEvent.click(screen.getByRole('button', { name: 'Check usage of rose.jpg' }));
  expect(within(screen.getByRole('dialog', { name: 'Recorded usage: rose.jpg' })).getByRole('status').textContent).toContain('Checking usage');
  fireEvent.click(screen.getByRole('button', { name: 'Close Recorded usage: rose.jpg' }));
  resolveUsage([{ kind: 'Product', location: 'Rose' }]);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Check usage of rose.jpg' })).not.toHaveProperty('disabled', true));
  expect(screen.queryByRole('dialog', { name: 'Recorded usage: rose.jpg' })).toBeNull();
});

it('opens the full-size image on double click or with the accessible preview button', async () => {
  const imageUrl = 'https://images.luviacreations.com/products/roses/user/one.webp';
  mocks.list.mockResolvedValue([{ id: '1', folder: 'roses', filename: 'rose.jpg', image_url: imageUrl }]);
  render(<AdminImageLibrary />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open folder roses' }));
  fireEvent.doubleClick(screen.getByRole('img', { name: 'rose.jpg' }));
  expect(screen.getByRole('dialog', { name: 'Image preview: rose.jpg' })).toBeTruthy();
  expect(screen.getByRole('img', { name: 'Preview of rose.jpg' }).getAttribute('src')).toBe(imageUrl);
  fireEvent.click(screen.getByRole('button', { name: 'Close Image preview: rose.jpg' }));
  fireEvent.click(screen.getByRole('button', { name: 'Preview rose.jpg' }));
  fireEvent.error(screen.getByRole('img', { name: 'Preview of rose.jpg' }));
  expect(screen.getByRole('alert').textContent).toContain('Unable to load the full-size image');
});

it('organizes selected images without changing their paths or URLs', async () => {
  const first = { id: '1', folder: 'old', filename: 'one.jpg', image_path: 'r2:products/user/one',
    image_url: 'https://images.luviacreations.com/products/user/one.webp' };
  const second = { id: '2', folder: 'old', filename: 'two.jpg', image_path: 'r2:products/user/two',
    image_url: 'https://images.luviacreations.com/products/user/two.webp' };
  mocks.list.mockResolvedValueOnce([first, second]).mockResolvedValueOnce([
    { ...first, folder: 'flowers/roses' }, { ...second, folder: 'flowers/roses' },
  ]);
  mocks.organize.mockResolvedValueOnce(undefined);
  render(<AdminImageLibrary />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open folder old' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select one.jpg for organization' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select two.jpg for organization' }));
  fireEvent.change(screen.getByLabelText('Organize into folder'), { target: { value: 'flowers/roses' } });
  fireEvent.click(screen.getByRole('button', { name: 'Organize selected images' }));
  expect(await screen.findByText(/2 images organized in flowers\/roses/)).toBeTruthy();
  expect(mocks.organize).toHaveBeenCalledWith([first.image_path, second.image_path], 'flowers/roses');
  expect((await screen.findByRole('img', { name: 'one.jpg' })).getAttribute('src')).toContain('/products/user/one-w480.webp');
  expect(screen.queryByLabelText('Organize into folder')).toBeNull();
});

it('keeps the selection and reports organization errors', async () => {
  mocks.list.mockResolvedValue([{ id: '1', folder: 'old', filename: 'one.jpg',
    image_path: 'r2:products/user/one', image_url: 'https://example.test/one.webp' }]);
  mocks.organize.mockRejectedValueOnce(new Error('Image no longer exists'));
  render(<AdminImageLibrary />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open folder old' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select one.jpg for organization' }));
  fireEvent.change(screen.getByLabelText('Organize into folder'), { target: { value: 'flowers' } });
  fireEvent.click(screen.getByRole('button', { name: 'Organize selected images' }));
  expect((await screen.findByRole('alert')).textContent).toBe('Image no longer exists');
  expect((screen.getByRole('checkbox', { name: 'Select one.jpg for organization' }) as HTMLInputElement).checked).toBe(true);
});

it('accepts multiple dropped images and rejects unsupported drops', async () => {
  mocks.list.mockResolvedValue([]);
  mocks.upload.mockResolvedValue(undefined);
  const first = new File(['a'], 'a.jpg', { type: 'image/jpeg' });
  const second = new File(['b'], 'b.png', { type: 'image/png' });
  render(<AdminImageLibrary />);
  fireEvent.change(screen.getByLabelText('R2 folder'), { target: { value: 'flowers' } });
  const dropZone = screen.getByLabelText('Drop images to upload');
  fireEvent.drop(dropZone, { dataTransfer: { files: [first, second] } });
  expect(screen.getByText('Selected: a.jpg, b.png')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Upload 2 images' }));
  expect(await screen.findByText('2 images uploaded.')).toBeTruthy();
  expect(mocks.upload).toHaveBeenNthCalledWith(1, 'flowers', first);
  expect(mocks.upload).toHaveBeenNthCalledWith(2, 'flowers', second);
  fireEvent.drop(dropZone, { dataTransfer: { files: [new File(['x'], 'bad.pdf', { type: 'application/pdf' })] } });
  expect((await screen.findByRole('alert')).textContent).toContain('JPG, PNG or WebP');
});

it('accepts one dropped video and rejects multiple files or folders', () => {
  mocks.list.mockResolvedValue([]);
  const first = new File(['video'], 'making.mp4', { type: 'video/mp4' });
  const second = new File(['video'], 'other.mp4', { type: 'video/mp4' });
  render(<AdminImageLibrary />);
  const dropZone = screen.getByLabelText('Drop video to upload');
  fireEvent.drop(dropZone, { dataTransfer: { files: [first] } });
  expect(videos.validate).toHaveBeenCalledWith(first);
  expect(screen.getByText('Selected: making.mp4')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Upload video' })).toHaveProperty('disabled', false);
  fireEvent.drop(dropZone, { dataTransfer: { files: [first, second] } });
  expect(screen.getByText('Choose one MP4 video at a time.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Upload video' })).toHaveProperty('disabled', true);
  fireEvent.drop(dropZone, { dataTransfer: { files: [] } });
  expect(screen.getByText('Drop a video file rather than a folder.')).toBeTruthy();
});

it('validates dropped documents and rejects invalid files and folders', () => {
  mocks.list.mockResolvedValue([]);
  const first = new File(['pdf'], 'guide.pdf', { type: 'application/pdf' });
  const second = new File(['doc'], 'notes.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  render(<AdminImageLibrary />);
  const dropZone = screen.getByLabelText('Drop documents to upload');
  fireEvent.drop(dropZone, { dataTransfer: { files: [first, second] } });
  expect(docs.validate).toHaveBeenCalledWith(first, 0, [first, second]);
  expect(docs.validate).toHaveBeenCalledWith(second, 1, [first, second]);
  expect(screen.getByText('Selected: guide.pdf, notes.docx')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Upload 2 documents' })).toHaveProperty('disabled', false);
  docs.validate.mockImplementationOnce(() => { throw new Error('Unsupported document'); });
  fireEvent.drop(dropZone, { dataTransfer: { files: [first] } });
  expect(screen.getByText('Unsupported document')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Upload documents' })).toHaveProperty('disabled', true);
  fireEvent.drop(dropZone, { dataTransfer: { files: [] } });
  expect(screen.getByText('Drop document files rather than folders.')).toBeTruthy();
});

it('uses a browser-compatible pattern for nested folder paths', () => {
  mocks.list.mockResolvedValue([]);
  render(<AdminImageLibrary />);
  const field = screen.getByLabelText('R2 folder') as HTMLInputElement;
  const pattern = new RegExp(`^(?:${field.pattern})$`, 'v');
  expect(pattern.test('flowers/red-roses')).toBe(true);
  expect(pattern.test('flowers/../private')).toBe(false);
});

it('reports partial upload failure and refreshes the library', async () => {
  mocks.list.mockResolvedValue([]);
  mocks.upload.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Storage unavailable'));
  render(<AdminImageLibrary />);
  fireEvent.change(screen.getByLabelText('R2 folder'), { target: { value: 'flowers' } });
  fireEvent.change(screen.getByLabelText('Images'), { target: { files: [
    new File(['a'], 'a.jpg', { type: 'image/jpeg' }), new File(['b'], 'b.jpg', { type: 'image/jpeg' }),
  ] } });
  fireEvent.click(screen.getByRole('button', { name: 'Upload 2 images' }));
  expect((await screen.findByRole('alert')).textContent).toContain('1 image uploaded before the error');
  expect(screen.getByRole('alert').textContent).toContain('Storage unavailable');
  await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2));
});

it('uploads several selected images into the same folder', async () => {
  mocks.list.mockResolvedValue([]);
  mocks.upload.mockResolvedValue(undefined);
  const first = new File(['a'], 'a.jpg', { type: 'image/jpeg' });
  const second = new File(['b'], 'b.png', { type: 'image/png' });
  render(<AdminImageLibrary />);
  fireEvent.change(screen.getByLabelText('R2 folder'), { target: { value: 'flowers' } });
  fireEvent.change(screen.getByLabelText('Images'), { target: { files: [first, second] } });
  fireEvent.click(screen.getByRole('button', { name: 'Upload 2 images' }));
  expect(await screen.findByText('2 images uploaded.')).toBeTruthy();
  expect(mocks.upload).toHaveBeenNthCalledWith(1, 'flowers', first);
  expect(mocks.upload).toHaveBeenNthCalledWith(2, 'flowers', second);
});
