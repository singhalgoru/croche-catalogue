// @vitest-environment node
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

let handle: (request: Request) => Response;
beforeAll(async () => {
  vi.stubGlobal('Deno', { serve: (handler: typeof handle) => { handle = handler; } });
  await import('./index');
});
afterAll(() => vi.unstubAllGlobals());

it('redirects an Easebuzz POST to the admin sandbox without trusting its contents', () => {
  const response = handle(new Request('https://example.test', { method: 'POST', body: 'status=success' }));
  expect(response.status).toBe(303);
  expect(response.headers.get('Location')).toBe('https://luviacreations.com/?easebuzz_test_return=1#admin');
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  expect(handle(new Request('https://example.test')).status).toBe(405);
});
