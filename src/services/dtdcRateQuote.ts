import { loadSupabase } from '../lib/supabaseConfig';
import { getImageStorageErrorMessage } from './r2ImageStorage';

export interface DtdcRateQuoteRequest {
  originPincode: string;
  destPincode: string;
  weight: number;
  expectedBookingDate: string;
  invoiceValue: number;
  mode: 'AIR' | 'SURFACE';
  pieces: number;
  documentType: 'D' | 'N';
  insured: 'Y' | 'N';
  insuredBy?: 'OWNER' | 'CARRIER';
  codAmount?: number;
}

const object = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export async function quoteDtdcRate(request: DtdcRateQuoteRequest): Promise<Record<string, unknown>> {
  const db = await loadSupabase();
  if (!db) throw new Error('DTDC rate quote requires an online connection.');
  const { data, error } = await db.functions.invoke('dtdc-rate-quote', {
    body: { ...request, confirmed: true },
  });
  if (error) throw new Error(await getImageStorageErrorMessage(error));
  if (object(data) && typeof data.error === 'string') throw new Error(data.error);
  if (!object(data) || !object(data.quote)) throw new Error('Invalid DTDC rate response.');
  return data.quote;
}
