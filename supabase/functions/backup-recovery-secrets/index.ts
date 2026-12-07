import { createClient } from 'npm:@supabase/supabase-js@2.116.0';
import { createExportServices } from '../export-recovery-secrets/services.ts';
import { handleBackup } from './handler.ts';

const url = Deno.env.get('SUPABASE_URL') ?? '';
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const dbUrl = Deno.env.get('SUPABASE_DB_URL') ?? '';
const recipient = Deno.env.get('RECOVERY_EXPORT_RECIPIENT') ?? '';
const token = Deno.env.get('RECOVERY_EXPORT_AUTOMATION_TOKEN') ?? '';
const shared = createExportServices({
  url, serviceKey, dbUrl, recipient,
  anonKey: Deno.env.get('SUPABASE_ANON_KEY') ?? '',
  enabled: false,
  environment: () => Deno.env.toObject(),
});
const services = {
  enabled: Deno.env.get('RECOVERY_EXPORT_AUTOMATION_ENABLED') === 'true'
    && Boolean(url && serviceKey && dbUrl),
  recipient, token,
  readSecrets: shared.readSecrets,
  encrypt: shared.encrypt,
  async audit(count: number) {
    const client = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { error } = await client.from('recovery_backup_audit').insert({ entry_count: count });
    if (error) throw new Error('Audit failed.');
  },
};

Deno.serve(request => handleBackup(request, services));
