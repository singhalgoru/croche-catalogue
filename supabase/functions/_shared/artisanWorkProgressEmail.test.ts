// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { buildArtisanWorkProgressEmail, isWorkProgressEmailJob, sendArtisanWorkProgressEmail, type WorkProgressEmailJob } from './artisanWorkProgressEmail';

const job: WorkProgressEmailJob = {
  id: '00000000-0000-4000-8000-000000000001', kind: 'reminder', token: 'a'.repeat(64),
  recipientEmail: 'maker@example.test', expiresAt: '2099-12-01T00:00:00Z', progress: null,
  offer: { recipientName: '<Maker>', reference: '00000000-0000-4000-8000-000000000002', subject: 'Work offer',
    message: 'Please make it.', deliveryDate: '2099-11-01', courierCap: 50,
    items: [{ name: 'Hat & bag', quantity: 2, rateWithYarn: 100, rateWithoutYarn: 50, patternFilename: null }] },
};
const progress: WorkProgressEmailJob = { ...job, kind: 'progress', token: null, expiresAt: null,
  recipientEmail: 'info@luviacreations.com', progress: {
    id: '00000000-0000-4000-8000-000000000003', createdAt: '2026-12-18T00:00:00Z',
    details: { completedQuantities: [1], status: 'help_needed', expectedDate: null, comment: '<script>Need blue yarn</script>' },
  } };
afterEach(() => vi.unstubAllGlobals());
it('renders a private progress link and escapes artisan and product names', () => {
  const email = buildArtisanWorkProgressEmail(job);
  expect(email.html).toContain('&lt;Maker&gt;');
  expect(email.html).toContain('Hat &amp; bag');
  expect(email.html).toContain(`/artisans/#progress=${job.token}`);
  expect(email.text).toContain('2099-11-01');
  expect(email.text).toContain('Anyone with the link can submit');
  expect(email.text).toContain('does not mark your work complete');
});
it('sends progress and challenges to the fixed admin inbox without exposing a private link', async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: 'provider-id' })));
  vi.stubGlobal('fetch', fetcher);
  expect(isWorkProgressEmailJob(progress)).toBe(true);
  await expect(sendArtisanWorkProgressEmail(progress, 'test-key')).resolves.toBe('provider-id');
  const email = JSON.parse(fetcher.mock.calls[0]![1].body);
  expect(email.to).toEqual(['info@luviacreations.com']);
  expect(email.text).toContain('1 / 2 units completed');
  expect(email.text).toContain('Status: Help needed');
  expect(email.html).toContain('&lt;script&gt;Need blue yarn&lt;/script&gt;');
  expect(email.html).not.toContain('<script>');
  expect(email.text).not.toContain('#progress=');
  expect(fetcher.mock.calls[0]![1].headers['Idempotency-Key']).toBe(`artisan-work-progress-${job.id}`);
});
it('refuses expired links, wrong recipients and out-of-range or malformed progress', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  for (const invalid of [
    { ...job, token: 'bad' }, { ...job, expiresAt: '2020-01-01T00:00:00Z' },
    { ...progress, recipientEmail: 'outsider@example.test' },
    { ...progress, progress: { ...progress.progress, details: { ...progress.progress.details, completedQuantities: [3] } } },
    { ...progress, progress: { ...progress.progress, details: { ...progress.progress.details, completedQuantities: [-1] } } },
    { ...progress, progress: { ...progress.progress, details: { ...progress.progress.details, comment: '' } } },
  ]) expect(isWorkProgressEmailJob(invalid)).toBe(false);
  await expect(sendArtisanWorkProgressEmail({ ...job, expiresAt: '2020-01-01T00:00:00Z' }, 'test-key')).rejects.toThrow('email not sent');
  expect(fetcher).not.toHaveBeenCalled();
});
it('surfaces provider rejection and ambiguous receipts instead of claiming acceptance', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(new Response('{}', { status: 429 })).mockResolvedValueOnce(new Response('{}'));
  vi.stubGlobal('fetch', fetcher);
  await expect(sendArtisanWorkProgressEmail(job, 'test-key')).rejects.toThrow('HTTP 429');
  await expect(sendArtisanWorkProgressEmail(job, 'test-key')).rejects.toThrow('could not be confirmed');
});
