import { loadSupabase } from '../lib/supabaseConfig';

export interface SpotlightSettings {
  productId: string | null;
  eyebrow: string;
  heading: string;
  description: string;
  linkLabel: string;
}

export const defaultSpotlightSettings: SpotlightSettings = {
  productId: null, eyebrow: '', heading: '', description: '', linkLabel: '',
};

export function parseSpotlightSettings(row: unknown): SpotlightSettings {
  if (!row || typeof row !== 'object') throw new Error('Invalid spotlight settings response.');
  const value = row as Record<string, unknown>;
  const text = (key: string) => {
    if (value[key] === null) return '';
    if (typeof value[key] !== 'string') throw new Error(`Invalid spotlight ${key} setting.`);
    return value[key].trim();
  };
  const productId = value.product_id;
  if (productId !== null && typeof productId !== 'string') {
    throw new Error('Invalid spotlight product setting.');
  }
  return {
    productId,
    eyebrow: text('eyebrow'), heading: text('heading'),
    description: text('description'), linkLabel: text('link_label'),
  };
}

export async function fetchSpotlightSettings(): Promise<SpotlightSettings> {
  const client = await loadSupabase();
  if (!client) throw new Error('Spotlight settings require an online connection.');
  const { data, error } = await client.from('homepage_spotlight_settings')
    .select('product_id, eyebrow, heading, description, link_label').eq('id', true).single();
  if (error) throw new Error(`Unable to load spotlight settings: ${error.message}`);
  return parseSpotlightSettings(data);
}

export async function saveSpotlightSettings(settings: SpotlightSettings): Promise<SpotlightSettings> {
  const values = {
    productId: settings.productId,
    eyebrow: settings.eyebrow.trim(),
    heading: settings.heading.trim(),
    description: settings.description.trim(),
    linkLabel: settings.linkLabel.trim(),
  };
  if (values.eyebrow.length > 80 || values.heading.length > 100
    || values.description.length > 600 || values.linkLabel.length > 40) {
    throw new Error('Spotlight wording exceeds its maximum length.');
  }
  const client = await loadSupabase();
  if (!client) throw new Error('Saving spotlight settings requires an online connection.');
  const { data, error } = await client.rpc('update_homepage_spotlight', {
    p_product_id: values.productId, p_eyebrow: values.eyebrow, p_heading: values.heading,
    p_description: values.description, p_link_label: values.linkLabel,
  });
  if (error) throw new Error(`Unable to save spotlight settings: ${error.message}`);
  if (data !== true) throw new Error('Spotlight settings returned an invalid save confirmation.');
  return values;
}
