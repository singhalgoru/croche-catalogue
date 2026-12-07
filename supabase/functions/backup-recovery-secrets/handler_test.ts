import { Decrypter, Encrypter, generateIdentity, identityToRecipient } from 'npm:age-encryption@0.3.1';
import { handleBackup, type BackupServices } from './handler.ts';

const token = 'ab'.repeat(32);
const assert = (condition: boolean, message: string) => { if (!condition) throw new Error(message); };
const request = (authorization = `Bearer ${token}`, method = 'POST') =>
  new Request('https://example.test', { method, headers: { authorization } });
const services = (overrides: Partial<BackupServices> = {}): BackupServices => ({
  enabled: true, token, recipient: 'fixture',
  readSecrets: async () => [{ source: 'vault', id: 'id', name: 'name', description: '', value: 'synthetic secret' }],
  encrypt: async () => new Uint8Array([1, 2, 3]),
  audit: async () => {},
  ...overrides,
});

Deno.test('encrypts the export for the server-configured recipient and records the count', async () => {
  const identity = await generateIdentity();
  const recipient = await identityToRecipient(identity);
  let count = -1;
  const response = await handleBackup(request(), services({
    recipient,
    encrypt: async (key, plaintext) => {
      const encrypter = new Encrypter();
      encrypter.addRecipient(key);
      return await encrypter.encrypt(plaintext);
    },
    audit: async value => { count = value; },
  }));
  assert(response.status === 200 && response.headers.get('cache-control') === 'no-store', 'Export failed or was cacheable.');
  const decrypter = new Decrypter();
  decrypter.addIdentity(identity);
  const csv = await decrypter.decrypt(new Uint8Array(await response.arrayBuffer()), 'text');
  assert(csv === '"source","id","name","description","value"\r\n"vault","id","name","","synthetic secret"\r\n', 'Unexpected CSV.');
  assert(count === 1, 'Export was not audited.');
});

Deno.test('rejects invalid credentials and disabled or incomplete configuration before reading secrets', async () => {
  for (const [req, overrides, status] of [
    [request(), { enabled: false }, 503],
    [request(), { token: 'short' }, 503],
    [request(), { recipient: '' }, 503],
    [request('Bearer ' + 'cd'.repeat(32)), {}, 401],
    [request(''), {}, 401],
    [request(`Bearer ${token}`, 'GET'), {}, 405],
  ] as const) {
    let read = false;
    const response = await handleBackup(req, services({ ...overrides, readSecrets: async () => { read = true; return []; } }));
    assert(response.status === status && !read, `Unexpected result: ${response.status}.`);
  }
});

Deno.test('does not release an export when encryption, size validation or audit fails', async () => {
  let audited = false;
  const failedEncryption = await handleBackup(request(), services({
    encrypt: async () => { throw new Error('synthetic secret'); },
    audit: async () => { audited = true; },
  }));
  assert(failedEncryption.status === 500 && !audited && !(await failedEncryption.text()).includes('synthetic secret'), 'Encryption failure was not safe.');
  const failedAudit = await handleBackup(request(), services({ audit: async () => { throw new Error('synthetic secret'); } }));
  assert(failedAudit.status === 500 && !(await failedAudit.text()).includes('synthetic secret'), 'Audit failure released data.');
  const tooLarge = await handleBackup(request(), services({
    readSecrets: async () => [{ source: 'edge', id: '', name: 'large', description: '', value: 'x'.repeat(5 * 1024 * 1024) }],
    audit: async () => { audited = true; },
  }));
  assert(tooLarge.status === 413 && !audited, 'Oversized export was not rejected.');
});
