import { createHash, timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';

export interface EasebuzzCredentials { merchantKey: string; salt: string; environment: 'test' | 'prod' }

export function easebuzzInitiateHash(fields: Record<string, string>, salt: string): string {
  const sequence = [
    fields.key ?? '', fields.txnid ?? '', fields.amount ?? '', fields.productinfo ?? '',
    fields.firstname ?? '', fields.email ?? '', fields.udf1 ?? '', fields.udf2 ?? '',
    fields.udf3 ?? '', fields.udf4 ?? '', fields.udf5 ?? '', fields.udf6 ?? '',
    fields.udf7 ?? '', fields.udf8 ?? '', fields.udf9 ?? '', fields.udf10 ?? '',
  ].join('|') + '|' + salt;
  return createHash('sha512').update(sequence, 'utf8').digest('hex');
}

export function easebuzzReverseHash(fields: Record<string, string>, salt: string): string {
  const sequence = [
    salt, fields.status ?? '', fields.udf10 ?? '', fields.udf9 ?? '', fields.udf8 ?? '',
    fields.udf7 ?? '', fields.udf6 ?? '', fields.udf5 ?? '', fields.udf4 ?? '',
    fields.udf3 ?? '', fields.udf2 ?? '', fields.udf1 ?? '', fields.email ?? '',
    fields.firstname ?? '', fields.productinfo ?? '', fields.amount ?? '',
    fields.txnid ?? '', fields.key ?? '',
  ].join('|');
  return createHash('sha512').update(sequence, 'utf8').digest('hex');
}

export function validEasebuzzReverseHash(fields: Record<string, string>, hash: string, salt: string): boolean {
  if (!/^[a-f0-9]{128}$/i.test(hash)) return false;
  const expected = Buffer.from(easebuzzReverseHash(fields, salt), 'hex');
  const supplied = Buffer.from(hash, 'hex');
  return supplied.length === expected.length && timingSafeEqual(expected, supplied);
}

export function easebuzzBaseUrl(environment: 'test' | 'prod', dashboard = false): string {
  if (dashboard) return environment === 'prod' ? 'https://dashboard.easebuzz.in/' : 'https://testdashboard.easebuzz.in/';
  return environment === 'prod' ? 'https://pay.easebuzz.in/' : 'https://testpay.easebuzz.in/';
}

async function easebuzzPost(url: string, fields: Record<string, string>): Promise<unknown> {
  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(fields)) {
    if (value !== '') body.set(key, value);
  }
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: body.toString(),
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`Easebuzz API returned HTTP ${response.status}.`);
  return await response.json();
}

export async function initiateEasebuzzPayment(
  credentials: EasebuzzCredentials,
  fields: { txnid: string; amount: number; productinfo: string; firstname: string; email: string; phone: string; surl: string; furl: string },
): Promise<{ accessKey: string }> {
  if (!/^[A-Za-z0-9]{1,25}$/.test(fields.txnid)) throw new Error('Invalid Easebuzz transaction ID.');
  if (!Number.isFinite(fields.amount) || fields.amount < 1) throw new Error('Invalid Easebuzz amount.');
  const callbackPath = credentials.environment === 'prod'
    ? '/functions/v1/easebuzz-live-return'
    : '/functions/v1/easebuzz-test-return';
  for (const value of [fields.surl, fields.furl]) {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !/^[a-z0-9-]+\.supabase\.co$/.test(url.hostname)
      || url.username || url.password || url.port || url.search || url.hash
      || url.pathname !== callbackPath) throw new Error('Invalid Easebuzz callback URL.');
  }
  const params: Record<string, string> = {
    key: credentials.merchantKey, txnid: fields.txnid, amount: fields.amount.toFixed(2),
    productinfo: fields.productinfo, firstname: fields.firstname, email: fields.email,
    phone: fields.phone, surl: fields.surl, furl: fields.furl,
    udf1: '', udf2: '', udf3: '', udf4: '', udf5: '', udf6: '', udf7: '',
    udf8: '', udf9: '', udf10: '',
  };
  params.hash = easebuzzInitiateHash(params, credentials.salt);
  const response = await easebuzzPost(`${easebuzzBaseUrl(credentials.environment)}payment/initiateLink`, params);
  if (!response || typeof response !== 'object' || !('status' in response) || response.status !== 1
    || !('data' in response) || typeof response.data !== 'string' || !response.data) {
    throw new Error('Easebuzz did not return a payment access key.');
  }
  return { accessKey: response.data };
}

export async function retrieveEasebuzzTransaction(
  credentials: EasebuzzCredentials, txnid: string,
): Promise<{ status: string; easebuzzId: string | null; amount: number; success: boolean }> {
  if (!/^[A-Za-z0-9]{1,25}$/.test(txnid)) throw new Error('Invalid Easebuzz transaction ID.');
  const params: Record<string, string> = { key: credentials.merchantKey, txnid };
  params.hash = createHash('sha512').update(`${credentials.merchantKey}|${txnid}|${credentials.salt}`, 'utf8').digest('hex');
  const response = await easebuzzPost(`${easebuzzBaseUrl(credentials.environment, true)}transaction/v2.1/retrieve`, params);
  if (!response || typeof response !== 'object' || !('status' in response) || response.status !== true
    || !('msg' in response) || !Array.isArray(response.msg) || response.msg.length !== 1
    || !response.msg[0] || typeof response.msg[0] !== 'object' || Array.isArray(response.msg[0])) {
    throw new Error('Invalid Easebuzz transaction response.');
  }
  const record: Record<string, unknown> = response.msg[0];
  const status = typeof record.status === 'string' ? record.status : '';
  const easebuzzId = typeof record.easepayid === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(record.easepayid)
    ? record.easepayid : null;
  const amountText = typeof record.amount === 'string' ? record.amount
    : typeof record.amount === 'number' ? String(record.amount) : '';
  const amount = /^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(amountText) ? Number(amountText) : Number.NaN;
  if (!status || record.txnid !== txnid || record.key !== credentials.merchantKey || !Number.isFinite(amount) || amount < 1
    || (status.toLowerCase() === 'success' && !easebuzzId)) {
    throw new Error('Invalid Easebuzz transaction details.');
  }
  return { status, easebuzzId, amount, success: status.toLowerCase() === 'success' };
}
