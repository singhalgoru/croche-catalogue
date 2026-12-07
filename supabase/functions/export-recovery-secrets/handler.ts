export type SecretEntry = { source: 'edge' | 'vault'; id: string; name: string; description: string; value: string };
export type Identity = { id: string; email: string };

export interface ExportServices {
  enabled: boolean;
  recipient: string;
  authenticate: (authorization: string) => Promise<Identity | null>;
  authorize: (authorization: string, id: string) => Promise<boolean>;
  verifyPassword: (identity: Identity, password: string, captchaToken?: string) => Promise<boolean>;
  readSecrets: () => Promise<SecretEntry[]>;
  encrypt: (recipient: string, plaintext: string) => Promise<Uint8Array>;
  audit: (identity: Identity, count: number) => Promise<void>;
}

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};
const json = (error: string, status: number) =>
  new Response(JSON.stringify({ error }), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

export function toCsv(entries: SecretEntry[]): string {
  const cell = (value: string) => `"${value.replaceAll('"', '""')}"`;
  return ['"source","id","name","description","value"', ...entries.map(entry =>
    [entry.source, entry.id, entry.name, entry.description, entry.value].map(cell).join(','))].join('\r\n') + '\r\n';
}

export async function handleExport(request: Request, services: ExportServices): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (request.method !== 'POST') return json('Method not allowed.', 405);
  if (!services.enabled || !services.recipient) return json('Recovery export is not enabled.', 503);
  const authorization = request.headers.get('authorization');
  if (!authorization) return json('Sign in as the owner first.', 401);
  try {
    const identity = await services.authenticate(authorization);
    if (!identity) return json('A verified owner session is required.', 401);
    if (!await services.authorize(authorization, identity.id)) return json('Owner access and recent authenticator verification are required.', 403);
    const text = await request.text();
    if (text.length > 4096) return json('Invalid request.', 400);
    let body: unknown;
    try { body = JSON.parse(text); } catch { return json('Invalid request.', 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body) || !('currentPassword' in body)
      || typeof body.currentPassword !== 'string' || !body.currentPassword || body.currentPassword.length > 128
      || ('captchaToken' in body && typeof body.captchaToken !== 'string')) return json('Invalid request.', 400);
    if (!await services.verifyPassword(identity, body.currentPassword,
      'captchaToken' in body && typeof body.captchaToken === 'string' ? body.captchaToken : undefined)) {
      return json('Unable to verify your current password.', 401);
    }
    if (!await services.authorize(authorization, identity.id)) return json('Owner verification expired. Sign in again.', 403);
    const entries = await services.readSecrets();
    const csv = toCsv(entries);
    if (new TextEncoder().encode(csv).length > 5 * 1024 * 1024) return json('Recovery export exceeds the size limit.', 413);
    const ciphertext = await services.encrypt(services.recipient, csv);
    if (!await services.authorize(authorization, identity.id)) return json('Owner verification expired. Sign in again.', 403);
    await services.audit(identity, entries.length);
    return new Response(new Uint8Array(ciphertext), {
      headers: { ...cors, 'Content-Type': 'application/octet-stream',
        'Content-Disposition': 'attachment; filename="supabase-recovery.csv.age"' },
    });
  } catch {
    console.error('Recovery export failed; no data was returned.');
    return json('Recovery export failed. Check the private operations guide and retry.', 500);
  }
}
