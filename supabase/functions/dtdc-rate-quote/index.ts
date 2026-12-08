import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const RATE_URL = 'https://intranetapps.dtdc.in/dtdc-rateapi-0.0.1/dp/rate';
const cors = { 'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body),
  { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

interface DtdcRateRequest {
  originPincode: string;
  destPincode: string;
  weight: number;
  expectedBookingDate: string;
  invoiceValue: number;
  mode: 'AIR' | 'SURFACE';
  pieces: string;
  documentType: 'D' | 'N';
  insured: 'Y' | 'N';
  insuredBy?: 'OWNER' | 'CARRIER';
  codAmount?: string;
  customerCode: string;
}

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
    && value >= new Date().toISOString().slice(0, 10);
}

function rateRequest(value: unknown, customerCode: string): DtdcRateRequest | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  const validPincode = (input: unknown): input is string => typeof input === 'string' && /^\d{6}$/.test(input);
  const validPositiveNumber = (input: unknown): input is number => typeof input === 'number'
    && Number.isFinite(input) && input > 0;
  if (!validPincode(body.originPincode) || !validPincode(body.destPincode)
    || !validPositiveNumber(body.weight) || !validPositiveNumber(body.invoiceValue)
    || !Number.isSafeInteger(body.pieces) || Number(body.pieces) < 1
    || !['AIR', 'SURFACE'].includes(String(body.mode))
    || !['D', 'N'].includes(String(body.documentType))
    || !['Y', 'N'].includes(String(body.insured))
    || !validDate(body.expectedBookingDate)) return null;
  if (body.insured === 'Y' && !['OWNER', 'CARRIER'].includes(String(body.insuredBy))) return null;
  const codAmount = body.codAmount;
  if (codAmount !== undefined && codAmount !== null && codAmount !== ''
    && (typeof codAmount !== 'number' || !Number.isFinite(codAmount) || codAmount <= 0)) return null;

  return {
    originPincode: body.originPincode,
    destPincode: body.destPincode,
    weight: body.weight,
    expectedBookingDate: body.expectedBookingDate,
    invoiceValue: body.invoiceValue,
    mode: body.mode as DtdcRateRequest['mode'],
    pieces: String(body.pieces),
    documentType: body.documentType as DtdcRateRequest['documentType'],
    insured: body.insured as DtdcRateRequest['insured'],
    ...(body.insured === 'Y' ? { insuredBy: body.insuredBy as DtdcRateRequest['insuredBy'] } : {}),
    ...(typeof codAmount === 'number' && codAmount > 0 ? { codAmount: String(codAmount) } : {}),
    customerCode,
  };
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  const authorization = request.headers.get('Authorization');
  if (!authorization) return json({ error: 'A verified admin session is required.' }, 401);
  const url = Deno.env.get('SUPABASE_URL')!;
  const client = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authorization } }, auth: { persistSession: false },
  });
  const { data: identity, error: authError } = await client.auth.getUser();
  if (authError || !identity.user?.email_confirmed_at || identity.user.is_anonymous) {
    return json({ error: 'A verified admin session is required.' }, 401);
  }
  const { data: permitted, error: permissionError } = await client.rpc('is_catalogue_admin');
  if (permissionError || permitted !== true) return json({ error: 'Recent admin authenticator verification required.' }, 403);
  if (Deno.env.get('DTDC_RATE_API_ENABLED') !== 'true') {
    return json({ error: 'DTDC live rate quotes are not enabled.' }, 503);
  }
  const token = Deno.env.get('DTDC_RATE_API_TOKEN')?.trim();
  const customerCode = Deno.env.get('DTDC_RATE_CUSTOMER_CODE')?.trim();
  if (!token || !customerCode) {
    return json({ error: 'DTDC live rate API token and customer code are not configured.' }, 503);
  }
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || (body as Record<string, unknown>).confirmed !== true) {
    return json({ error: 'Explicit confirmation is required for a live DTDC rate request.' }, 400);
  }
  const payload = rateRequest(body, customerCode);
  if (!payload) return json({ error: 'Enter valid shipment details. Pin codes must be six digits and the booking date must be a valid YYYY-MM-DD date and cannot be in the past.' }, 400);

  try {
    const response = await fetch(RATE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-access-token': token },
      body: JSON.stringify(payload),
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    let result: unknown;
    try { result = await response.json(); } catch { return json({ error: 'DTDC returned an invalid response.' }, 502); }
    if (!response.ok) {
      const detail = result && typeof result === 'object' && !Array.isArray(result)
        && typeof (result as Record<string, unknown>).errorMessage === 'string'
        ? (result as Record<string, unknown>).errorMessage : `DTDC rate API returned HTTP ${response.status}.`;
      return json({ error: detail }, 502);
    }
    if (!result || typeof result !== 'object' || Array.isArray(result)) {
      return json({ error: 'DTDC returned an invalid rate response.' }, 502);
    }
    return json({ quote: result });
  } catch (failure) {
    return json({ error: failure instanceof Error && failure.name === 'TimeoutError'
      ? 'DTDC rate request timed out.' : 'DTDC rate request could not be completed.' }, 502);
  }
});
