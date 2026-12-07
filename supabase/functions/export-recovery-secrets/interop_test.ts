import { Encrypter, generateHybridIdentity, generateX25519Identity, identityToRecipient } from 'npm:age-encryption@0.3.1';

Deno.test('age CLI decrypts hybrid and X25519 exports', async () => {
  const cli = Deno.env.get('AGE_CLI');
  const keygen = Deno.env.get('AGE_KEYGEN');
  if (!cli || !keygen) throw new Error('Set AGE_CLI and AGE_KEYGEN to the age executables.');
  const generated = await new Deno.Command(keygen, { stdout: 'piped', stderr: 'piped' }).output();
  const cliIdentity = new TextDecoder().decode(generated.stdout).split('\n').find(line => line.startsWith('AGE-SECRET-KEY-'));
  if (!generated.success || !cliIdentity) throw new Error('Could not generate a synthetic CLI identity.');
  for (const generate of [generateHybridIdentity, generateX25519Identity, async () => cliIdentity.trim()]) {
    const identity = await generate();
    const keyFile = await Deno.makeTempFile();
    try {
      await Deno.writeTextFile(keyFile, identity + '\n');
      const encrypter = new Encrypter();
      encrypter.addRecipient(await identityToRecipient(identity));
      const ciphertext = await encrypter.encrypt('synthetic recovery fixture');
      const process = new Deno.Command(cli, { args: ['--decrypt', '-i', keyFile], stdin: 'piped', stdout: 'piped', stderr: 'piped' }).spawn();
      const writer = process.stdin.getWriter();
      await writer.write(ciphertext);
      await writer.close();
      const result = await process.output();
      if (!result.success || new TextDecoder().decode(result.stdout) !== 'synthetic recovery fixture') {
        throw new Error('age CLI could not decrypt the synthetic export.');
      }
    } finally {
      await Deno.remove(keyFile);
    }
  }
});
