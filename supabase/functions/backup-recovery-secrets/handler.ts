import { timingSafeEqual } from 'node:crypto';
import { toCsv, type SecretEntry } from '../export-recovery-secrets/handler.ts';

export interface BackupServices {
  enabled: boolean;
  token: string;
  recipient: string;
  readSecrets: () => Promise<SecretEntry[]>;
  encrypt: (recipient: string, plaintext: string) => Promise<Uint8Array>;
  audit: (count: number) => Promise<void>;
}

const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const errorResponse = (status: number) => new Response(null, { status, headers });

export async function handleBackup(request: Request, services: BackupServices): Promise<Response> {
  if (request.method !== 'POST') return errorResponse(405);
  if (!services.enabled || !services.recipient || !/^[0-9a-f]{64}$/.test(services.token)) {
    return errorResponse(503);
  }
  const authorization = request.headers.get('authorization') ?? '';
  const expected = new TextEncoder().encode(`Bearer ${services.token}`);
  const supplied = new TextEncoder().encode(authorization);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return errorResponse(401);
  }
  try {
    const entries = await services.readSecrets();
    const csv = toCsv(entries);
    if (new TextEncoder().encode(csv).length > 5 * 1024 * 1024) return errorResponse(413);
    const ciphertext = await services.encrypt(services.recipient, csv);
    await services.audit(entries.length);
    return new Response(new Uint8Array(ciphertext), {
      headers: { ...headers, 'Content-Type': 'application/octet-stream' },
    });
  } catch {
    console.error('Scheduled recovery export failed; no data was returned.');
    return errorResponse(500);
  }
}
