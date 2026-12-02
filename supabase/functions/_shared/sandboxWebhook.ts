import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';

export async function readSandboxWebhook(request: Request): Promise<string | null> {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  let text = '';
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > 65536) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

export function validPhonePeWebhook(auth: string | null, username: string, password: string): boolean {
  if (!auth || !/^[0-9a-f]{64}$/i.test(auth)) return false;
  const expected = createHash('sha256').update(`${username}:${password}`, 'utf8').digest();
  return timingSafeEqual(expected, Buffer.from(auth, 'hex'));
}

export function validCashfreeWebhook(signature: string | null, timestamp: string | null, raw: string, secret: string): boolean {
  if (!signature || !/^[A-Za-z0-9+/]{43}=$/.test(signature) || !timestamp || !/^\d{1,20}$/.test(timestamp)) return false;
  const expected = createHmac('sha256', secret).update(timestamp + raw, 'utf8').digest();
  const supplied = Buffer.from(signature, 'base64');
  return supplied.length === expected.length && timingSafeEqual(expected, supplied);
}

export function webhookJson(body: object, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}
