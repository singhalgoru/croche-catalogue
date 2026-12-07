import { Decrypter, Encrypter, generateIdentity, identityToRecipient } from 'npm:age-encryption@0.3.1';
import { handleExport, type ExportServices } from './handler.ts';

const assert = (condition: boolean, message: string) => { if (!condition) throw new Error(message); };
const request = (body: unknown = { currentPassword: 'fixture' }) => new Request('https://example.test', {
  method: 'POST', headers: { authorization: 'Bearer fixture' }, body: JSON.stringify(body),
});
const identity = { id: 'owner', email: 'owner@example.test' };
const services = (overrides: Partial<ExportServices> = {}): ExportServices => ({
  enabled: true, recipient: 'fixture',
  authenticate: async () => identity,
  authorize: async () => true,
  verifyPassword: async () => true,
  readSecrets: async () => [{ source: 'vault', id: 'fixture-id', name: 'quoted,name',
    description: 'fixture', value: 'secret "with"\r\nnewline' }],
  encrypt: async () => new Uint8Array([1, 2, 3]),
  audit: async () => {},
  ...overrides,
});

Deno.test('encrypts the CSV for the configured recipient, ignoring a request recipient', async () => {
  const privateKey = await generateIdentity();
  const recipient = await identityToRecipient(privateKey);
  const otherKey = await generateIdentity();
  let auditCount = -1;
  const response = await handleExport(request({ currentPassword: 'fixture', recipient: await identityToRecipient(otherKey) }), services({
    recipient,
    encrypt: async (key, data) => {
      const encrypter = new Encrypter();
      encrypter.addRecipient(key);
      return await encrypter.encrypt(data);
    },
    audit: async (_identity, count) => { auditCount = count; },
  }));
  assert(response.status === 200 && response.headers.get('cache-control') === 'no-store', 'Export failed or was cacheable.');
  const encrypted = new Uint8Array(await response.arrayBuffer());
  const decrypt = new Decrypter();
  decrypt.addIdentity(privateKey);
  const csv = await decrypt.decrypt(encrypted, 'text');
  assert(csv === '"source","id","name","description","value"\r\n"vault","fixture-id","quoted,name","fixture","secret ""with""\r\nnewline"\r\n', 'CSV did not round-trip.');
  assert(auditCount === 1, 'Export was not audited.');
  const wrong = new Decrypter();
  wrong.addIdentity(otherKey);
  let rejected = false;
  try { await wrong.decrypt(encrypted, 'text'); } catch { rejected = true; }
  assert(rejected, 'Request-selected recipient could decrypt the export.');
});

Deno.test('rejects disabled, unauthenticated, non-owner and unverified password requests before reading secrets', async () => {
  for (const [expected, overrides] of [
    [503, { enabled: false }],
    [401, { authenticate: async () => null }],
    [403, { authorize: async () => false }],
    [401, { verifyPassword: async () => false }],
  ] as const) {
    let read = false;
    const result = await handleExport(request(), services({ ...overrides, readSecrets: async () => { read = true; return []; } }));
    assert(result.status === expected && !read, `Unexpected authorization result: ${result.status}.`);
  }
});

Deno.test('does not release ciphertext when authorization expires or audit fails', async () => {
  let calls = 0;
  const expired = await handleExport(request(), services({ authorize: async () => ++calls < 3 }));
  assert(expired.status === 403, 'Expired authorization released an export.');
  const failedAudit = await handleExport(request(), services({ audit: async () => { throw new Error('fixture secret'); } }));
  assert(failedAudit.status === 500 && !(await failedAudit.text()).includes('fixture secret'), 'Audit failure leaked data.');
});

Deno.test('fails closed when the encrypted export cannot be produced', async () => {
  let audited = false;
  const result = await handleExport(request(), services({
    encrypt: async () => { throw new Error('fixture secret'); },
    audit: async () => { audited = true; },
  }));
  assert(result.status === 500 && !audited && !(await result.text()).includes('fixture secret'), 'Encryption failure was not handled safely.');
});
