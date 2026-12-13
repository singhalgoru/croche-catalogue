import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { AwsClient } from 'https://esm.sh/aws4fetch@1.0.20';

const cors = { 'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});
const maxBytes = 10 * 1024 * 1024;
const maxRequest = maxBytes + 128 * 1024;
const folderPattern = /^[a-z0-9][a-z0-9_-]{0,59}(\/[a-z0-9][a-z0-9_-]{0,59})*$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const pdf = 'application/pdf';
const docx = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

async function boundedRequest(request: Request) {
  const declared = request.headers.get('content-length');
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > maxRequest)) {
    throw new Error('Upload exceeds the 10 MB document limit.');
  }
  if (!request.body) throw new Error('Request body is required.');
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxRequest) throw new Error('Upload exceeds the 10 MB document limit.');
      chunks.push(value);
    }
  } finally { await reader.cancel(); }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return new Request(request.url, { method: 'POST', headers: request.headers, body: bytes });
}

// Inspect the ZIP central directory without decompressing untrusted documents.
function isDocx(bytes: Uint8Array) {
  if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 3 || bytes[3] !== 4) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  const min = Math.max(0, bytes.length - 65557);
  while (end >= min && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < min || end + 22 + view.getUint16(end + 20, true) !== bytes.length
    || view.getUint16(end + 4, true) !== 0 || view.getUint16(end + 6, true) !== 0) return false;
  const count = view.getUint16(end + 10, true);
  const size = view.getUint32(end + 12, true);
  let offset = view.getUint32(end + 16, true);
  if (count === 0xffff || offset + size !== end) return false;
  const names = new Set<string>();
  const decoder = new TextDecoder();
  for (let index = 0; index < count; index++) {
    if (offset + 46 > end || view.getUint32(offset, true) !== 0x02014b50) return false;
    const nameLength = view.getUint16(offset + 28, true);
    const entryLength = 46 + nameLength + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
    if (offset + entryLength > end) return false;
    names.add(decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength)));
    offset += entryLength;
  }
  return offset === end && names.has('[Content_Types].xml') && names.has('word/document.xml');
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  const authorization = request.headers.get('Authorization');
  if (!authorization) return json({ error: 'Authentication required.' }, 401);
  const url = Deno.env.get('SUPABASE_URL');
  const anon = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const account = Deno.env.get('R2_ACCOUNT_ID') || Deno.env.get('CLOUDFLARE_ACCOUNT_ID');
  const bucket = Deno.env.get('R2_ORIGINALS_BUCKET');
  const publicBucket = Deno.env.get('R2_BUCKET');
  const videoBucket = Deno.env.get('R2_VIDEO_BUCKET') || publicBucket;
  const accessKeyId = Deno.env.get('R2_ACCESS_KEY_ID');
  const secretAccessKey = Deno.env.get('R2_SECRET_ACCESS_KEY');
  if (!url || !anon || !serviceKey || !account || !bucket || !publicBucket ||
      bucket === publicBucket || bucket === videoBucket || !accessKeyId || !secretAccessKey) {
    return json({ error: 'Private document storage is not configured.' }, 503);
  }
  try {
    const db = createClient(url, anon, { global: { headers: { Authorization: authorization } },
      auth: { persistSession: false } });
    const { data: user, error: userError } = await db.auth.getUser();
    if (userError || !user.user || !uuid.test(user.user.id)) return json({ error: 'Authentication required.' }, 401);
    const { data: admin, error: adminError } = await db.rpc('is_catalogue_admin');
    if (adminError) throw new Error('Unable to verify admin access.');
    if (!admin) return json({ error: 'Admin access required.' }, 403);
    const service = createClient(url, serviceKey, { auth: { persistSession: false } });
    const r2 = new AwsClient({ accessKeyId, secretAccessKey, service: 's3', region: 'auto', retries: 1 });
    const endpoint = `https://${account}.r2.cloudflarestorage.com/${bucket}`;
    const safeRequest = await boundedRequest(request);
    if ((request.headers.get('content-type') || '').startsWith('application/json')) {
      const body = await safeRequest.json();
      if (!['download', 'delete'].includes(body.action) || typeof body.id !== 'string' || !uuid.test(body.id)) {
        return json({ error: 'Invalid document request.' }, 400);
      }
      if (body.action === 'delete') {
        const { data: rows, error } = await db.rpc('begin_admin_document_delete', { p_id: body.id });
        if (error || !Array.isArray(rows) || rows.length !== 1 || typeof rows[0].object_key !== 'string') {
          throw new Error(error?.message || 'Document deletion was not reserved.');
        }
        const objectUrl = `${endpoint}/${rows[0].object_key}`;
        const deletion = await r2.fetch(objectUrl, { method: 'DELETE', signal: AbortSignal.timeout(30_000) });
        if (!deletion.ok && !(deletion.status === 404 && /<Code>NoSuchKey<\/Code>/.test(await deletion.text()))) {
          throw new Error(`Private document deletion failed (HTTP ${deletion.status}). Retry deletion.`);
        }
        const check = await r2.fetch(objectUrl, { method: 'HEAD', signal: AbortSignal.timeout(30_000) });
        if (check.status !== 404) throw new Error(`Private document deletion could not be verified (HTTP ${check.status}). Retry deletion.`);
        const { data: finished, error: finishError } = await service.rpc('finish_admin_document_delete', { p_id: body.id });
        if (finishError || finished !== true) throw new Error('Deletion could not be confirmed. Refresh and retry if needed.');
        return json({ deleted: true });
      }
      const { data: asset, error } = await db.from('admin_document_assets')
        .select('object_key,size_bytes').eq('id', body.id).eq('status', 'available').maybeSingle();
      if (error) throw new Error('Unable to find the document.');
      if (!asset) return json({ error: 'Document not found.' }, 404);
      const response = await r2.fetch(`${endpoint}/${asset.object_key}`, { signal: AbortSignal.timeout(60_000) });
      if (!response.ok || !response.body || Number(response.headers.get('content-length')) !== asset.size_bytes) {
        await response.body?.cancel();
        throw new Error('Private document is unavailable or has an unexpected size.');
      }
      return new Response(response.body, { headers: { ...cors, 'Content-Type': 'application/octet-stream',
        'Content-Disposition': 'attachment', 'Content-Length': String(asset.size_bytes),
        'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' } });
    }
    if (!(request.headers.get('content-type') || '').startsWith('multipart/form-data;')) {
      return json({ error: 'Upload a document as multipart form data.' }, 400);
    }
    const form = await safeRequest.formData();
    const folder = form.get('folder');
    const file = form.get('file');
    if (typeof folder !== 'string' || folder.length > 240 || !folderPattern.test(folder)
      || !(file instanceof File) || !file.name.trim() || file.name.length > 255
      || [...file.name].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
      || file.size < 1 || file.size > maxBytes) {
      return json({ error: 'Choose a PDF or DOCX up to 10 MB and a valid folder.' }, 400);
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const isPdf = /\.pdf$/i.test(file.name) && [pdf, '', 'application/octet-stream'].includes(file.type)
      && new TextDecoder().decode(bytes.subarray(0, 5)) === '%PDF-';
    const isWord = /\.docx$/i.test(file.name) && [docx, '', 'application/octet-stream'].includes(file.type) && isDocx(bytes);
    if (!isPdf && !isWord) return json({ error: 'The file must be a PDF or DOCX matching its declared type.' }, 400);
    const id = crypto.randomUUID();
    const type = isPdf ? pdf : docx;
    const objectKey = `private-library/documents/${folder}/${user.user.id}/${id}.${isPdf ? 'pdf' : 'docx'}`;
    try {
      const response = await r2.fetch(`${endpoint}/${objectKey}`, {
        method: 'PUT', body: bytes, signal: AbortSignal.timeout(60_000),
        headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'private, no-store' },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    } catch {
      throw new Error(`Private document upload could not be confirmed. A private file may have been retained; contact an administrator with ID ${id}.`);
    }
    const { error } = await service.from('admin_document_assets').insert({
      id, folder, filename: file.name.trim(), media_type: type, size_bytes: bytes.length,
      object_key: objectKey, uploaded_by: user.user.id,
    });
    if (error) throw new Error(`Document registration could not be confirmed. The private file was retained; contact an administrator with ID ${id}.`);
    return json({ uploaded: true, id });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Document request failed.' }, 502);
  }
});
