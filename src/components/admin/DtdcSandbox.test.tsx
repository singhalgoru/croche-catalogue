import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import DtdcSandbox from './DtdcSandbox';
import { bookDtdcTest, clearDtdcTest, listDtdcTests, trackDtdcTest } from '../../services/dtdcSandbox';
import { quoteDtdcRate } from '../../services/dtdcRateQuote';

vi.mock('../../services/dtdcSandbox', () => ({
  bookDtdcTest: vi.fn(), clearDtdcTest: vi.fn(), labelDtdcTest: vi.fn(), listDtdcTests: vi.fn(), trackDtdcTest: vi.fn(),
}));
vi.mock('../../services/dtdcRateQuote', () => ({ quoteDtdcRate: vi.fn() }));
beforeEach(() => vi.clearAllMocks());
afterEach(() => { cleanup(); vi.resetAllMocks(); });
const open = () => fireEvent.click(screen.getByText('DTDC sandbox tests'));

it('requires confirmation before creating a synthetic booking', async () => {
  vi.mocked(listDtdcTests).mockResolvedValue([]);
  vi.mocked(bookDtdcTest).mockResolvedValue();
  render(<DtdcSandbox />);
  open();
  await screen.findByText('No DTDC test bookings yet.');
  const button = screen.getByRole('button', { name: 'Create test booking' });
  expect(button).toHaveProperty('disabled', true);
  fireEvent.click(screen.getByRole('checkbox', { name: /synthetic test shipment/ }));
  fireEvent.click(button);
  await waitFor(() => expect(bookDtdcTest).toHaveBeenCalledOnce());
  expect((await screen.findByRole('status')).textContent).toContain('not a customer order');
});

it('blocks new bookings and requires explicit reconciliation for uncertain results', async () => {
  vi.mocked(listDtdcTests).mockResolvedValue([{ id: 'test-id', customer_reference: 'test-ref',
    state: 'review', awb: null, created_at: '2026-01-01T00:00:00Z' }]);
  vi.mocked(clearDtdcTest).mockResolvedValue();
  render(<DtdcSandbox />);
  open();
  await screen.findByText('Reference: test-ref');
  expect(screen.getByRole('button', { name: 'Create test booking' })).toHaveProperty('disabled', true);
  const clear = screen.getByRole('button', { name: 'Clear reconciled test' });
  expect(clear).toHaveProperty('disabled', true);
  fireEvent.click(screen.getByRole('checkbox', { name: /checked DTDC/ }));
  fireEvent.click(clear);
  await waitFor(() => expect(clearDtdcTest).toHaveBeenCalledWith('test-id'));
});

it('shows provider errors and tracking status', async () => {
  vi.mocked(listDtdcTests).mockResolvedValue([{ id: 'test-id', customer_reference: 'test-ref',
    state: 'booked', awb: 'AWB123', created_at: '2026-01-01T00:00:00Z' }]);
  vi.mocked(trackDtdcTest).mockRejectedValueOnce(new Error('Tracking unavailable')).mockResolvedValueOnce('Booked');
  render(<DtdcSandbox />);
  open();
  const track = await screen.findByRole('button', { name: 'Track test shipment' });
  fireEvent.click(track);
  expect((await screen.findByRole('alert')).textContent).toContain('Tracking unavailable');
  fireEvent.click(track);
  expect((await screen.findByRole('status')).textContent).toContain('Booked');
});

it.each(['', '0', '1000'])('requires confirmation and displays the live quote with COD input "%s"', async codAmount => {
  vi.mocked(listDtdcTests).mockResolvedValue([]);
  vi.mocked(quoteDtdcRate).mockResolvedValue({ status: true, serviceCode: [{ serviceCode: 'P7X', totalAmount: '123.00' }] });
  render(<DtdcSandbox />);
  open();
  await screen.findByText('No DTDC test bookings yet.');

  const submit = screen.getByRole('button', { name: 'Get live rate quote' });
  expect(submit).toHaveProperty('disabled', true);
  fireEvent.change(screen.getByLabelText('Origin pincode'), { target: { value: '500032' } });
  fireEvent.change(screen.getByLabelText('Destination pincode'), { target: { value: '400001' } });
  fireEvent.change(screen.getByLabelText('Weight (kg)'), { target: { value: '0.5' } });
  fireEvent.change(screen.getByLabelText('Invoice value (INR)'), { target: { value: '1100' } });
  const bookingDate = screen.getByLabelText('Expected booking date');
  const today = bookingDate.getAttribute('min');
  expect(today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  fireEvent.change(bookingDate, { target: { value: '2000-01-01' } });
  expect(bookingDate).toHaveProperty('validity.rangeUnderflow', true);
  fireEvent.change(bookingDate, { target: { value: today } });
  const codInput = screen.getByLabelText('COD amount (INR; 0 for prepaid)');
  fireEvent.change(codInput, { target: { value: codAmount } });
  expect(codInput).toHaveProperty('validity.valid', true);
  fireEvent.click(screen.getByRole('checkbox', { name: /production rate API/ }));
  fireEvent.click(submit);

  await waitFor(() => expect(quoteDtdcRate).toHaveBeenCalledWith(expect.objectContaining({
    originPincode: '500032', destPincode: '400001', weight: 0.5, invoiceValue: 1100, pieces: 1,
    expectedBookingDate: today, insured: 'N', codAmount: Number(codAmount),
  })));
  expect((await screen.findByRole('status')).textContent).toContain('P7X');
});
