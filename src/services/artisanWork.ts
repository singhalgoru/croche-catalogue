import { loadSupabase } from '../lib/supabaseConfig';
import { isWorkOffer, type WorkOffer } from '../../supabase/functions/_shared/artisanWorkEmail';
import { isWorkProgressUpdate, progressMatchesItems, type WorkProgressDetails, type WorkProgressUpdate } from '../../supabase/functions/_shared/artisanWorkProgressEmail';

export interface WorkProgressHistory {
  updates: (WorkProgressUpdate & { notificationSentAt: string | null; notificationError: string | null; notificationAttempts: number })[];
  reminders: { date: string; sentAt: string | null; error: string | null; attempts: number }[];
}
export interface WorkProgressAssignment {
  assignmentId: string;
  recipientName: string;
  subject: string;
  deliveryDate: string;
  completedAt: string | null;
  items: { name: string; quantity: number }[];
  latestUpdate: WorkProgressUpdate | null;
}

export interface WorkDraftItem {
  productId: string | null;
  name: string;
  quantity: number;
  rate: number;
  yarnBasis: 'with' | 'without';
  patternRevision: string | null;
}
export interface WorkDraft {
  recipientName: string;
  recipientEmail: string;
  subject: string;
  message: string;
  deliveryDate: string;
  courierCap: number;
  advancePercent: number;
  items: WorkDraftItem[];
}
export interface WorkAssignment {
  id: string;
  offer: WorkOffer;
  createdAt: string;
  acceptedAt: string | null;
  completedAt: string | null;
  expiresAt: string;
  offerSentAt: string | null;
  offerError: string | null;
  offerAttempts: number;
  confirmationSentAt: string | null;
  confirmationError: string | null;
  confirmationAttempts: number | null;
  progress?: WorkProgressHistory;
}
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const nullableString = (value: unknown): value is string | null => value === null || typeof value === 'string';
function isProgressHistory(value: unknown): value is WorkProgressHistory {
  return record(value) && Array.isArray(value.updates) && value.updates.every((update: unknown) =>
    record(update) && isWorkProgressUpdate(update) && nullableString(update.notificationSentAt)
    && nullableString(update.notificationError) && typeof update.notificationAttempts === 'number')
    && Array.isArray(value.reminders) && value.reminders.every((reminder: unknown) => record(reminder)
      && typeof reminder.date === 'string' && nullableString(reminder.sentAt) && nullableString(reminder.error)
      && typeof reminder.attempts === 'number');
}
async function rpc(name: string, args: Record<string, unknown>): Promise<unknown> {
  const db = await loadSupabase();
  if (!db) throw new Error('Work assignments require an online connection.');
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}
export async function createWorkAssignment(id: string, artisanId: string, draft: WorkDraft): Promise<void> {
  if (await rpc('create_artisan_work_assignment', { request_id: id, artisan_id: artisanId, draft }) !== id) {
    throw new Error('Assignment receipt could not be confirmed. Retry this same request.');
  }
}
export async function listWorkAssignments(artisanId: string): Promise<WorkAssignment[]> {
  const data = await rpc('list_artisan_work_assignments', { artisan_id: artisanId });
  if (!Array.isArray(data) || !data.every((item): item is WorkAssignment => record(item)
    && typeof item.id === 'string' && isWorkOffer(item.offer)
    && typeof item.createdAt === 'string' && typeof item.expiresAt === 'string'
    && [item.acceptedAt, item.completedAt, item.offerSentAt, item.offerError,
      item.confirmationSentAt, item.confirmationError].every(nullableString)
    && typeof item.offerAttempts === 'number'
    && (item.confirmationAttempts === null || typeof item.confirmationAttempts === 'number')
    && (item.progress === undefined || isProgressHistory(item.progress)))) {
    throw new Error('Invalid assignment history response.');
  }
  return data;
}
export async function completeWorkAssignment(id: string): Promise<void> {
  if (await rpc('complete_artisan_work_assignment', { assignment_id: id }) !== true) throw new Error('Completion could not be confirmed.');
}
export async function readWorkAssignment(token: string): Promise<{ offer: WorkOffer; acceptedAt: string | null; completedAt: string | null; expiresAt: string }> {
  const data = await rpc('read_artisan_work_assignment', { token });
  if (!record(data) || !isWorkOffer(data.offer) || !nullableString(data.acceptedAt)
    || !nullableString(data.completedAt) || typeof data.expiresAt !== 'string') throw new Error('Invalid assignment response.');
  return { offer: data.offer, acceptedAt: data.acceptedAt, completedAt: data.completedAt, expiresAt: data.expiresAt };
}
export async function acceptWorkAssignment(token: string): Promise<void> {
  if (await rpc('accept_artisan_work_assignment', { token }) !== true) throw new Error('Acceptance could not be confirmed. Retry this same link.');
}
export async function readWorkProgress(token: string): Promise<WorkProgressAssignment> {
  const data = await rpc('read_artisan_work_progress', { token });
  if (!record(data) || typeof data.assignmentId !== 'string' || typeof data.recipientName !== 'string'
    || typeof data.subject !== 'string' || typeof data.deliveryDate !== 'string' || !nullableString(data.completedAt)
    || !Array.isArray(data.items) || data.items.length === 0 || data.items.length > 10
    || !data.items.every((item: unknown): item is WorkProgressAssignment['items'][number] => record(item) && typeof item.name === 'string'
      && typeof item.quantity === 'number' && Number.isInteger(item.quantity) && item.quantity > 0)) {
    throw new Error('Invalid work progress response.');
  }
  const items = data.items;
  if (data.latestUpdate !== null && (!isWorkProgressUpdate(data.latestUpdate)
    || !progressMatchesItems(data.latestUpdate.details, items))) throw new Error('Invalid saved work progress response.');
  return { assignmentId: data.assignmentId, recipientName: data.recipientName, subject: data.subject,
    deliveryDate: data.deliveryDate, completedAt: data.completedAt, items, latestUpdate: data.latestUpdate };
}
export async function submitWorkProgress(token: string, id: string, details: WorkProgressDetails): Promise<void> {
  if (await rpc('submit_artisan_work_progress', { token, request_id: id, details }) !== id) {
    throw new Error('Progress receipt could not be confirmed. Retry this same update.');
  }
}
