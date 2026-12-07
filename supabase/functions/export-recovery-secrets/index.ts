import { handleExport } from './handler.ts';
import { createExportServices } from './services.ts';

const services = createExportServices({
  url: Deno.env.get('SUPABASE_URL') ?? '',
  anonKey: Deno.env.get('SUPABASE_ANON_KEY') ?? '',
  serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
  dbUrl: Deno.env.get('SUPABASE_DB_URL') ?? '',
  recipient: Deno.env.get('RECOVERY_EXPORT_RECIPIENT') ?? '',
  enabled: Deno.env.get('RECOVERY_EXPORT_ENABLED') === 'true',
  environment: () => Deno.env.toObject(),
});

Deno.serve(request => handleExport(request, services));
