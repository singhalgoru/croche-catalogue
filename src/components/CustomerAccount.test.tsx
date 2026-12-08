import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import CustomerAccount from './CustomerAccount';
import { fetchCustomerAccount, registerCustomerEmail, confirmCustomerEmail, sendCustomerPasswordReset, fetchWelcomeOffer, fetchCustomerProfile,
  signInCustomerWithPassword, setCustomerPassword, validateCustomerPassword, fetchCustomerAddresses } from '../services/customer';

vi.mock('../lib/supabaseConfig', () => ({ loadSupabase: async () => null }));
vi.mock('../services/customer', () => ({
  fetchCustomerAccount: vi.fn(), registerCustomerEmail: vi.fn(), confirmCustomerEmail: vi.fn(),
  sendCustomerPasswordReset: vi.fn(), fetchWelcomeOffer: vi.fn(), emailWelcomeCoupon: vi.fn(),
  signOutCustomer: vi.fn(), fetchCustomerProfile: vi.fn(), signInCustomerWithPassword: vi.fn(), setCustomerPassword: vi.fn(), changeCustomerPassword: vi.fn(),
  validateCustomerPassword: vi.fn(), fetchCustomerAddresses: vi.fn(), saveCustomerAddress: vi.fn(), deleteCustomerAddress: vi.fn(),
}));
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(fetchCustomerAccount).mockResolvedValue(null);
  vi.mocked(sendCustomerPasswordReset).mockResolvedValue(undefined);
  vi.mocked(registerCustomerEmail).mockResolvedValue(undefined);
  vi.mocked(confirmCustomerEmail).mockResolvedValue(undefined);
  vi.mocked(fetchWelcomeOffer).mockResolvedValue({ enabled: false, percent: 10, maxDiscountRupees: 100, minimumSubtotalRupees: 500, validDays: 30 });
  vi.mocked(fetchCustomerProfile).mockResolvedValue(null);
  vi.mocked(fetchCustomerAddresses).mockResolvedValue([]);
  vi.mocked(validateCustomerPassword).mockImplementation((value, confirmation = value) => value === confirmation ? null : 'Passwords do not match.');
  vi.mocked(signInCustomerWithPassword).mockResolvedValue(undefined);
  vi.mocked(setCustomerPassword).mockResolvedValue(undefined);
});
afterEach(cleanup);

it('does not flash sign-in controls while opening an already signed-in account', async () => {
  let resolveAccount!: (value: string | null) => void;
  vi.mocked(fetchCustomerAccount).mockReturnValue(new Promise(resolve => { resolveAccount = resolve; }));
  render(<CustomerAccount canSignUp signedIn initialMode="signin" />);
  expect(screen.getByRole('status').textContent).toContain('Loading your account');
  expect(screen.queryByRole('form', { name: 'Customer sign in' })).toBeNull();
  await act(async () => { resolveAccount('buyer@example.test'); });
  expect(await screen.findByText('Your addresses')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Request account deletion' }).getAttribute('href')).toBe('/account-deletion/');
  expect(screen.queryByRole('form', { name: 'Customer sign in' })).toBeNull();
});

it('shows session-loading failures instead of a sign-in form for a known signed-in customer', async () => {
  vi.mocked(fetchCustomerAccount).mockRejectedValue(new Error('Unable to restore account.'));
  render(<CustomerAccount canSignUp signedIn />);
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Unable to restore account.');
  expect(screen.queryByRole('form', { name: 'Customer signup' })).toBeNull();
});

it('emails a password reset link with visible confirmation', async () => {
  render(<CustomerAccount canSignUp={false} />);
  expect(screen.queryByRole('button', { name: 'Create account' })).toBeNull();
  fireEvent.change(screen.getByLabelText('Account email'), { target: { value: 'buyer@example.test' } });
  fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
  expect(screen.queryByLabelText('Password')).toBeNull();
  expect(sendCustomerPasswordReset).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
  expect(await screen.findByRole('status')).toHaveProperty('textContent', expect.stringContaining('password reset link is on its way'));
  expect(sendCustomerPasswordReset).toHaveBeenCalledWith('buyer@example.test');
});

it('makes selecting sign-in visibly change the form and focus the email', () => {
  render(<CustomerAccount canSignUp />);
  const signIn = within(screen.getByLabelText('Account options')).getByRole('button', { name: 'Sign in' });
  fireEvent.click(signIn);
  expect(signIn.getAttribute('aria-pressed')).toBe('true');
  expect(document.activeElement).toBe(screen.getByLabelText('Account email'));
  expect(screen.getByLabelText('Password').getAttribute('autocomplete')).toBe('current-password');
  expect(screen.queryByLabelText('Confirm password')).toBeNull();
});

it('shows email-provider failures explicitly', async () => {
  vi.mocked(sendCustomerPasswordReset).mockRejectedValue(new Error('Email provider is unavailable.'));
  render(<CustomerAccount canSignUp={false} />);
  fireEvent.change(screen.getByLabelText('Account email'), { target: { value: 'buyer@example.test' } });
  fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
  fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Email provider is unavailable.');
  expect(screen.queryByRole('status')).toBeNull();
});

it('does not claim verification succeeded when the account is still unverified', async () => {
  render(<CustomerAccount canSignUp initialEmail="buyer@example.test" initialDetails={{
    name: 'Buyer', phone: '9876543210', email: 'buyer@example.test', addressLine1: '12 Test Street',
    addressLine2: '', city: 'Delhi', state: 'Delhi', pincode: '110001',
  }} />);
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Crochet2026' } });
  fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'Crochet2026' } });
  fireEvent.click(within(screen.getByRole('form', { name: 'Customer signup' })).getByRole('button', { name: 'Create account' }));
  await screen.findByLabelText('Email verification code');
  fireEvent.change(screen.getByLabelText('Email verification code'), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Verify email' }));
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', expect.stringContaining('not complete'));
  expect(screen.queryByText(/Your email is verified/)).toBeNull();
});

