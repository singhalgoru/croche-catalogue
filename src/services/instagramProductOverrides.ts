import { loadSupabase } from '../lib/supabaseConfig';

export type InstagramDestination = { type: 'product' | 'collection'; value: string };

export async function fetchInstagramProductOverrides(): Promise<Record<string, InstagramDestination>> {
  const client = await loadSupabase();
  if (!client) throw new Error('Instagram product settings require an online connection.');
  const { data, error } = await client.from('instagram_product_overrides').select('media_id,product_id,category_name');
  if (error) throw new Error(`Unable to load Instagram product settings: ${error.message}`);
  if (!Array.isArray(data) || !data.every(row => row && typeof row.media_id === 'string'
    && /^\d{1,30}$/.test(row.media_id)
    && ((typeof row.product_id === 'string' && row.product_id.length > 0 && row.category_name === null)
      || (row.product_id === null && typeof row.category_name === 'string' && row.category_name.trim().length > 0)))) {
    throw new Error('Invalid Instagram product settings response.');
  }
  return Object.fromEntries(data.map(row => [row.media_id, row.product_id
    ? { type: 'product', value: row.product_id } : { type: 'collection', value: row.category_name }]));
}

export async function saveInstagramProductOverride(mediaId: string, destination: InstagramDestination | null): Promise<void> {
  if (!/^\d{1,30}$/.test(mediaId)) throw new Error('Invalid Instagram media ID.');
  const client = await loadSupabase();
  if (!client) throw new Error('Saving Instagram product settings requires an online connection.');
  const { data, error } = await client.rpc('set_instagram_destination_override', {
    p_media_id: mediaId, p_product_id: destination?.type === 'product' ? destination.value : null,
    p_category_name: destination?.type === 'collection' ? destination.value : null,
  });
  if (error) throw new Error(`Unable to save Instagram product: ${error.message}`);
  if (data !== true) throw new Error('Instagram product settings returned an invalid save confirmation.');
}
