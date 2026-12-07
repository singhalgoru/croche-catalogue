import postgres from 'npm:postgres@3.4.7';
import type { SecretEntry } from './handler.ts';

export async function readRecoverySecrets(dbUrl: string, environment: Record<string, string>): Promise<SecretEntry[]> {
  const sql = postgres(dbUrl, { max: 1, prepare: false, connect_timeout: 10 });
  try {
    const vault = await sql<{ id: string; name: string | null; description: string | null; decrypted_secret: string | null }[]>`
      select id, name, description, decrypted_secret from vault.decrypted_secrets order by id`;
    const edge: SecretEntry[] = Object.entries(environment)
      .filter(([name]) => !name.startsWith('RECOVERY_EXPORT_'))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, value]) => ({ source: 'edge', id: '', name, description: '', value }));
    return [...edge, ...vault.map(({ id, name, description, decrypted_secret }) => {
      if (typeof decrypted_secret !== 'string') throw new Error('Vault decryption failed.');
      return { source: 'vault' as const, id, name: name ?? '', description: description ?? '', value: decrypted_secret };
    })];
  } finally {
    await sql.end({ timeout: 5 });
  }
}
