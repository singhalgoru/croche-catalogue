import { loadSupabase } from '../lib/supabaseConfig';

export async function fetchInstagramProductOverrides(): Promise<Record<string, string>> {
  const client = await loadSupabase();
  if (!client) throw new Error('Instagram product settings require an online connection.');
  const { data, error } = await client.from('instagram_product_overrides').select('media_id,product_id');
  if (error) throw new Error(`Unable to load Instagram product settings: ${error.message}`);
  if (!Array.isArray(data) || !data.every(row => row && typeof row.media_id === 'string'
    && /^\d{1,30}$/.test(row.media_id) && typeof row.product_id === 'string' && row.product_id.length > 0)) {
    throw new Error('Invalid Instagram product settings response.');
  }
  return Object.fromEntries(data.map(row => [row.media_id, row.product_id]));
}

export async function saveInstagramProductOverride(mediaId: string, productId: string | null): Promise<void> {
  if (!/^\d{1,30}$/.test(mediaId)) throw new Error('Invalid Instagram media ID.');
  const client = await loadSupabase();
  if (!client) throw new Error('Saving Instagram product settings requires an online connection.');
  const { data, error } = await client.rpc('set_instagram_product_override', {
    p_media_id: mediaId, p_product_id: productId,
  });
  if (error) throw new Error(`Unable to save Instagram product: ${error.message}`);
  if (data !== true) throw new Error('Instagram product settings returned an invalid save confirmation.');
}
