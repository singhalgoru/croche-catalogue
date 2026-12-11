import { decryptCCAvenueResponse, encryptCCAvenueRequest } from './ccavenueCrypto.ts';
export { decryptCCAvenueResponse, encryptCCAvenueRequest } from './ccavenueCrypto.ts';

const apiUrl = 'https://api.ccavenue.com/apis/servlet/DoWebTrans';

export interface CCAvenueLiveCredentials {
  accessCode: string;
  workingKey: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export async function requestCCAvenueOrderStatus(
  credentials: CCAvenueLiveCredentials,
  orderId: string,
): Promise<Record<string, unknown>> {
  if (!/^L[A-Fa-f0-9]{29}$/.test(orderId)) throw new Error('Invalid CCAvenue order number.');
  const body = new URLSearchParams({
    enc_request: encryptCCAvenueRequest(JSON.stringify({ order_no: orderId }), credentials.workingKey),
    access_code: credentials.accessCode,
    command: 'orderStatusTracker',
    request_type: 'JSON',
    response_type: 'JSON',
    version: '1.2',
  });
  const response = await fetch(apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/x-www-form-urlencoded' },
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`CCAvenue status API returned HTTP ${response.status}.`);
  const responseText = await response.text();
  if (responseText.length > 65536) throw new Error('CCAvenue status API response is too large.');
  const wrapper = new URLSearchParams(responseText);
  const statuses = wrapper.getAll('status');
  const encrypted = wrapper.getAll('enc_response');
  if (statuses.length !== 1 || encrypted.length !== 1) throw new Error('Invalid CCAvenue status API response.');
  if (statuses[0] !== '0') {
    const reason = encrypted[0].trim().toLowerCase().replace(/\.$/, '');
    if (reason === 'you are not allowed to perform this operation') {
      throw new Error('CCAvenue status API denied permission for this operation.');
    }
    if (reason === 'command is mandatory') {
      throw new Error('CCAvenue status API did not accept the command parameter.');
    }
    throw new Error('CCAvenue status API rejected the request.');
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(decryptCCAvenueResponse(encrypted[0], credentials.workingKey));
  } catch {
    throw new Error('Invalid decrypted CCAvenue status response.');
  }
  if (Array.isArray(decoded)) {
    if (decoded.length !== 1 || !isRecord(decoded[0])) throw new Error('Invalid CCAvenue status result.');
    return decoded[0];
  }
  if (!isRecord(decoded)) throw new Error('Invalid CCAvenue status result.');
  return decoded;
}

export function ccavenueAmountToPaise(value: unknown): number {
  const text = typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
  const parts = /^(0|[1-9]\d{0,8})(?:\.(\d{1,2}))?$/.exec(text);
  if (!parts) throw new Error('Invalid CCAvenue transaction amount.');
  const paise = Number(parts[1]) * 100 + Number((parts[2] ?? '').padEnd(2, '0'));
  if (!Number.isSafeInteger(paise)) throw new Error('Invalid CCAvenue transaction amount.');
  return paise;
}
