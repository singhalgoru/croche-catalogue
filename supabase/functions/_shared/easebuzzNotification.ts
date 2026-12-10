import { validEasebuzzReverseHash } from './easebuzz.ts';
import { readSandboxWebhook } from './sandboxWebhook.ts';

export async function readEasebuzzNotification(
  request: Request, merchantKey: string, salt: string,
): Promise<Record<string, string> | null> {
  const contentType = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
  if (contentType !== 'application/x-www-form-urlencoded') return null;
  const raw = await readSandboxWebhook(request);
  if (raw === null) return null;
  const params = new URLSearchParams(raw);
  const fields: Record<string, string> = Object.create(null);
  for (const [key, value] of params) {
    if (Object.hasOwn(fields, key)) return null;
    fields[key] = value;
  }
  if (fields.key !== merchantKey || !fields.status || !fields.txnid || !fields.amount
    || !fields.productinfo || !fields.firstname || !fields.email || !fields.hash
    || !validEasebuzzReverseHash(fields, fields.hash, salt)) return null;
  return fields;
}

export function easebuzzAmountMatches(amount: number, amountPaise: number): boolean {
  return Number.isSafeInteger(amountPaise) && amountPaise >= 100 && amountPaise <= 100000000
    && Number.isFinite(amount) && amount.toFixed(2) === (amountPaise / 100).toFixed(2);
}
