import { loadSupabase } from '../lib/supabaseConfig';

export interface HamperItem {
  variantId: string;
  quantity: number;
}

export interface HamperPricing {
  labourCost: number | null;
  materialCost: number | null;
  packagingCost: number | null;
  shippingCost: number;
  gstPercent: number;
  gatewayFeePercent: number;
  gatewayFeeGstPercent: number;
  marketingPercent: number;
  returnsReservePercent: number;
  overheadPercent: number;
}

export interface HamperDraft {
  id: string;
  revision: number;
  name: string;
  description: string;
  packagingLabel: string;
  packagingPrice: number;
  discountPercent: number;
  items: HamperItem[];
  pricing: HamperPricing;
}

const pricingFields = ['labourCost', 'materialCost', 'packagingCost', 'shippingCost', 'gstPercent',
  'gatewayFeePercent', 'gatewayFeeGstPercent', 'marketingPercent', 'returnsReservePercent', 'overheadPercent'] as const;
const optionalCosts = new Set<string>(['labourCost', 'materialCost', 'packagingCost']);
export function isHamperPricing(value: unknown): value is HamperPricing {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return Object.keys(record).length === pricingFields.length && pricingFields.every(key => {
    const number = record[key];
    if (number === null && optionalCosts.has(key)) return true;
    return typeof number === 'number' && Number.isFinite(number) && number >= 0
      && number <= (key.endsWith('Percent') ? 100 : 1000000);
  });
}

function parseDraft(value: unknown): HamperDraft {
  if (!value || typeof value !== 'object') throw new Error('Invalid hamper draft response.');
  const row = value as Record<string, unknown>;
  if (typeof row.id !== 'string' || typeof row.revision !== 'number' || !Number.isInteger(row.revision)
    || typeof row.name !== 'string' || typeof row.description !== 'string'
    || typeof row.packaging_label !== 'string' || typeof row.packaging_price !== 'number' || !Number.isInteger(row.packaging_price)
    || typeof row.discount_percent !== 'number' || !Number.isInteger(row.discount_percent) || !Array.isArray(row.items)
    || !isHamperPricing(row.pricing)) {
    throw new Error('Invalid hamper draft response.');
  }
  const items = row.items.map((item: unknown) => {
    if (!item || typeof item !== 'object') throw new Error('Invalid hamper item response.');
    const data = item as Record<string, unknown>;
    if (typeof data.variantId !== 'string' || typeof data.quantity !== 'number' || !Number.isInteger(data.quantity)
      || data.quantity < 1 || data.quantity > 99) {
      throw new Error('Invalid hamper item response.');
    }
    return { variantId: data.variantId, quantity: data.quantity };
  });
  return {
    id: row.id, revision: row.revision, name: row.name, description: row.description,
    packagingLabel: row.packaging_label, packagingPrice: row.packaging_price,
    discountPercent: row.discount_percent, items, pricing: row.pricing,
  };
}

export async function fetchHamperDrafts(): Promise<HamperDraft[]> {
  const client = await loadSupabase();
  if (!client) throw new Error('Hamper drafts require an online connection.');
  const { data, error } = await client.from('hamper_drafts').select('*').order('updated_at', { ascending: false });
  if (error) throw new Error(`Unable to load hamper drafts: ${error.message}`);
  if (!Array.isArray(data)) throw new Error('Invalid hamper drafts response.');
  return data.map(parseDraft);
}

export async function saveHamperDraft(draft: Omit<HamperDraft, 'id' | 'revision'> & { id: string | null; revision: number | null }): Promise<HamperDraft> {
  const client = await loadSupabase();
  if (!client) throw new Error('Saving hamper drafts requires an online connection.');
  const { data, error } = await client.rpc('save_hamper_draft', {
    p_id: draft.id, p_revision: draft.revision, p_name: draft.name,
    p_description: draft.description, p_packaging_label: draft.packagingLabel,
    p_packaging_price: draft.packagingPrice, p_discount_percent: draft.discountPercent, p_items: draft.items,
    p_pricing: draft.pricing,
  });
  if (error) throw new Error(`Unable to save hamper draft: ${error.message}`);
  return parseDraft(data);
}
