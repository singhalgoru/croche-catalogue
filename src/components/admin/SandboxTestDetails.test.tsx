import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import SandboxTestDetails from './SandboxTestDetails';

afterEach(cleanup);

it.each([
  ['Razorpay', '4100 2800 0000 1007', 'razorpay.com'],
  ['PayU', '5123 4567 8901 2346', 'docs.payu.in'],
  ['PhonePe', '4208 5851 9011 6667', 'developer.phonepe.com'],
  ['Cashfree', '4576 2389 1277 1450', 'www.cashfree.com'],
] as const)('shows official %s sandbox card data with its source', (gateway, card, host) => {
  render(<SandboxTestDetails gateway={gateway} />);
  expect(screen.getByText(card, { exact: false })).toBeTruthy();
  expect(new URL((screen.getByRole('link', { name: 'Provider test data' }) as HTMLAnchorElement).href).hostname).toBe(host);
  expect(screen.getByText(/Use in sandbox only/)).toBeTruthy();
});

it('does not invent a CCAvenue test card', () => {
  render(<SandboxTestDetails gateway="CCAvenue" />);
  expect(screen.getByText(/Obtain the test card details from CCAvenue/)).toBeTruthy();
});
