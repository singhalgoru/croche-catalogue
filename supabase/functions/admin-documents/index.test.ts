// @vitest-environment node
import JSZip from 'jszip';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), rpc: vi.fn(), from: vi.fn(), fetch: vi.fn() }));
vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({
  createClient: () => ({ auth: { getUser: mocks.getUser }, rpc: mocks.rpc, from: mocks.from }),
}));
vi.mock('https://esm.sh/aws4fetch@1.0.20', () => ({
  AwsClient: class { fetch = mocks.fetch; },
}));

let handler: (request: Request) => Promise<Response>;
const admin = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const id = '11111111-1111-4111-8111-111111111111';
const docx = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
let env: Record<string, string>;
beforeAll(async () => {
  vi.stubGlobal('Deno', { env: { get: (name: string) => env[name] }, serve: (fn: typeof handler) => { handler = fn; } });
  await import('./index');
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  vi.clearAllMocks();
  env = { SUPABASE_URL: 'https://example.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service',
    R2_ACCOUNT_ID: 'account', R2_ACCESS_KEY_ID: 'key', R2_SECRET_ACCESS_KEY: 'secret',
    R2_BUCKET: 'public', R2_ORIGINALS_BUCKET: 'private' };
  mocks.getUser.mockResolvedValue({ data: { user: { id: admin } } });
  mocks.rpc.mockResolvedValue({ data: true });
  const query = { eq: () => query,
    maybeSingle: async () => ({ data: { object_key: 'private-library/documents/roses/file.pdf', size_bytes: 5 } }) };
  mocks.from.mockReturnValue({ insert: async () => ({ error: null }), select: () => query });
  mocks.fetch.mockImplementation(async (_url: string, options: { method?: string }) =>
    options.method === 'PUT' ? new Response(null, { status: 200 })
      : new Response('12345', { headers: { 'Content-Length': '5' } }));
});
function upload(file: File, folder = 'flowers/roses', auth = true) {
  const form = new FormData();
  form.append('file', file);
  form.append('folder', folder);
  return new Request('https://example.test', { method: 'POST', headers: auth ? { Authorization: 'Bearer fixture' } : {}, body: form });
}
function download(assetId = id) {
  return new Request('https://example.test', { method: 'POST',
    headers: { Authorization: 'Bearer fixture', 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'download', id: assetId }) });
}

it('denies unauthenticated, non-admin and misconfigured private storage before touching R2', async () => {
  const file = new File(['%PDF-1.7'], 'rose.pdf', { type: 'application/pdf' });
  expect((await handler(upload(file, 'roses', false))).status).toBe(401);
  mocks.rpc.mockResolvedValueOnce({ data: false });
  expect((await handler(upload(file))).status).toBe(403);
  env.R2_VIDEO_BUCKET = 'private';
  expect((await handler(upload(file))).status).toBe(503);
  expect(mocks.fetch).not.toHaveBeenCalled();
});

it('stores PDFs in a private folder and registers their metadata', async () => {
  const insert = vi.fn().mockResolvedValue({ error: null });
  mocks.from.mockReturnValue({ insert });
  const response = await handler(upload(new File(['%PDF-1.7'], 'rose.pdf', { type: 'application/pdf' })));
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.uploaded).toBe(true);
  expect(mocks.fetch).toHaveBeenCalledWith(
    `https://account.r2.cloudflarestorage.com/private/private-library/documents/flowers/roses/${admin}/${body.id}.pdf`,
    expect.objectContaining({ method: 'PUT', headers: expect.objectContaining({ 'Cache-Control': 'private, no-store' }) }),
  );
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({ id: body.id, size_bytes: 8, media_type: 'application/pdf' }));
});

it('accepts a structurally identified DOCX and rejects other ZIP files', async () => {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<Types/>');
  zip.file('word/document.xml', '<document/>');
  const bytes = await zip.generateAsync({ type: 'uint8array' });
  expect((await handler(upload(new File([bytes], 'pattern.docx', { type: docx })))).status).toBe(200);
  const other = new JSZip();
  other.file('text.txt', 'not a document');
  const wrong = await other.generateAsync({ type: 'uint8array' });
  expect((await handler(upload(new File([wrong], 'pattern.docx', { type: docx })))).status).toBe(400);
});

