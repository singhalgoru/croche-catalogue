// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), rpc: vi.fn(), from: vi.fn(), fetch: vi.fn() }));
vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({
  createClient: () => ({ auth: { getUser: mocks.getUser }, rpc: mocks.rpc, from: mocks.from }),
}));
vi.mock('https://esm.sh/aws4fetch@1.0.20', () => ({
  AwsClient: class { fetch = mocks.fetch; },
}));

let handler: (request: Request) => Promise<Response>;
const id = '11111111-1111-4111-8111-111111111111';
const admin = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const env: Record<string, string> = {
  SUPABASE_URL: 'https://example.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service',
  R2_ACCOUNT_ID: 'account', R2_ACCESS_KEY_ID: 'key', R2_SECRET_ACCESS_KEY: 'secret',
  R2_BUCKET: 'public', R2_ORIGINALS_BUCKET: 'private', R2_PUBLIC_URL: 'https://images.example.test',
};
beforeAll(async () => {
  vi.stubGlobal('Deno', { env: { get: (name: string) => env[name] }, serve: (fn: typeof handler) => { handler = fn; } });
  await import('./index');
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  vi.clearAllMocks();
  mocks.getUser.mockResolvedValue({ data: { user: { id: admin } } });
  mocks.rpc.mockResolvedValue({ data: true });
  mocks.from.mockReturnValue({ insert: async () => ({ error: null }),
    select: () => ({ in: async () => ({ data: [], error: null }) }) });
  mocks.fetch.mockImplementation(async (url: string, options: { method: string }) =>
    new Response(null, { status: options.method === 'HEAD' && !url.endsWith('/original.webp') ? 404 : 200 }));
});
function upload(folder: string) {
  const form = new FormData();
  form.append('imageId', id);
  form.append('libraryFolder', folder);
  form.append('libraryFilename', 'flower.jpg');
  for (const field of ['full', 'w160', 'w480', 'w960']) {
    form.append(field, new File(['image'], `${field}.webp`, { type: 'image/webp' }));
  }
  return new Request('https://example.test', { method: 'POST', headers: { Authorization: 'Bearer fixture' }, body: form });
}

it('registers a single library asset after storing all four renditions under its folder', async () => {
  const insert = vi.fn().mockResolvedValue({ error: null });
  mocks.from.mockReturnValue({ insert });
  const response = await handler(upload('flowers/roses'));
  expect(response.status).toBe(200);
  const puts = mocks.fetch.mock.calls.filter(([, options]) => options.method === 'PUT');
  expect(puts).toHaveLength(4);
  expect(puts.map(([url]) => url)).toEqual([
    `https://account.r2.cloudflarestorage.com/public/products/flowers/roses/${admin}/${id}.webp`,
    `https://account.r2.cloudflarestorage.com/public/products/flowers/roses/${admin}/${id}-w160.webp`,
    `https://account.r2.cloudflarestorage.com/public/products/flowers/roses/${admin}/${id}-w480.webp`,
    `https://account.r2.cloudflarestorage.com/public/products/flowers/roses/${admin}/${id}-w960.webp`,
  ]);
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({ id, folder: 'flowers/roses', image_path: `r2:products/flowers/roses/${admin}/${id}` }));
});

it('rejects unsafe folder names before touching R2', async () => {
  expect((await handler(upload('../private'))).status).toBe(400);
  expect(mocks.fetch).not.toHaveBeenCalled();
});

it('retains the objects when registration cannot be confirmed', async () => {
  mocks.from.mockReturnValue({ insert: async () => ({ error: { message: 'database unavailable' } }) });
  const response = await handler(upload('flowers'));
  expect(response.status).toBe(502);
  expect((await response.json()).error).toContain('uploaded R2 files were retained');
  expect(mocks.fetch.mock.calls.some(([, options]) => options.method === 'DELETE')).toBe(false);
});

