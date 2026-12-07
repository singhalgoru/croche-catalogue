import postgres from 'npm:postgres@3.4.7';
import { readRecoverySecrets } from './secrets.ts';

Deno.test('reads synthetic Vault data and filters export configuration', async () => {
  const url = Deno.env.get('RECOVERY_TEST_DATABASE_URL');
  if (!url) throw new Error('Set RECOVERY_TEST_DATABASE_URL to the isolated recovery_test database.');
  const parsed = new URL(url);
  if (parsed.hostname !== '127.0.0.1' || parsed.pathname !== '/recovery_test') {
    throw new Error('The database test must use the isolated local recovery_test database.');
  }
  let sql = postgres(url, { max: 1 });
  try {
    await sql`create schema vault`;
    await sql`create table vault.decrypted_secrets (id uuid, name text, description text, decrypted_secret text)`;
    await sql`insert into vault.decrypted_secrets values
      ('00000000-0000-0000-0000-000000000001', null, null, 'synthetic secret')`;
    await sql.end({ timeout: 5 });
    const result = await readRecoverySecrets(url, {
      FIXTURE: 'edge synthetic', RECOVERY_EXPORT_ENABLED: 'true', RECOVERY_EXPORT_RECIPIENT: 'not a secret',
    });
    if (JSON.stringify(result) !== JSON.stringify([
      { source: 'edge', id: '', name: 'FIXTURE', description: '', value: 'edge synthetic' },
      { source: 'vault', id: '00000000-0000-0000-0000-000000000001', name: '', description: '', value: 'synthetic secret' },
    ])) throw new Error('Unexpected recovery entries.');
    sql = postgres(url, { max: 1 });
    await sql`update vault.decrypted_secrets set decrypted_secret = null`;
    await sql.end({ timeout: 5 });
    let failed = false;
    try { await readRecoverySecrets(url, {}); } catch { failed = true; }
    if (!failed) throw new Error('Null Vault plaintext was accepted.');
  } finally {
    await sql.end({ timeout: 5 });
  }
});
