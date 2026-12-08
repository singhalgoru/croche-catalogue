import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

type Provider = 'phonepe' | 'cashfree' | 'easebuzz';

function serviceClient() {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('Sandbox attempt storage is not configured.');
  return createClient(url, key, { auth: { persistSession: false } });
}

export async function saveSandboxAttempt(provider: Provider, id: string, owner: string): Promise<void> {
  const { error } = await serviceClient().from('gateway_sandbox_attempts')
    .insert({ provider, merchant_order_id: id, owner_id: owner });
  if (error) throw new Error('Unable to register sandbox attempt.');
}

export async function readSandboxAttempt(provider: Provider, id: string, owner?: string): Promise<{ webhook_verified: boolean } | null> {
  let query = serviceClient().from('gateway_sandbox_attempts').select('webhook_verified')
    .eq('provider', provider).eq('merchant_order_id', id);
  if (owner) query = query.eq('owner_id', owner);
  const { data, error } = await query.maybeSingle();
  if (error) throw new Error('Unable to read sandbox attempt.');
  if (data && typeof data.webhook_verified !== 'boolean') throw new Error('Invalid sandbox attempt.');
  return data;
}

export async function markSandboxWebhook(provider: Provider, id: string): Promise<void> {
  const { data, error } = await serviceClient().from('gateway_sandbox_attempts')
    .update({ webhook_verified: true }).eq('provider', provider).eq('merchant_order_id', id)
    .select('merchant_order_id').maybeSingle();
  if (error || !data) throw new Error('Unable to record sandbox webhook.');
}