it('motivates signup with a short reward message', async () => {
  vi.mocked(fetchWelcomeOffer).mockResolvedValue({ enabled: true, percent: 10, maxDiscountRupees: 100, minimumSubtotalRupees: 500, validDays: 30 });
  render(<CustomerAccount canSignUp />);
  expect(await screen.findByText('Sign up and get 10% off your first order. Minimum spend, discount cap and expiry apply; review the welcome offer at checkout.')).toBeTruthy();
  expect(screen.queryByText(/minimum items subtotal/)).toBeNull();
});

it('does not promise a signup reward when the offer is disabled', async () => {
  render(<CustomerAccount canSignUp />);
  await screen.findByText('Optional email account');
  expect(screen.queryByText(/Sign up and get/)).toBeNull();
});

const signupDetails = { name: 'Buyer', phone: '9876543210', email: 'buyer@example.test', addressLine1: '12 Test Street',
  addressLine2: '', city: 'Delhi', state: 'Delhi', pincode: '110001' };
it('sends the chosen password with signup and blocks mismatched confirmation', async () => {
  render(<CustomerAccount canSignUp initialEmail="buyer@example.test" initialDetails={signupDetails} />);
  const form = screen.getByRole('form', { name: 'Customer signup' });
  expect(screen.getByLabelText('Password').getAttribute('autocomplete')).toBe('new-password');
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Crochet2026' } });
  fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'Crochet2027' } });
  fireEvent.click(within(form).getByRole('button', { name: 'Create account' }));
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Passwords do not match.');
  expect(registerCustomerEmail).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'Crochet2026' } });
  fireEvent.click(within(form).getByRole('button', { name: 'Create account' }));
  expect(await screen.findByRole('status')).toHaveProperty('textContent', expect.stringContaining('activation link'));
  expect(registerCustomerEmail).toHaveBeenCalledWith(signupDetails, 'Crochet2026');
});
it('signs in with email and password', async () => {
  render(<CustomerAccount canSignUp initialMode="signin" />);
  fireEvent.change(screen.getByLabelText('Account email'), { target: { value: 'buyer@example.test' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Crochet2026' } });
  fireEvent.click(within(screen.getByRole('form', { name: 'Customer sign in' })).getByRole('button', { name: 'Sign in' }));
  expect(await screen.findByRole('status')).toHaveProperty('textContent', expect.stringContaining('Signed in'));
  expect(signInCustomerWithPassword).toHaveBeenCalledWith('buyer@example.test', 'Crochet2026');
  expect(sendCustomerPasswordReset).not.toHaveBeenCalled();
});
it('shows address details, My orders and Change password without inline history', async () => {
  vi.mocked(fetchCustomerAccount).mockResolvedValue('buyer@example.test');
  vi.mocked(fetchCustomerProfile).mockResolvedValue(signupDetails);
  vi.mocked(fetchCustomerAddresses).mockResolvedValue([{ id: 'address', details: signupDetails, isDefault: true }]);
  const onContinue = vi.fn();
  render(<CustomerAccount canSignUp onContinue={onContinue} accountName="Buyer" />);
  expect(await screen.findByText('12 Test Street, Delhi, Delhi, 110001, India')).toBeTruthy();
  const greeting = screen.getByText('Hello, Buyer');
  const email = screen.getByText('Signed-in email:').parentElement!;
  expect(greeting.compareDocumentPosition(email) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByRole('link', { name: 'My orders' }).getAttribute('href')).toBe('/?account=orders');
  expect(screen.queryByRole('region', { name: 'Your orders' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Set or change password' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Change password' })).toBeTruthy();
  expect(screen.getByText('Signed-in email:').parentElement?.textContent).toContain('buyer@example.test');
  expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
  expect(screen.queryByText(/Verified email:/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Continue to delivery details' }));
  expect(onContinue).toHaveBeenCalledWith(signupDetails);
});
it('does not show a greeting for a signed-out customer', async () => {
  render(<CustomerAccount canSignUp accountName="Buyer" />);
  await screen.findByText('Optional email account');
  expect(screen.queryByText('Hello, Buyer')).toBeNull();
});
it('offers guest checkout and states that guests lose the welcome reward', async () => {
  vi.mocked(fetchWelcomeOffer).mockResolvedValue({ enabled: true, percent: 10, maxDiscountRupees: 100, minimumSubtotalRupees: 500, validDays: 30 });
  const onGuest = vi.fn();
  render(<CustomerAccount canSignUp onGuest={onGuest} />);
  expect(await screen.findByText(/Guest orders do not receive the one-time welcome reward \(10% off/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Continue as guest' }));
  expect(onGuest).toHaveBeenCalled();
});