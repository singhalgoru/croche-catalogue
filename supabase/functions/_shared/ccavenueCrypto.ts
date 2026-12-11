import { createHash, createCipheriv, createDecipheriv } from 'node:crypto';

const iv = Uint8Array.from({ length: 16 }, (_, index) => index);

export function encryptCCAvenueRequest(value: string, workingKey: string): string {
  const key = createHash('md5').update(workingKey, 'utf8').digest();
  const cipher = createCipheriv('aes-128-cbc', key, iv);
  return cipher.update(value, 'utf8', 'hex') + cipher.final('hex');
}

export function decryptCCAvenueResponse(value: string, workingKey: string): string {
  if (!/^(?:[0-9a-f]{32})+$/i.test(value)) throw new Error('Invalid encrypted CCAvenue response.');
  const key = createHash('md5').update(workingKey, 'utf8').digest();
  const decipher = createDecipheriv('aes-128-cbc', key, iv);
  return decipher.update(value, 'hex', 'utf8') + decipher.final('utf8');
}
