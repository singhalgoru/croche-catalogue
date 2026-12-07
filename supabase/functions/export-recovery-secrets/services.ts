import { createClient } from 'npm:@supabase/supabase-js@2.116.0';
import { Encrypter } from 'npm:age-encryption@0.3.1';
import type { ExportServices } from './handler.ts';
import { readRecoverySecrets } from './secrets.ts';

export interface ExportConfiguration {
  url: string;
  anonKey: string;
  serviceKey: string;
  dbUrl: string;
  recipient: string;
  enabled: boolean;
  environment: () => Record<string, string>;
}

export function createExportServices(config: ExportConfiguration): ExportServices {
  const { url, anonKey, serviceKey, dbUrl, recipient } = config;
  const enabled = config.enabled && Boolean(url && anonKey && serviceKey && dbUrl && recipient);
  function clientFor(authorization: string) {
    return createClient(url, anonKey, {
      global: { headers: { Authorization: authorization } }, auth: { persistSession: false },
    });
  }
  function adminClient() {
    return createClient(url, serviceKey, { auth: { persistSession: false } });
  }

  return {
    enabled, recipient,
    async authenticate(authorization) {
      const { data, error } = await clientFor(authorization).auth.getUser();
      const user = data.user;
      if (error || !user?.email || !user.email_confirmed_at || user.is_anonymous) return null;
      return { id: user.id, email: user.email };
    },
    async authorize(authorization, id) {
      const { data: permitted, error } = await clientFor(authorization).rpc('is_catalogue_admin');
      if (error || permitted !== true) return false;
      const { data, error: directoryError } = await adminClient().rpc('admin_user_directory', { actor: id });
      return !directoryError && data?.isOwner === true && data.currentUserId === id;
    },
    async verifyPassword(identity, password, captchaToken) {
      const verifier = createClient(url, anonKey, { auth: { persistSession: false } });
      const { data, error } = await verifier.auth.signInWithPassword({
        email: identity.email, password, ...(captchaToken ? { options: { captchaToken } } : {}),
      });
      if (error || !data.session) return false;
      const { error: signOutError } = await verifier.auth.signOut({ scope: 'local' });
      return !signOutError && data.user?.id === identity.id;
    },
    async readSecrets() {
      return await readRecoverySecrets(dbUrl, config.environment());
    },
    async encrypt(publicKey, plaintext) {
      const encrypter = new Encrypter();
      encrypter.addRecipient(publicKey);
      return await encrypter.encrypt(plaintext);
    },
    async audit(identity, count) {
      const { error } = await adminClient().from('recovery_export_audit')
        .insert({ actor_id: identity.id, entry_count: count });
      if (error) throw new Error('Audit failed.');
    },
  };
}
