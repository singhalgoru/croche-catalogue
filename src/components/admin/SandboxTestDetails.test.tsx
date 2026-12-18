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

it.each([
  ['Razorpay', 'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET'],
  ['PayU', 'PAYU_TEST_ENABLED', 'PAYU_TEST_SALT'],
  ['CCAvenue', 'CCAVENUE_TEST_ENABLED', 'CCAVENUE_TEST_WORKING_KEY'],
  ['PhonePe', 'PHONEPE_TEST_ENABLED', 'PHONEPE_TEST_CLIENT_VERSION'],
  ['Cashfree', 'CASHFREE_TEST_ENABLED', 'CASHFREE_TEST_CLIENT_SECRET'],
  ['Easebuzz', 'EASEBUZZ_TEST_ENABLED', 'EASEBUZZ_TEST_SALT'],
] as const)('shows required Supabase test secrets for %s', (gateway, first, last) => {
  render(<SandboxTestDetails gateway={gateway} />);
  expect(screen.getByText(new RegExp(first))).toBeTruthy();
  expect(screen.getByText(new RegExp(last))).toBeTruthy();
  expect(screen.getByText(/Before running this test/)).toBeTruthy();
});

it('does not invent a CCAvenue test card', () => {
  render(<SandboxTestDetails gateway="CCAvenue" />);
  expect(screen.getByText(/Obtain the test card details from CCAvenue/)).toBeTruthy();
});
