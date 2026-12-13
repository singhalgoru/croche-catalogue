import { beforeEach, expect, it, vi } from 'vitest';
import { downloadAdminDocument, uploadAdminDocument, validateDocument } from './adminDocuments';

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('../lib/supabaseConfig', () => ({ loadSupabase: async () => ({ functions: { invoke: mocks.invoke } }) }));

beforeEach(() => vi.clearAllMocks());

it('enforces the exact 10 MiB limit and supported filename/type combinations', () => {
  expect(() => validateDocument(new File([new Uint8Array(10 * 1024 * 1024)], 'guide.pdf', { type: 'application/pdf' }))).not.toThrow();
  for (const file of [
    new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'guide.pdf', { type: 'application/pdf' }),
    new File([], 'empty.pdf', { type: 'application/pdf' }),
    new File(['data'], 'guide.pdf', { type: 'image/png' }),
    new File(['data'], 'guide.exe', { type: 'application/pdf' }),
    new File(['data'], 'guide\n.pdf', { type: 'application/pdf' }),
  ]) expect(() => validateDocument(file)).toThrow();
});

it('does not upload when folder validation fails and surfaces unconfirmed uploads', async () => {
  const file = new File(['%PDF-1.7'], 'guide.pdf', { type: 'application/pdf' });
  await expect(uploadAdminDocument('../private', file)).rejects.toThrow('valid folder');
  expect(mocks.invoke).not.toHaveBeenCalled();
  mocks.invoke.mockResolvedValue({ data: { uploaded: false }, error: null });
  await expect(uploadAdminDocument('flowers', file)).rejects.toThrow('not confirmed');
});

it('rejects incomplete private downloads instead of presenting them as valid documents', async () => {
  mocks.invoke.mockResolvedValue({ data: new Blob(['short']), error: null });
  await expect(downloadAdminDocument({ id: 'one', folder: 'roses', filename: 'guide.pdf',
    media_type: 'application/pdf', size_bytes: 10, status: 'available' })).rejects.toThrow('incomplete');
});