it('rejects invalid folders, mismatched contents, and oversized documents before upload', async () => {
  const good = new File(['%PDF-1.7'], 'rose.pdf', { type: 'application/pdf' });
  expect((await handler(upload(good, '../private'))).status).toBe(400);
  expect((await handler(upload(new File(['not a PDF'], 'rose.pdf', { type: 'application/pdf' })))).status).toBe(400);
  expect((await handler(upload(new File(['%PDF-1.7'], 'rose.pdf', { type: 'image/png' })))).status).toBe(400);
  expect((await handler(upload(new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'big.pdf', { type: 'application/pdf' })))).status).toBe(400);
  expect(mocks.fetch).not.toHaveBeenCalled();
});

it('accepts a document at the exact 10 MiB limit', async () => {
  const bytes = new Uint8Array(10 * 1024 * 1024);
  bytes.set(new TextEncoder().encode('%PDF-1.7'));
  const response = await handler(upload(new File([bytes], 'large.pdf', { type: 'application/pdf' })));
  expect(response.status).toBe(200);
  expect(mocks.fetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
    method: 'PUT', body: expect.objectContaining({ byteLength: 10 * 1024 * 1024 }),
  }));
});

it('retains a private object and reports its ID if database registration fails', async () => {
  mocks.from.mockReturnValue({ insert: async () => ({ error: { message: 'unavailable' } }) });
  const response = await handler(upload(new File(['%PDF-1.7'], 'rose.pdf', { type: 'application/pdf' })));
  expect(response.status).toBe(502);
  expect((await response.json()).error).toMatch(/private file was retained.*ID/);
  expect(mocks.fetch.mock.calls.every(([, options]) => options.method !== 'DELETE')).toBe(true);
});

it('serves only an authorized document as a private download and rejects missing or mismatched objects', async () => {
  const result = await handler(download());
  expect(result.status).toBe(200);
  expect(result.headers.get('content-disposition')).toBe('attachment');
  expect(result.headers.get('cache-control')).toBe('private, no-store');
  expect(await result.text()).toBe('12345');
  expect((await handler(download('../invalid'))).status).toBe(400);
  mocks.fetch.mockResolvedValueOnce(new Response('123', { headers: { 'Content-Length': '3' } }));
  expect((await handler(download())).status).toBe(502);
  const missing = { eq: () => missing, maybeSingle: async () => ({ data: null }) };
  mocks.from.mockReturnValue({ select: () => missing });
  expect((await handler(download())).status).toBe(404);
});

it('tombstones, deletes, and verifies a private document before confirming deletion', async () => {
  mocks.rpc.mockImplementation(async (name: string) => name === 'begin_admin_document_delete'
    ? { data: [{ object_key: 'private-library/documents/roses/file.pdf' }] } : { data: true });
  mocks.fetch.mockImplementation(async (_url: string, options: { method: string }) =>
    new Response(null, { status: options.method === 'HEAD' ? 404 : 204 }));
  const response = await handler(new Request('https://example.test', { method: 'POST',
    headers: { Authorization: 'Bearer fixture', 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'delete', id }) }));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ deleted: true });
  expect(mocks.fetch.mock.calls.map(([, options]) => options.method)).toEqual(['DELETE', 'HEAD']);
  expect(mocks.rpc).toHaveBeenLastCalledWith('finish_admin_document_delete', { p_id: id });
});

it('keeps deletion pending if R2 deletion cannot be verified', async () => {
  mocks.rpc.mockImplementation(async (name: string) => name === 'begin_admin_document_delete'
    ? { data: [{ object_key: 'private-library/documents/roses/file.pdf' }] } : { data: true });
  mocks.fetch.mockResolvedValue(new Response(null, { status: 200 }));
  const response = await handler(new Request('https://example.test', { method: 'POST',
    headers: { Authorization: 'Bearer fixture', 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'delete', id }) }));
  expect(response.status).toBe(502);
  expect(mocks.rpc.mock.calls.some(([name]) => name === 'finish_admin_document_delete')).toBe(false);
});
