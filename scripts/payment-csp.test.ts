// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('permits the Cashfree SDK and preserves Razorpay checkout sources', () => {
  const html = readFileSync('index.html', 'utf8');
  const csp = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/)?.[1];
  expect(csp).toBeTruthy();
  const directives = new Map(csp!.split(';').map(directive => {
    const [name, ...sources] = directive.trim().split(/\s+/);
    return [name, sources];
  }));
  expect(directives.get('script-src')).toContain('https://sdk.cashfree.com');
  expect(directives.get('connect-src')).toContain('https://api.cashfree.com');
  for (const source of ['https://sdk.cashfree.com', 'https://api.cashfree.com', 'https://sandbox.cashfree.com',
    'https://payments.cashfree.com', 'https://payments-test.cashfree.com']) {
    expect(directives.get('frame-src')).toContain(source);
  }
  expect(directives.get('connect-src')).toContain('https://api.razorpay.com');
  expect(directives.get('frame-src')).toContain('https://checkout.razorpay.com');
});
