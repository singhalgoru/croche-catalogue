import { Decrypter, generateHybridIdentity, identityToRecipient } from 'npm:age-encryption@0.3.1';
import postgres from 'npm:postgres@3.4.7';
import { handleExport } from './handler.ts';
import { createExportServices } from './services.ts';

Deno.test('exports synthetic Edge and Vault secrets through real service wiring', async () => {
  const dbUrl = Deno.env.get('RECOVERY_TEST_DATABASE_URL');
  if (!dbUrl) throw new Error('Set RECOVERY_TEST_DATABASE_URL to the isolated recovery_test database.');
  const parsed = new URL(dbUrl);
  if (parsed.hostname !== '127.0.0.1' || parsed.pathname !== '/recovery_test') {
    throw new Error('The integration test must use the isolated local recovery_test database.');
  }
  const sql = postgres(dbUrl, { max: 1 });
  try {
    await sql`create schema vault`;
    await sql`create table vault.decrypted_secrets (id uuid, name text, description text, decrypted_secret text)`;
    await sql`insert into vault.decrypted_secrets values
      ('00000000-0000-0000-0000-000000000001', 'fixture-vault', 'test', 'vault synthetic')`;
  } finally {
    await sql.end({ timeout: 5 });
  }

  const identity = await generateHybridIdentity();
  const recipient = await identityToRecipient(identity);
  const user = { id: '00000000-0000-0000-0000-000000000002', email: 'owner@example.test',
    email_confirmed_at: '2026-01-01T00:00:00Z', is_anonymous: false };
  const encode = (value: object) => btoa(JSON.stringify(value)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  const token = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 })}.fixture`;
  let owner = true;
  let mfa = true;
  let auditFailure = false;
  const audits: { actor_id: string; entry_count: number }[] = [];
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const server = Deno.serve({ hostname: '127.0.0.1', port: 0, onListen: () => {} }, async request => {
    const path = new URL(request.url).pathname;
    const authorization = request.headers.get('authorization');
    if (path === '/auth/v1/user' && authorization === 'Bearer session-fixture') return json(user);
    if (path === '/rest/v1/rpc/is_catalogue_admin' && authorization === 'Bearer session-fixture') return json(mfa);
    if (path === '/rest/v1/rpc/admin_user_directory' && authorization === 'Bearer service-fixture') {
      return json({ isOwner: owner, currentUserId: user.id, users: [] });
    }
    if (path === '/auth/v1/token') {
      const body = await request.json();
      if (body.password !== 'valid-fixture' || body.email !== user.email
        || body.gotrue_meta_security?.captcha_token !== 'captcha-fixture') return json({ msg: 'Invalid credentials' }, 400);
      return json({ access_token: token, refresh_token: 'refresh-fixture', token_type: 'bearer', expires_in: 3600, user });
    }
    if (path === '/auth/v1/logout' && authorization === `Bearer ${token}`) return new Response(null, { status: 204 });
    if (path === '/rest/v1/recovery_export_audit' && authorization === 'Bearer service-fixture') {
      if (auditFailure) return json({ message: 'Synthetic audit failure' }, 500);
      audits.push(await request.json());
      return new Response(null, { status: 201 });
    }
    return json({ message: 'Unexpected synthetic request' }, 404);
  });
  try {
    const config = {
      url: `http://127.0.0.1:${server.addr.port}`,
      anonKey: 'anon-fixture', serviceKey: 'service-fixture', dbUrl, recipient, enabled: true,
      environment: () => ({ EDGE_FIXTURE: 'edge synthetic', RECOVERY_EXPORT_ENABLED: 'true' }),
    };
    const services = createExportServices(config);
    const invoke = (password = 'valid-fixture', selectedServices = services) => handleExport(new Request('http://127.0.0.1/export', {
      method: 'POST', headers: { authorization: 'Bearer session-fixture' },
      body: JSON.stringify({ currentPassword: password, captchaToken: 'captcha-fixture' }),
    }), selectedServices);

    if ((await invoke('valid-fixture', createExportServices({ ...config, enabled: false }))).status !== 503) {
      throw new Error('Disabled export was accepted.');
    }
    owner = false;
    if ((await invoke()).status !== 403) throw new Error('Non-owner was accepted.');
    owner = true;
    mfa = false;
    if ((await invoke()).status !== 403) throw new Error('Unverified MFA was accepted.');
    mfa = true;
    if ((await invoke('wrong')).status !== 401) throw new Error('Incorrect password was accepted.');
    auditFailure = true;
    if ((await invoke()).status !== 500) throw new Error('Failed audit did not block the export.');
    auditFailure = false;
    if ((await invoke('valid-fixture', createExportServices({ ...config, recipient: 'invalid' }))).status !== 500) {
      throw new Error('Invalid recipient was accepted.');
    }
    const response = await invoke();
    if (response.status !== 200 || audits.length !== 1 || audits[0].actor_id !== user.id || audits[0].entry_count !== 2) {
      throw new Error(`Unexpected export or audit result: ${response.status}.`);
    }
    const decrypt = new Decrypter();
    decrypt.addIdentity(identity);
    const csv = await decrypt.decrypt(new Uint8Array(await response.arrayBuffer()), 'text');
    if (!csv.includes('"EDGE_FIXTURE","","edge synthetic"') || !csv.includes('"fixture-vault","test","vault synthetic"')
      || csv.includes('RECOVERY_EXPORT_ENABLED')) throw new Error('Synthetic export contents are incorrect.');
  } finally {
    await server.shutdown();
  }
});
