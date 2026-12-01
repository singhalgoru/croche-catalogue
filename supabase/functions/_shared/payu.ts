export interface PayUCheckoutFields {
  key: string;
  txnid: string;
  amount: string;
  productinfo: string;
  firstname: string;
  email: string;
  udf1?: string;
  udf2?: string;
  udf3?: string;
  udf4?: string;
  udf5?: string;
}

export interface PayUResponseFields extends PayUCheckoutFields {
  status: string;
  hash: string;
  additionalCharges?: string;
  splitInfo?: string;
}

const encoder = new TextEncoder();

function checked(value: string): string {
  if (value.includes('|')) throw new Error('PayU hash fields cannot contain a pipe.');
  return value;
}

async function sha512(value: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-512', encoder.encode(value)));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}

function requestValues(fields: PayUCheckoutFields): string[] {
  return [
    fields.key, fields.txnid, fields.amount, fields.productinfo, fields.firstname, fields.email,
    fields.udf1 ?? '', fields.udf2 ?? '', fields.udf3 ?? '', fields.udf4 ?? '', fields.udf5 ?? '',
  ].map(checked);
}

export function payuRequestHash(fields: PayUCheckoutFields, salt: string): Promise<string> {
  return sha512([...requestValues(fields), '', '', '', '', '', checked(salt)].join('|'));
}

export async function verifyPayUResponseHash(fields: PayUResponseFields, salt: string): Promise<boolean> {
  if (!/^[a-f0-9]{128}$/i.test(fields.hash) || fields.splitInfo !== undefined) return false;
  const [key, txnid, amount, productinfo, firstname, email, udf1, udf2, udf3, udf4, udf5] = requestValues(fields);
  const parts = [
    checked(salt), checked(fields.status), '', '', '', '', '', udf5, udf4, udf3, udf2, udf1,
    email, firstname, productinfo, amount, txnid, key,
  ];
  if (fields.additionalCharges !== undefined) parts.unshift(checked(fields.additionalCharges));
  const expected = await sha512(parts.join('|'));
  const supplied = fields.hash.toLowerCase();
  let difference = 0;
  for (let i = 0; i < expected.length; i += 1) difference |= expected.charCodeAt(i) ^ supplied.charCodeAt(i);
  return difference === 0;
}

export function payuVerifyPaymentHash(key: string, txnid: string, salt: string): Promise<string> {
  return sha512([checked(key), 'verify_payment', checked(txnid), checked(salt)].join('|'));
}
