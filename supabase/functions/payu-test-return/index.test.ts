// @vitest-environment node
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

let handle: (request: Request) => Response;
let origin: string | undefined;
beforeAll(async () => {
  vi.stubGlobal('Deno', {
    env: { get: () => origin }, serve: (fn: typeof handle) => { handle = fn; },
  });
  await import('./index');
});
afterAll(() => vi.unstubAllGlobals());

it('returns to the admin sandbox without trusting callback parameters', () => {
  const response = handle(new Request('https://example.test', { method: 'POST', body: 'status=success' }));
  expect(response.status).toBe(303);
  expect(response.headers.get('Location')).toBe('https://luviacreations.com/?payu_test_return=1#admin');
  expect(handle(new Request('https://example.test')).status).toBe(405);
});

it('rejects unapproved redirect origins', () => {
  origin = 'https://other.example';
  expect(handle(new Request('https://example.test', { method: 'POST' })).status).toBe(500);
  origin = 'http://localhost:5173';
  expect(handle(new Request('https://example.test', { method: 'POST' })).headers.get('Location'))
    .toBe('http://localhost:5173/?payu_test_return=1#admin');
});
