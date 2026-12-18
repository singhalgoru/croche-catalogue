import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ArtisanWorkProgress from './ArtisanWorkProgress';
import { readWorkProgress, submitWorkProgress } from '../services/artisanWork';

vi.mock('../services/artisanWork', () => ({ readWorkProgress: vi.fn(), submitWorkProgress: vi.fn() }));
const token = 'a'.repeat(64);
const assignment = { assignmentId: '00000000-0000-4000-8000-000000000001', recipientName: 'Maker', subject: 'Crochet flowers',
  deliveryDate: '2099-12-01', completedAt: null, items: [{ name: 'Flower', quantity: 5 }], latestUpdate: null };
beforeEach(() => {
  vi.clearAllMocks();
  history.replaceState(null, '', `/artisans/#progress=${token}`);
  vi.mocked(readWorkProgress).mockResolvedValue(assignment);
  vi.mocked(submitWorkProgress).mockResolvedValue();
});
afterEach(cleanup);
it('saves cumulative quantities and challenges without completing work', async () => {
  render(<ArtisanWorkProgress />);
  fireEvent.change(await screen.findByLabelText('Flower - completed out of 5'), { target: { value: '2' } });
  fireEvent.change(screen.getByLabelText('How is the work going?'), { target: { value: 'help_needed' } });
  fireEvent.change(screen.getByLabelText('Comments, challenges or materials needed'), { target: { value: 'Need blue yarn.' } });
  fireEvent.change(screen.getByLabelText('Expected completion date (optional)'), { target: { value: '2099-12-02' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send progress update' }));
  await screen.findByText(/Update saved/);
  expect(submitWorkProgress).toHaveBeenCalledWith(token, expect.any(String), {
    completedQuantities: [2], status: 'help_needed', expectedDate: '2099-12-02', comment: 'Need blue yarn.',
  });
  expect(screen.getByText(/does not close the assignment/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Send progress update' })).toBeNull();
});
it('retries the identical request after uncertainty and never claims an unsaved update succeeded', async () => {
  vi.mocked(submitWorkProgress).mockRejectedValueOnce(new Error('Network failed'));
  render(<ArtisanWorkProgress />);
  fireEvent.click(await screen.findByRole('button', { name: 'Send progress update' }));
  await screen.findByText('Network failed');
  expect(screen.queryByText(/Update saved/)).toBeNull();
  expect(screen.getByLabelText('Flower - completed out of 5').closest('fieldset')?.disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Retry same update' }));
  await screen.findByText(/Update saved/);
  expect(vi.mocked(submitWorkProgress).mock.calls[0]).toEqual(vi.mocked(submitWorkProgress).mock.calls[1]);
});
it('blocks excessive quantities and requires a description when asking for help', async () => {
  render(<ArtisanWorkProgress />);
  const quantity = await screen.findByLabelText('Flower - completed out of 5');
  fireEvent.change(quantity, { target: { value: '6' } });
  fireEvent.submit(screen.getByRole('button', { name: 'Send progress update' }).closest('form')!);
  expect(screen.getByRole('alert').textContent).toContain('assigned quantity');
  fireEvent.change(quantity, { target: { value: '1' } });
  fireEvent.change(screen.getByLabelText('How is the work going?'), { target: { value: 'help_needed' } });
  fireEvent.submit(screen.getByRole('button', { name: 'Send progress update' }).closest('form')!);
  expect(screen.getByRole('alert').textContent).toContain('describe the challenge');
  expect(submitWorkProgress).not.toHaveBeenCalled();
});
it('keeps invalid links and completed assignments read-only', async () => {
  vi.mocked(readWorkProgress).mockRejectedValueOnce(new Error('Invalid or expired progress link.'));
  const first = render(<ArtisanWorkProgress />);
  await screen.findByRole('alert');
  expect(screen.queryByRole('button', { name: 'Send progress update' })).toBeNull();
  first.unmount();
  vi.mocked(readWorkProgress).mockResolvedValue({ ...assignment, completedAt: '2026-12-18T00:00:00Z' });
  render(<ArtisanWorkProgress />);
  await screen.findByText(/No further updates are needed/);
  expect(screen.queryByRole('button', { name: 'Send progress update' })).toBeNull();
});
it('starts from saved cumulative quantities so subsequent reports do not lose previous work', async () => {
  vi.mocked(readWorkProgress).mockResolvedValue({ ...assignment, latestUpdate: {
    id: '00000000-0000-4000-8000-000000000002', createdAt: '2026-12-18T00:00:00Z',
    details: { completedQuantities: [3], status: 'on_track', expectedDate: '2099-12-02', comment: '' },
  } });
  render(<ArtisanWorkProgress />);
  await waitFor(() => expect((screen.getByLabelText('Flower - completed out of 5') as HTMLInputElement).value).toBe('3'));
  expect((screen.getByLabelText('Expected completion date (optional)') as HTMLInputElement).value).toBe('2099-12-02');
});
