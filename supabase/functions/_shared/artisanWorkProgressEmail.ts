import { isWorkOffer, type WorkOffer } from './artisanWorkEmail.ts';

export interface WorkProgressDetails {
  completedQuantities: number[];
  status: 'on_track' | 'help_needed' | 'delayed';
  expectedDate: string | null;
  comment: string;
}
export interface WorkProgressUpdate {
  id: string;
  details: WorkProgressDetails;
  createdAt: string;
}
export const workProgressLabels = { on_track: 'On track', help_needed: 'Help needed', delayed: 'Delayed' };
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const uuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value);
const date = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
export function isWorkProgressDetails(value: unknown): value is WorkProgressDetails {
  return record(value) && Array.isArray(value.completedQuantities)
    && value.completedQuantities.length > 0 && value.completedQuantities.length <= 10
    && value.completedQuantities.every((quantity: unknown) => typeof quantity === 'number' && Number.isInteger(quantity)
      && quantity >= 0 && quantity <= 99999)
    && (value.status === 'on_track' || value.status === 'help_needed' || value.status === 'delayed')
    && (value.expectedDate === null || date(value.expectedDate))
    && typeof value.comment === 'string' && value.comment.length <= 2000
    && (value.status === 'on_track' || value.comment.trim().length > 0);
}
export function isWorkProgressUpdate(value: unknown): value is WorkProgressUpdate {
  return record(value) && uuid(value.id) && isWorkProgressDetails(value.details)
    && typeof value.createdAt === 'string' && !Number.isNaN(Date.parse(value.createdAt));
}
export function progressMatchesItems(details: WorkProgressDetails, items: { quantity: number }[]): boolean {
  return details.completedQuantities.length === items.length
    && details.completedQuantities.every((quantity, index) => quantity <= items[index]!.quantity);
}

export type WorkProgressEmailJob = {
  id: string;
  offer: WorkOffer;
  recipientEmail: string;
} & ({ kind: 'reminder'; token: string; expiresAt: string; progress: null }
  | { kind: 'progress'; token: null; expiresAt: null; progress: WorkProgressUpdate });

export function isWorkProgressEmailJob(value: unknown): value is WorkProgressEmailJob {
  if (!record(value) || !uuid(value.id) || !isWorkOffer(value.offer)
    || typeof value.recipientEmail !== 'string' || value.recipientEmail.length > 254
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.recipientEmail)) return false;
  return value.kind === 'reminder'
    ? typeof value.token === 'string' && /^[a-f0-9]{64}$/.test(value.token)
      && typeof value.expiresAt === 'string' && Date.parse(value.expiresAt) > Date.now() && value.progress === null
    : value.kind === 'progress' && value.token === null && value.expiresAt === null
      && value.recipientEmail === 'info@luviacreations.com' && isWorkProgressUpdate(value.progress)
      && progressMatchesItems(value.progress.details, value.offer.items);
}
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);

export function buildArtisanWorkProgressEmail(job: WorkProgressEmailJob) {
  const { offer } = job;
  const title = job.kind === 'reminder' ? 'How is your Luvia work going?' : `Artisan progress: ${workProgressLabels[job.progress.details.status]}`;
  const items = offer.items.map((item, index) => `${item.name}: ${job.kind === 'progress'
    ? `${job.progress.details.completedQuantities[index]} / ${item.quantity} units completed` : `${item.quantity} units assigned`}`).join('\n');
  const body = job.kind === 'reminder'
    ? `Hello ${offer.recipientName},\n\nPlease share your progress and let us know if you need help, materials or more time.\n\n${items}\nDelivery date: ${offer.deliveryDate}\n\nShare your progress: https://luviacreations.com/artisans/#progress=${job.token}\n\nThis private link expires ${job.expiresAt.slice(0, 10)}. Anyone with the link can submit updates; do not share it. Submitting progress does not mark your work complete. For urgent help, reply to this email.`
    : `${offer.recipientName} submitted a work update.\nAssignment: ${offer.subject}\nDelivery date: ${offer.deliveryDate}\nStatus: ${workProgressLabels[job.progress.details.status]}\n\n${items}\nExpected completion: ${job.progress.details.expectedDate ?? 'Not provided'}\nComments / challenges:\n${job.progress.details.comment || 'None reported.'}\n\nSubmitted at: ${job.progress.createdAt}\nAssignment reference: ${offer.reference}\n\nReview the saved update in Admin > Artisans > Assign work. This update does not complete the assignment or approve product quality.`;
  const subject = job.kind === 'reminder' ? `Work progress reminder - due ${offer.deliveryDate}`
    : `${title} - ${offer.recipientName.replace(/[\r\n]/g, ' ')}`;
  return { subject, text: body,
    html: `<!doctype html><html lang="en"><body style="background:#fffaf0;color:#5d4037;font-family:Arial,sans-serif;padding:24px"><div style="max-width:640px;margin:auto;background:white;border-radius:16px;padding:24px"><img src="https://luviacreations.com/images/luvia-pattern-logo.jpg" width="100" height="100" alt="Luvia Creations"><h1>${escapeHtml(title)}</h1><p style="white-space:pre-wrap">${escapeHtml(body)}</p>${job.kind === 'reminder' ? `<a href="https://luviacreations.com/artisans/#progress=${job.token}" style="display:inline-block;background:#5d4037;color:#fffaf0;border-radius:24px;padding:14px 20px;text-decoration:none">Share progress or ask for help</a>` : ''}</div></body></html>` };
}
export async function sendArtisanWorkProgressEmail(job: WorkProgressEmailJob, apiKey: string): Promise<string> {
  if (!isWorkProgressEmailJob(job)) throw new Error('Invalid or expired work progress email; email not sent.');
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json',
      'Idempotency-Key': `artisan-work-progress-${job.id}` },
    signal: AbortSignal.timeout(12000),
    body: JSON.stringify({ from: 'Luvia Creations <onboarding@luviacreations.com>', to: [job.recipientEmail],
      reply_to: 'info@luviacreations.com', ...buildArtisanWorkProgressEmail(job) }),
  });
  if (!response.ok) throw new Error(`Work progress email provider returned HTTP ${response.status}.`);
  const receipt: unknown = await response.json();
  if (!record(receipt) || typeof receipt.id !== 'string' || !receipt.id) throw new Error('Work progress email acceptance could not be confirmed.');
  return receipt.id;
}
