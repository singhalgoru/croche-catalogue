import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { AwsClient } from 'https://esm.sh/aws4fetch@1.0.20';
import { getAssetSizes } from './asset-sizes.ts';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const SIZE_FIELDS = ['w160', 'w480', 'w960'] as const;
const MAX_FILE_BYTES = 6 * 1024 * 1024;
const MAX_DELETE_PATHS = 50;
const IMAGE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIBRARY_FOLDER = /^[a-z0-9][a-z0-9_-]{0,59}(\/[a-z0-9][a-z0-9_-]{0,59})*$/;
const R2_PATH = /^r2:(products\/(?:[A-Za-z0-9_-]+\/)+[A-Za-z0-9._-]+)$/;
// Every upload uses a fresh random key and is never overwritten.
const IMMUTABLE_CACHE = 'public, max-age=31536000, immutable';

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });

const getR2Config = () => {
  const accountId = Deno.env.get('R2_ACCOUNT_ID') || Deno.env.get('CLOUDFLARE_ACCOUNT_ID');
  const accessKeyId = Deno.env.get('R2_ACCESS_KEY_ID');
  const secretAccessKey = Deno.env.get('R2_SECRET_ACCESS_KEY');
  const bucket = Deno.env.get('R2_BUCKET');
  const publicUrl = Deno.env.get('R2_PUBLIC_URL')?.replace(/\/+$/, '');
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket || !publicUrl) return null;
  return {
    client: new AwsClient({ accessKeyId, secretAccessKey, service: 's3', region: 'auto' }),
    endpoint: `https://${accountId}.r2.cloudflarestorage.com/${bucket}`,
    publicUrl,
  };
};

type R2Config = NonNullable<ReturnType<typeof getR2Config>>;

const objectKeys = (base: string) => [
  `${base}.webp`,
  ...SIZE_FIELDS.map((field) => `${base}-${field}.webp`),
];

const putObject = async (r2: R2Config, key: string, file: File) => {
  const response = await r2.client.fetch(`${r2.endpoint}/${key}`, {
    method: 'PUT',
    body: new Uint8Array(await file.arrayBuffer()),
    headers: { 'Content-Type': 'image/webp', 'Cache-Control': IMMUTABLE_CACHE },
  });
  if (!response.ok) {
    throw new Error(`R2 upload failed with status ${response.status}: ${await response.text()}`);
  }
};

