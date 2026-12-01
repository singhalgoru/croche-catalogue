// @vitest-environment node
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { payuRequestHash, payuVerifyPaymentHash, verifyPayUResponseHash } from './payu';

const sha = (value: string) => createHash('sha512').update(value).digest('hex');
const fields = {
  key: 'test-key', txnid: 'test-transaction', amount: '125.00',
  productinfo: 'Crochet gift', firstname: 'Test', email: 'buyer@example.test',
  udf1: 'first', udf3: 'third',
};
const salt = 'test-salt';

it('hashes the hosted payment and verify-payment requests using PayU field order', async () => {
  expect(await payuRequestHash(fields, salt)).toBe(
    sha('test-key|test-transaction|125.00|Crochet gift|Test|buyer@example.test|first||third||||||||test-salt'),
  );
  expect(await payuVerifyPaymentHash(fields.key, fields.txnid, salt)).toBe(
    sha('test-key|verify_payment|test-transaction|test-salt'),
  );
});

it('validates reverse hashes including additional charges and rejects changes', async () => {
  const response = {
    ...fields, status: 'success',
    hash: sha('test-salt|success||||||||third||first|buyer@example.test|Test|Crochet gift|125.00|test-transaction|test-key'),
  };
  expect(await verifyPayUResponseHash(response, salt)).toBe(true);
  expect(await verifyPayUResponseHash({ ...response, amount: '1.00' }, salt)).toBe(false);
  expect(await verifyPayUResponseHash({ ...response, status: 'failure' }, salt)).toBe(false);
  expect(await verifyPayUResponseHash({ ...response, hash: 'invalid' }, salt)).toBe(false);
  expect(await verifyPayUResponseHash({ ...response, splitInfo: '{}' }, salt)).toBe(false);
  const hash = sha('5.00|test-salt|success||||||||third||first|buyer@example.test|Test|Crochet gift|125.00|test-transaction|test-key');
  expect(await verifyPayUResponseHash({ ...response, additionalCharges: '5.00', hash }, salt)).toBe(true);
  expect(await verifyPayUResponseHash({ ...response, additionalCharges: '6.00', hash }, salt)).toBe(false);
});

it('rejects ambiguous hash fields instead of signing a different payload', () => {
  expect(() => payuRequestHash({ ...fields, firstname: 'Test|Buyer' }, salt)).toThrow('pipe');
});
