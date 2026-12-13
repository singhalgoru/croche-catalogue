import { loadSupabase } from '../lib/supabaseConfig';
import { getImageStorageErrorMessage } from './r2ImageStorage';
import { isValidAssetFolder } from './adminImageAssets';

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const PDF_TYPE = 'application/pdf';
export const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export interface AdminDocumentAsset {
  id: string;
  folder: string;
  filename: string;
  media_type: typeof PDF_TYPE | typeof DOCX_TYPE;
  size_bytes: number;
  status: 'available' | 'deleting';
}

async function client() {
  const db = await loadSupabase();
  if (!db) throw new Error('Supabase is not configured.');
  return db;
}

export async function listAdminDocuments(): Promise<AdminDocumentAsset[]> {
  const db = await client();
  const documents: AdminDocumentAsset[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await db.from('admin_document_assets')
      .select('id,folder,filename,media_type,size_bytes,status').neq('status', 'deleted')
      .order('created_at', { ascending: false }).order('id').range(offset, offset + 499);
    if (error) throw new Error(`Unable to load private documents: ${error.message}`);
    if (!Array.isArray(data) || data.some(item => !item || typeof item.id !== 'string'
      || typeof item.folder !== 'string' || !isValidAssetFolder(item.folder)
      || typeof item.filename !== 'string' || !item.filename
      || ![PDF_TYPE, DOCX_TYPE].includes(item.media_type)
      || !['available', 'deleting'].includes(item.status)
      || !Number.isSafeInteger(item.size_bytes) || item.size_bytes < 1 || item.size_bytes > MAX_DOCUMENT_BYTES)) {
      throw new Error('Private documents returned an invalid response.');
    }
    documents.push(...data);
    if (data.length < 500) return documents;
  }
}

export async function deleteAdminDocument(id: string): Promise<void> {
  const { data, error } = await (await client()).functions.invoke('admin-documents', {
    body: { action: 'delete', id },
  });
  if (error) throw new Error(await getImageStorageErrorMessage(error));
  if (data?.deleted !== true) throw new Error('Document deletion was not confirmed. Refresh the library before retrying.');
}

export function validateDocument(file: File) {
  const valid = /\.pdf$/i.test(file.name) && [PDF_TYPE, '', 'application/octet-stream'].includes(file.type)
    || /\.docx$/i.test(file.name) && [DOCX_TYPE, '', 'application/octet-stream'].includes(file.type);
  if (!valid || !file.name.trim() || file.name.length > 255
    || [...file.name].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
    || file.size < 1 || file.size > MAX_DOCUMENT_BYTES) {
    throw new Error('Choose a non-empty PDF or DOCX up to 10 MB with a filename of at most 255 characters.');
  }
}

export async function uploadAdminDocument(folder: string, file: File): Promise<void> {
  if (!isValidAssetFolder(folder)) throw new Error('Enter a valid folder name.');
  validateDocument(file);
  const body = new FormData();
  body.append('folder', folder);
  body.append('file', file);
  const { data, error } = await (await client()).functions.invoke('admin-documents', { body });
  if (error) throw new Error(await getImageStorageErrorMessage(error));
  if (data?.uploaded !== true || typeof data.id !== 'string') throw new Error('Document upload was not confirmed. Check the library before retrying.');
}

export async function downloadAdminDocument(asset: AdminDocumentAsset): Promise<void> {
  const { data, error } = await (await client()).functions.invoke('admin-documents', {
    body: { action: 'download', id: asset.id },
  });
  if (error) throw new Error(await getImageStorageErrorMessage(error));
  if (!(data instanceof Blob) || data.size !== asset.size_bytes) throw new Error('Private document download was incomplete.');
  const url = URL.createObjectURL(data);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = asset.filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