const deleteObjects = async (r2: R2Config, keys: string[]) => {
  const results = await Promise.all(
    keys.map((key) => r2.client.fetch(`${r2.endpoint}/${key}`, { method: 'DELETE' })),
  );
  const failed = results.find((response) => !response.ok && response.status !== 404);
  if (failed) throw new Error(`R2 delete failed with status ${failed.status}.`);
};

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }
  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  const authorization = request.headers.get('Authorization');
  if (!authorization) {
    return jsonResponse({ error: 'Authentication is required.' }, 401);
  }

  const r2 = getR2Config();
  if (!r2) {
    return jsonResponse({ error: 'R2 image storage is not configured.' }, 501);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!supabaseUrl || !supabaseAnonKey) {
    return jsonResponse({ error: 'Supabase function environment is incomplete.' }, 500);
  }

  const authClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  });
  const { data: userData, error: userError } = await authClient.auth.getUser();
  if (userError || !userData.user) {
    return jsonResponse({ error: 'Authentication is required.' }, 401);
  }
  const { data: isAdmin, error: adminError } = await authClient.rpc('is_catalogue_admin');
  if (adminError) {
    return jsonResponse({ error: `Unable to verify admin access: ${adminError.message}` }, 500);
  }
  if (!isAdmin) {
    return jsonResponse({ error: 'This account is not authorized to manage the catalogue.' }, 403);
  }

  const contentType = request.headers.get('Content-Type') ?? '';

  if (contentType.includes('application/json')) {
    let payload: { action?: unknown; paths?: unknown; id?: unknown };
    try {
      payload = await request.json();
    } catch {
      return jsonResponse({ error: 'The request body must be valid JSON.' }, 400);
    }
    if (payload.action === 'delete-library') {
      if (typeof payload.id !== 'string' || !IMAGE_ID.test(payload.id)) {
        return jsonResponse({ error: 'Invalid library image ID.' }, 400);
      }
      const privateBucket = Deno.env.get('R2_ORIGINALS_BUCKET');
      const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
      if (!privateBucket || privateBucket === Deno.env.get('R2_BUCKET')
        || privateBucket === Deno.env.get('R2_VIDEO_BUCKET') || !serviceKey) {
        return jsonResponse({ error: 'Private image storage is not configured.' }, 503);
      }
      const { data: rows, error } = await authClient.rpc('begin_admin_image_delete', { p_id: payload.id });
      if (error || !Array.isArray(rows) || rows.length !== 1) {
        return jsonResponse({ error: error?.message || 'Image deletion was not reserved.' }, 409);
      }
      const asset = rows[0];
      const match = typeof asset.image_path === 'string' ? R2_PATH.exec(asset.image_path) : null;
      if (!match || asset.id !== payload.id || typeof asset.uploaded_by !== 'string'
        || !IMAGE_ID.test(asset.uploaded_by)
        || !match[1].endsWith(`/${asset.uploaded_by}/${asset.id}`)) {
        return jsonResponse({ error: 'Stored image details are invalid; deletion was stopped.' }, 500);
      }
      const privateEndpoint = r2.endpoint.slice(0, r2.endpoint.lastIndexOf('/') + 1) + privateBucket;
      const objects = [
        ...objectKeys(match[1]).map(key => `${r2.endpoint}/${key}`),
        ...['webp', 'jpg', 'png'].map(ext => `${privateEndpoint}/${asset.uploaded_by}/${asset.id}/original.${ext}`),
      ];
      try {
        for (const url of objects) {
          const deletion = await r2.client.fetch(url, { method: 'DELETE', signal: AbortSignal.timeout(30_000) });
          if (!deletion.ok && !(deletion.status === 404 && /<Code>NoSuchKey<\/Code>/.test(await deletion.text()))) {
            throw new Error(`Image deletion failed (HTTP ${deletion.status}). Retry deletion.`);
          }
          const check = await r2.client.fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(30_000) });
          if (check.status !== 404) throw new Error(`Image deletion could not be verified (HTTP ${check.status}). Retry deletion.`);
        }
        const service = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
        const { data: finished, error: finishError } = await service.rpc('finish_admin_image_delete', { p_id: asset.id });
        if (finishError || finished !== true) throw new Error('Deletion could not be confirmed. Refresh and retry if needed.');
        return jsonResponse({ deleted: true });
      } catch (reason) {
        return jsonResponse({ error: reason instanceof Error ? reason.message : 'Image deletion failed. Retry deletion.' }, 502);
      }
    }
    if (payload.action === 'asset-sizes') {
      if (!Array.isArray(payload.paths) || payload.paths.length > 10000
        || payload.paths.some(path => typeof path !== 'string' || path.length > 500)
        || new Set(payload.paths).size !== payload.paths.length) {
        return jsonResponse({ error: 'Provide up to 10,000 distinct image paths.' }, 400);
      }
      const bucket = Deno.env.get('R2_ORIGINALS_BUCKET');
      if (!bucket || bucket === Deno.env.get('R2_BUCKET')) {
        return jsonResponse({ error: 'A separate private R2 originals bucket is required.' }, 503);
      }
      const privateEndpoint = r2.endpoint.slice(0, r2.endpoint.lastIndexOf('/') + 1) + bucket;
      try {
        return jsonResponse({ sizes: await getAssetSizes(r2.client, r2.endpoint, privateEndpoint, payload.paths) });
      } catch (error) {
        return jsonResponse({ error: error instanceof Error ? error.message : 'Unable to calculate image storage.' }, 502);
      }
    }
    if ((payload.action !== 'delete' && payload.action !== 'cleanup-product') || !Array.isArray(payload.paths)) {
      return jsonResponse({ error: 'Unsupported image storage action.' }, 400);
    }
    if (payload.paths.length > MAX_DELETE_PATHS) {
      return jsonResponse({ error: `Delete at most ${MAX_DELETE_PATHS} images at once.` }, 400);
    }

    const bases: string[] = [];
    for (const path of payload.paths) {
      const match = typeof path === 'string' ? R2_PATH.exec(path) : null;
      if (!match) return jsonResponse({ error: 'Invalid image path.' }, 400);
      bases.push(match[1]);
    }

    let deletable = bases;
    let retained = 0;
    if (bases.length > 0) {
      const { data: assets, error: assetError } = await authClient.from('admin_image_assets')
        .select('image_path').in('image_path', bases.map(base => `r2:${base}`));
      if (assetError) {
        return jsonResponse({ error: `Unable to check media library references: ${assetError.message}` }, 500);
      }
      if (!Array.isArray(assets) || assets.some(asset => typeof asset.image_path !== 'string')) {
        return jsonResponse({ error: 'Unable to confirm media library references.' }, 500);
      }
      if (assets.length && payload.action === 'delete') {
        return jsonResponse({ error: 'Media library images cannot be deleted through product cleanup.' }, 409);
      }
      const libraryPaths = new Set(assets.map(asset => asset.image_path));
      deletable = bases.filter(base => !libraryPaths.has(`r2:${base}`));
      retained = bases.length - deletable.length;
    }
    if (deletable.length > 0) {
      const { data: references, error: referenceError } = await authClient.from('categories')
        .select('name').in('cover_image_url', deletable.map(base => `${r2.publicUrl}/${base}.webp`));
      if (referenceError) {
        return jsonResponse({ error: `Unable to check seasonal cover references: ${referenceError.message}` }, 500);
      }
      if (references?.length) {
        return jsonResponse({ error: 'An image is still used as a seasonal collection cover. Save its replacement or removal before deleting it.' }, 409);
      }
    }

    try {
      await deleteObjects(r2, deletable.flatMap(objectKeys));
    } catch (error) {
      return jsonResponse({ error: error instanceof Error ? error.message : 'R2 delete failed.' }, 502);
    }
    return jsonResponse(payload.action === 'cleanup-product'
      ? { deleted: deletable.length, retained }
      : { deleted: deletable.length });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonResponse({ error: 'Upload the image as multipart form data.' }, 400);
  }

  const files = new Map<string, File>();
  const originalsBucket = Deno.env.get('R2_ORIGINALS_BUCKET');
  if (!originalsBucket || originalsBucket === Deno.env.get('R2_BUCKET')) {
    return jsonResponse({ error: 'A separate private R2 originals bucket is required.' }, 503);
  }
  const originalsEndpoint = r2.endpoint.slice(0, r2.endpoint.lastIndexOf('/') + 1) + originalsBucket;
  if (form.get('action') === 'archive-original') {
    const id = form.get('imageId');
    const original = form.get('original');
    if (typeof id !== 'string' || !IMAGE_ID.test(id) ||
      !(original instanceof File) || original.type !== 'image/webp' ||
      !original.size || original.size > MAX_FILE_BYTES) {
      return jsonResponse({ error: 'A valid image identifier and processed unwatermarked WebP up to 6 MB are required.' }, 400);
    }
    const key = `${userData.user.id}/${id}/original.webp`;
    try {
      const response = await r2.client.fetch(`${originalsEndpoint}/${key}`, {
        method: 'PUT', body: new Uint8Array(await original.arrayBuffer()),
        headers: { 'Content-Type': original.type, 'Cache-Control': 'private, no-store', 'If-None-Match': '*' },
      });
      if (!response.ok) throw new Error(`Private R2 archive failed with status ${response.status}.`);
    } catch (error) {
      return jsonResponse({ error: error instanceof Error ? error.message : 'Private archive failed.' }, 502);
    }
    return jsonResponse({ imageId: id });
  }
  for (const field of ['full', ...SIZE_FIELDS]) {
    const value = form.get(field);
    if (!(value instanceof File) || value.size === 0 || value.size > MAX_FILE_BYTES) {
      return jsonResponse({ error: `A WebP image smaller than 6 MB is required for "${field}".` }, 400);
    }
    if (value.type !== 'image/webp') {
      return jsonResponse({ error: 'Only WebP images can be stored.' }, 400);
    }
    files.set(field, value);
  }

  const imageId = form.get('imageId');
  if (typeof imageId !== 'string' || !IMAGE_ID.test(imageId)) {
    return jsonResponse({ error: 'Invalid image identifier.' }, 400);
  }
  const folder = form.get('libraryFolder');
  const filename = form.get('libraryFilename');
  const isLibrary = folder !== null || filename !== null;
  if (isLibrary && (typeof folder !== 'string' || folder.length > 240 || !LIBRARY_FOLDER.test(folder)
    || typeof filename !== 'string' || filename.trim() !== filename || !filename
    || filename.length > 255)) {
    return jsonResponse({ error: 'A valid library folder and filename are required.' }, 400);
  }
  const serviceKey = isLibrary ? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') : null;
  if (isLibrary && !serviceKey) {
    return jsonResponse({ error: 'Media library storage is not configured.' }, 503);
  }
  const base = `products/${isLibrary ? `${folder}/${userData.user.id}` : userData.user.id}/${imageId}`;
  if (imageId) {
    const checks = await Promise.all(['jpg', 'png', 'webp'].map((extension) =>
      r2.client.fetch(`${originalsEndpoint}/${userData.user.id}/${imageId}/original.${extension}`, { method: 'HEAD' })));
    if (checks.some((response) => !response.ok && response.status !== 404)) {
      return jsonResponse({ error: 'Unable to verify the private R2 original.' }, 502);
    }
    if (!checks.some((response) => response.ok)) {
      return jsonResponse({ error: 'Save the private image original before publishing.' }, 400);
    }
    const existing = await r2.client.fetch(`${r2.endpoint}/${base}.webp`, { method: 'HEAD' });
    if (existing.ok) return jsonResponse({ error: 'This image identifier has already been published.' }, 409);
    if (existing.status !== 404) {
      return jsonResponse({ error: `Unable to check image identifier: R2 status ${existing.status}.` }, 502);
    }
  }
  const uploads: Array<[string, File]> = [
    [`${base}.webp`, files.get('full')!],
    ...SIZE_FIELDS.map((field): [string, File] => [`${base}-${field}.webp`, files.get(field)!]),
  ];

  const results = await Promise.allSettled(uploads.map(([key, file]) => putObject(r2, key, file)));
  const failure = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
  if (failure) {
    try {
      await deleteObjects(r2, objectKeys(base));
    } catch (cleanupError) {
      return jsonResponse({ error: `R2 upload failed and cleanup failed: ${cleanupError instanceof Error ? cleanupError.message : 'Unknown error'}.` }, 502);
    }
    return jsonResponse({ error: failure.reason instanceof Error ? failure.reason.message : 'R2 upload failed.' }, 502);
  }

  if (isLibrary && serviceKey && typeof folder === 'string' && typeof filename === 'string') {
    const service = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    const { error } = await service.from('admin_image_assets').insert({
      id: imageId, folder, filename, image_path: `r2:${base}`,
      image_url: `${r2.publicUrl}/${base}.webp`, uploaded_by: userData.user.id,
    });
    if (error) {
      return jsonResponse({ error: `Unable to confirm media library registration for ${base}: ${error.message}. Check the library before retrying; the uploaded R2 files were retained.` }, 502);
    }
  }

  return jsonResponse({ imagePath: `r2:${base}`, imageUrl: `${r2.publicUrl}/${base}.webp` });
});
