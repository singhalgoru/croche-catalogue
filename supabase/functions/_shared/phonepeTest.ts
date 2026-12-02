const baseUrl = 'https://api-preprod.phonepe.com/apis/pg-sandbox';
const returnUrl = 'https://luviacreations.com/?phonepe_test_return=1#admin';
export const phonepeTestAmount = 1000;

export interface PhonePeTestCredentials {
  clientId: string;
  clientSecret: string;
  clientVersion: string;
}

export function validPhonePeTestId(value: unknown): value is string {
  return typeof value === 'string' && /^LUVIA_TEST_[0-9a-f]{32}$/i.test(value);
}

export function validPhonePeSandboxUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'mercury-uat.phonepe.com'
      && !url.username && !url.password && !url.port;
  } catch {
    return false;
  }
}

async function phonepeRequest(url: string, init: RequestInit): Promise<unknown> {
  const response = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`PhonePe sandbox returned HTTP ${response.status}.`);
  try { return await response.json(); } catch { throw new Error('Invalid PhonePe sandbox JSON response.'); }
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid PhonePe sandbox response.');
  return value as Record<string, unknown>;
}

async function token(credentials: PhonePeTestCredentials): Promise<string> {
  const result = object(await phonepeRequest(`${baseUrl}/v1/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: credentials.clientId, client_secret: credentials.clientSecret,
      client_version: credentials.clientVersion, grant_type: 'client_credentials',
    }),
  }));
  if (typeof result.access_token !== 'string' || !result.access_token || result.token_type !== 'O-Bearer') {
    throw new Error('Invalid PhonePe sandbox authorization response.');
  }
  return result.access_token;
}

export async function createPhonePeTest(credentials: PhonePeTestCredentials, merchantOrderId: string): Promise<string> {
  if (!validPhonePeTestId(merchantOrderId)) throw new Error('Invalid test order ID.');
  const accessToken = await token(credentials);
  const result = object(await phonepeRequest(`${baseUrl}/checkout/v2/pay`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `O-Bearer ${accessToken}` },
    body: JSON.stringify({
      merchantOrderId, amount: phonepeTestAmount, expireAfter: 1200,
      paymentFlow: { type: 'PG_CHECKOUT', merchantUrls: { redirectUrl: returnUrl } },
    }),
  }));
  if (result.state !== 'PENDING' || !validPhonePeSandboxUrl(result.redirectUrl)) {
    throw new Error('Invalid PhonePe sandbox checkout response.');
  }
  return result.redirectUrl;
}

export async function getPhonePeTestStatus(
  credentials: PhonePeTestCredentials, merchantOrderId: string,
): Promise<'PENDING' | 'FAILED' | 'COMPLETED'> {
  if (!validPhonePeTestId(merchantOrderId)) throw new Error('Invalid test order ID.');
  const accessToken = await token(credentials);
  const result = object(await phonepeRequest(`${baseUrl}/checkout/v2/order/${merchantOrderId}/status?details=true`, {
    method: 'GET', headers: { Authorization: `O-Bearer ${accessToken}` },
  }));
  if (!['PENDING', 'FAILED', 'COMPLETED'].includes(String(result.state))
    || !/^\d+$/.test(String(result.amount)) || Number(result.amount) !== phonepeTestAmount
    || (result.merchantOrderId !== undefined && result.merchantOrderId !== merchantOrderId)) {
    throw new Error('Invalid PhonePe sandbox status response.');
  }
  if (result.state === 'COMPLETED' && (!Array.isArray(result.paymentDetails)
    || !result.paymentDetails.some((item: unknown) => {
      if (!item || typeof item !== 'object') return false;
      const payment = item as Record<string, unknown>;
      return payment.state === 'COMPLETED' && Number(payment.amount) === phonepeTestAmount
        && typeof payment.transactionId === 'string' && payment.transactionId.length > 0;
    }))) throw new Error('PhonePe sandbox payment details are not confirmed.');
  return result.state as 'PENDING' | 'FAILED' | 'COMPLETED';
}
