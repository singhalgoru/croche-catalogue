type R2Client = { fetch: (url: string) => Promise<Response> };
type ObjectSizes = Map<string, number>;

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PATH = /^r2:(products\/(?:[A-Za-z0-9_-]+\/)+[A-Za-z0-9._-]+)$/;

const decodeXml = (value: string) => value.replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

async function listSizes(client: R2Client, endpoint: string): Promise<ObjectSizes> {
  const objects: ObjectSizes = new Map();
  const seenTokens = new Set<string>();
  let token: string | null = null;
  let pages = 0;
  do {
    pages += 1;
    if (pages > 100) throw new Error('R2 storage listing exceeds the supported page limit.');
    const query = new URLSearchParams({ 'list-type': '2', 'encoding-type': 'url', 'max-keys': '1000' });
    if (token) query.set('continuation-token', token);
    const response = await client.fetch(`${endpoint}?${query}`);
    if (!response.ok) throw new Error(`R2 storage listing failed with status ${response.status}.`);
    const xml = await response.text();
    const truncated = xml.match(/<IsTruncated>(true|false)<\/IsTruncated>/)?.[1];
    if (!/<ListBucketResult(?:\s[^>]*)?>/.test(xml) || !xml.includes('</ListBucketResult>') || !truncated) {
      throw new Error('R2 storage listing returned an invalid response.');
    }
    const blocks = [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)];
    if (blocks.length !== [...xml.matchAll(/<Contents>/g)].length
      || blocks.length !== [...xml.matchAll(/<\/Contents>/g)].length) {
      throw new Error('R2 storage listing returned invalid object entries.');
    }
    for (const [, block] of blocks) {
      const key = block.match(/<Key>([^<]*)<\/Key>/)?.[1];
      const sizeText = block.match(/<Size>(\d+)<\/Size>/)?.[1];
      const size = Number(sizeText);
      if (!key || !sizeText || !Number.isSafeInteger(size) || size < 0) {
        throw new Error('R2 storage listing returned an invalid object.');
      }
      const decoded = decodeURIComponent(decodeXml(key));
      if (objects.has(decoded)) throw new Error('R2 storage listing returned a duplicate object.');
      objects.set(decoded, size);
    }
    token = truncated === 'true'
      ? decodeXml(xml.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/)?.[1] ?? '') : null;
    if (truncated === 'true' && (!token || seenTokens.has(token))) {
      throw new Error('R2 storage listing returned an invalid continuation token.');
    }
    if (token) seenTokens.add(token);
  } while (token);
  return objects;
}

export async function getAssetSizes(client: R2Client, publicEndpoint: string, privateEndpoint: string, paths: string[]) {
  const [published, originals] = await Promise.all([
    listSizes(client, publicEndpoint),
    listSizes(client, privateEndpoint),
  ]);
  return paths.map(path => {
    const base = PATH.exec(path)?.[1];
    if (!base) return { path, fullBytes: null, publicBytes: 0, originalBytes: 0, originalKey: null, complete: false };
    const keys = [`${base}.webp`, ...['w160', 'w480', 'w960'].map(size => `${base}-${size}.webp`)];
    const publicBytes = keys.reduce((sum, key) => sum + (published.get(key) ?? 0), 0);
    const segments = base.split('/');
    const [owner, id] = segments.slice(-2);
    const originalKey = ID.test(owner) && ID.test(id) ? `${owner}/${id}` : null;
    const originalKeys = originalKey ? ['webp', 'jpg', 'png'].map(ext => `${originalKey}/original.${ext}`) : [];
    const originalBytes = originalKeys.reduce((sum, key) => sum + (originals.get(key) ?? 0), 0);
    return {
      path, fullBytes: published.get(keys[0]) ?? null, publicBytes, originalBytes, originalKey,
      complete: keys.every(key => published.has(key)) && originalKeys.some(key => originals.has(key)),
    };
  });
}