it('waits for all rendition writes to settle before cleaning up a failed upload', async () => {
  let release: () => void = () => {};
  const pendingWrite = new Promise<Response>(resolve => { release = () => resolve(new Response(null, { status: 200 })); });
  mocks.fetch.mockImplementation(async (url: string, options: { method: string }) => {
    if (options.method === 'HEAD') return new Response(null, { status: url.endsWith('/original.webp') ? 200 : 404 });
    if (options.method === 'PUT' && url.endsWith('-w480.webp')) return pendingWrite;
    if (options.method === 'PUT' && url.endsWith('-w160.webp')) return new Response('failure', { status: 500 });
    return new Response(null, { status: 200 });
  });
  const result = handler(upload('flowers'));
  await vi.waitFor(() => expect(mocks.fetch.mock.calls.some(([url]) => url.endsWith('-w480.webp'))).toBe(true));
  expect(mocks.fetch.mock.calls.some(([, options]) => options.method === 'DELETE')).toBe(false);
  release();
  expect((await result).status).toBe(502);
  expect(mocks.fetch.mock.calls.filter(([, options]) => options.method === 'DELETE')).toHaveLength(4);
});

it('blocks product cleanup from deleting a library asset', async () => {
  mocks.from.mockReturnValue({ select: () => ({ in: async () => ({
    data: [{ image_path: `r2:products/flowers/roses/${admin}/${id}` }], error: null,
  }) }) });
  const response = await handler(new Request('https://example.test', {
    method: 'POST', headers: { Authorization: 'Bearer fixture', 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'delete', paths: [`r2:products/flowers/roses/${admin}/${id}`] }),
  }));
  expect(response.status).toBe(409);
  expect(mocks.fetch).not.toHaveBeenCalled();
});

it('retains shared library assets while cleaning up ordinary product images', async () => {
  const shared = `r2:products/flowers/roses/${admin}/${id}`;
  const ordinary = `r2:products/${admin}/ordinary`;
  mocks.from.mockImplementation((table: string) => ({ select: () => ({ in: async () => ({
    data: table === 'admin_image_assets' ? [{ image_path: shared }] : [], error: null,
  }) }) }));
  const response = await handler(new Request('https://example.test', {
    method: 'POST', headers: { Authorization: 'Bearer fixture', 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'cleanup-product', paths: [shared, ordinary] }),
  }));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ deleted: 1, retained: 1 });
  expect(mocks.fetch.mock.calls.map(([url]) => url)).toEqual([
    `https://account.r2.cloudflarestorage.com/public/products/${admin}/ordinary.webp`,
    `https://account.r2.cloudflarestorage.com/public/products/${admin}/ordinary-w160.webp`,
    `https://account.r2.cloudflarestorage.com/public/products/${admin}/ordinary-w480.webp`,
    `https://account.r2.cloudflarestorage.com/public/products/${admin}/ordinary-w960.webp`,
  ]);
});

it('fails product cleanup closed if the library cannot be checked', async () => {
  mocks.from.mockReturnValue({ select: () => ({ in: async () => ({
    data: null, error: { message: 'Database unavailable' },
  }) }) });
  const response = await handler(new Request('https://example.test', {
    method: 'POST', headers: { Authorization: 'Bearer fixture', 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'cleanup-product', paths: [`r2:products/${admin}/ordinary`] }),
  }));
  expect(response.status).toBe(500);
  expect(mocks.fetch).not.toHaveBeenCalled();
});

it('fails product cleanup closed if the library lookup returns no result', async () => {
  mocks.from.mockReturnValue({ select: () => ({ in: async () => ({ data: null, error: null }) }) });
  const response = await handler(new Request('https://example.test', {
    method: 'POST', headers: { Authorization: 'Bearer fixture', 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'cleanup-product', paths: [`r2:products/${admin}/ordinary`] }),
  }));
  expect(response.status).toBe(500);
  expect(mocks.fetch).not.toHaveBeenCalled();
});

it('rejects non-admin uploads before touching R2', async () => {
  mocks.rpc.mockResolvedValue({ data: false });
  expect((await handler(upload('flowers'))).status).toBe(403);
  expect(mocks.fetch).not.toHaveBeenCalled();
});
