import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  delete window.Cashfree;
  document.querySelectorAll('script[src="https://sdk.cashfree.com/js/v3/cashfree.js"]').forEach(script => script.remove());
  vi.resetModules();
});

it('shares a single SDK load for sandbox and production callers', async () => {
  const { loadCashfree } = await import('./cashfree');
  const first = loadCashfree();
  const second = loadCashfree();
  expect(first).toBe(second);
  const scripts = document.querySelectorAll('script[src="https://sdk.cashfree.com/js/v3/cashfree.js"]');
  expect(scripts).toHaveLength(1);
  const sdk = vi.fn();
  window.Cashfree = sdk;
  scripts[0].dispatchEvent(new Event('load'));
  expect(await first).toBe(sdk);
  expect(await second).toBe(sdk);
});

it('allows retrying a failed SDK load', async () => {
  const { loadCashfree } = await import('./cashfree');
  const first = loadCashfree();
  document.querySelector('script[src="https://sdk.cashfree.com/js/v3/cashfree.js"]')!.dispatchEvent(new Event('error'));
  await expect(first).rejects.toThrow('Unable to load the Cashfree checkout.');
  const retry = loadCashfree();
  const sdk = vi.fn();
  window.Cashfree = sdk;
  document.querySelector('script[src="https://sdk.cashfree.com/js/v3/cashfree.js"]')!.dispatchEvent(new Event('load'));
  expect(await retry).toBe(sdk);
});
