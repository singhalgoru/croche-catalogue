// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { collectCheckoutInputs, fingerprintCheckoutInputs } from './checkout-browser-fingerprint.mjs';

const tracked = execFileSync('git', ['ls-files', '-z']).toString('utf8').split('\0').filter(Boolean);
const cashfree = collectCheckoutInputs('cashfree', tracked);
const easebuzz = collectCheckoutInputs('easebuzz', tracked);
const hash = (files: string[], changed?: string) => fingerprintCheckoutInputs(files, (file: string) =>
  file === changed ? Buffer.from('changed') : readFileSync(file));

it('invalidates both providers for shared checkout dependencies but not unrelated admin media', () => {
  for (const files of [cashfree, easebuzz]) {
    expect(files).toContain('src/components/CartDrawer.tsx');
    expect(files).toContain('src/components/CartDeliveryPin.tsx');
    expect(files).toContain('src/services/checkout.ts');
    expect(files).toContain('supabase/functions/_shared/razorpay.ts');
    expect(files).not.toContain('src/components/admin/AdminImageLibrary.tsx');
    expect(hash(files, 'src/components/CartDeliveryPin.tsx')).not.toBe(hash(files));
    expect(hash(files, 'src/components/admin/AdminImageLibrary.tsx')).toBe(hash(files));
  }
});

it('invalidates each provider for its own implementation, test and backend changes', () => {
  for (const [provider, files, other] of [
    ['cashfree', cashfree, easebuzz],
    ['easebuzz', easebuzz, cashfree],
  ] as const) {
    for (const file of [`e2e/${provider}-live-checkout.spec.ts`, `supabase/functions/${provider}-live-checkout/index.ts`,
      `supabase/tests/${provider}_live_checkout.sql`]) {
      expect(files).toContain(file);
      expect(hash(files, file)).not.toBe(hash(files));
      expect(other).not.toContain(file);
    }
    expect(hash(files.slice(1))).not.toBe(hash(files));
  }
  expect(cashfree).toContain('src/components/CashfreeCheckout.tsx');
  expect(cashfree).not.toContain('src/components/EasebuzzCheckout.tsx');
  expect(cashfree).not.toContain('src/components/admin/EasebuzzAdminTest.tsx');
  expect(easebuzz).toContain('src/components/EasebuzzCheckout.tsx');
  expect(easebuzz).not.toContain('src/components/CashfreeCheckout.tsx');
  expect(easebuzz).not.toContain('src/components/admin/CashfreeAdminTest.tsx');
  expect(easebuzz).not.toContain('src/services/cashfree.ts');
});

it('emits distinct cache keys in the GitHub output format', () => {
  const output = execFileSync(process.execPath, ['scripts/checkout-browser-fingerprint.mjs']).toString('utf8');
  expect(output).toMatch(/^cashfree=[0-9a-f]{64}\r?\neasebuzz=[0-9a-f]{64}\r?\n$/);
});
