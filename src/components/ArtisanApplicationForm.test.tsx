import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ArtisanApplicationForm from './ArtisanApplicationForm';
import content from '../content/artisanOnboarding.json';
import { hindiContent } from '../content/artisanOnboardingHindi';

const { check, submit, prepare, preparePhoto } = vi.hoisted(() => ({ check: vi.fn(), submit: vi.fn(), prepare: vi.fn(), preparePhoto: vi.fn() }));
vi.mock('../services/artisans', async importOriginal => ({
  ...await importOriginal<typeof import('../services/artisans')>(), checkArtisanInvitation: check, submitArtisanApplication: submit, prepareArtisanIdentity: prepare,
  prepareArtisanProfilePhoto: preparePhoto,
}));
const token = 'a'.repeat(64);
const identity = { documentType: 'masked_aadhaar', contentType: 'image/webp', consent: true, data: 'fixture' };
const selectIdentity = () => {
  fireEvent.change(screen.getByLabelText(/Government ID photo/),
    { target: { files: [new File(['synthetic'], 'id.jpg', { type: 'image/jpeg' })] } });
  fireEvent.click(screen.getByLabelText(/If I am providing Aadhaar/));
};
beforeEach(() => {
  vi.clearAllMocks(); window.history.replaceState(null, '', `/artisans/#invite=${token}`);
  check.mockResolvedValue('available'); submit.mockResolvedValue('saved-reference');
  prepare.mockResolvedValue(identity);
});
afterEach(() => { cleanup(); window.history.replaceState(null, '', '/'); });
it('switches languages without changing answers and submits original Hindi with contact preference', async () => {
  render(<ArtisanApplicationForm />);
  await screen.findByRole('form', { name: 'Artisan application' });
  fireEvent.change(screen.getByLabelText('Full name *'), { target: { value: 'परीक्षण कारीगर' } });
  fireEvent.change(screen.getByLabelText('Email for application updates *'), { target: { value: 'maker@example.test' } });
  fireEvent.change(screen.getByLabelText('Form language / फॉर्म की भाषा'), { target: { value: 'hi' } });
  const form = screen.getByRole('form', { name: 'कारीगर आवेदन' });
  expect(form.closest('[lang]')?.getAttribute('lang')).toBe('hi');
  expect(screen.getByLabelText('पूरा नाम *')).toHaveProperty('value', 'परीक्षण कारीगर');
  expect(screen.getByLabelText('आवेदन अपडेट के लिए ईमेल *')).toHaveProperty('value', 'maker@example.test');
  expect(screen.getByLabelText('डिलीवरी का पता *')).toHaveProperty('required', true);
  expect(screen.getByRole('heading', { name: 'एक सरकारी पहचान दस्तावेज (अनिवार्य)' })).toBeTruthy();
  fireEvent.change(screen.getByLabelText('डिलीवरी का पता *'), { target: { value: 'परीक्षण गली' } });
  expect(screen.getByRole('heading', { name: 'ऑनबोर्डिंग प्रक्रिया कैसे काम करती है' })).toBeTruthy();
  expect(screen.getByText('अपना आवेदन जमा करें')).toBeTruthy();
  expect(screen.getByText('ईमेल अपडेट पाएं')).toBeTruthy();
  for (const paragraph of hindiContent.dispatchTerms) expect(screen.getByText(paragraph)).toBeTruthy();
  expect(screen.getByText(hindiContent.privacy)).toBeTruthy();
  expect(screen.getByText(hindiContent.profilePrivacy)).toBeTruthy();
  fireEvent.change(screen.getByLabelText('पसंदीदा भाषा और संपर्क का समय *'), { target: { value: 'हिन्दी, शाम को' } });
  fireEvent.change(screen.getByLabelText('आप कौन-से उत्पाद और तकनीक बना सकते हैं *'), { target: { value: 'फूल और अमिगुरुमी खिलौने' } });
  fireEvent.change(screen.getByLabelText('Form language / फॉर्म की भाषा'), { target: { value: 'en' } });
  expect(screen.getByLabelText('Products and techniques you can make *')).toHaveProperty('value', 'फूल और अमिगुरुमी खिलौने');
  fireEvent.change(screen.getByLabelText('Form language / फॉर्म की भाषा'), { target: { value: 'hi' } });
  fireEvent.click(screen.getByLabelText(/मैंने सामग्री भेजने/));
  fireEvent.change(screen.getByLabelText('Form language / फॉर्म की भाषा'), { target: { value: 'en' } });
  selectIdentity();
  fireEvent.change(screen.getByLabelText('Form language / फॉर्म की भाषा'), { target: { value: 'hi' } });
  fireEvent.submit(form);
  expect(await screen.findByRole('region', { name: 'आवेदन की पुष्टि' })).toBeTruthy();
  expect(submit.mock.calls[0][0]).toMatchObject({ fullName: 'परीक्षण कारीगर', email: 'maker@example.test', address: 'परीक्षण गली', language: 'हिन्दी, शाम को', skills: 'फूल और अमिगुरुमी खिलौने' });
  expect(screen.getByRole('link', { name: 'WhatsApp पर काम का वीडियो साझा करें' })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'WhatsApp पर पहचान समीक्षा तय करें' })).toBeTruthy();
});
it('provides hover and accessible mobile guidance without changing field labels or requirements', async () => {
  render(<ArtisanApplicationForm />);
  await screen.findByRole('form', { name: 'Artisan application' });
  for (const field of content.fields.filter(item => item.hint)) {
    const input = screen.getByRole('textbox', { name: `${field.label}${field.required ? ' *' : ''}` });
    expect(input.getAttribute('title')).toBe(field.hint);
    expect(input.getAttribute('aria-describedby')).toBe(`artisan-${field.name}-hint`);
    expect(document.getElementById(`artisan-${field.name}-hint`)?.textContent).toBe(field.hint);
    expect(input.hasAttribute('required')).toBe(field.required);
  }
  expect(screen.getByRole('textbox', { name: 'Email for application updates *' }).getAttribute('type')).toBe('email');
  expect(screen.getByRole('textbox', { name: 'Public portfolio link (e.g. Instagram) (optional)' }).getAttribute('type')).toBe('url');
});
it('requires a valid invitation and displays no application for unavailable links', async () => {
  window.history.replaceState(null, '', '/artisans/');
  render(<ArtisanApplicationForm />);
  expect(screen.queryByRole('form')).toBeNull();
  expect(screen.getByRole('status').textContent).toContain('Applications are by invitation');
  expect(check).not.toHaveBeenCalled();
  expect(screen.queryByRole('link', { name: 'Share work video on WhatsApp' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Arrange ID review on WhatsApp' })).toBeNull();
});
it.each(['unavailable', 'submitted'])('does not expose the form for %s invitations', async status => {
  check.mockResolvedValue(status); render(<ArtisanApplicationForm />);
  await waitFor(() => expect(screen.queryByText('Checking your invitation...')).toBeNull());
  expect(screen.queryByRole('form')).toBeNull();
});
it('offers a retry instead of treating invitation check failures as valid', async () => {
  check.mockRejectedValueOnce(new Error('Offline')); render(<ArtisanApplicationForm />);
  expect((await screen.findByRole('alert')).textContent).toBe('Offline');
  fireEvent.click(screen.getByRole('button', { name: 'Retry invitation check' }));
  expect(await screen.findByRole('form')).toBeTruthy();
});
it('checks a new invitation when only the URL fragment changes', async () => {
  window.history.replaceState(null, '', '/artisans/');
  render(<ArtisanApplicationForm />);
  window.history.replaceState(null, '', `/artisans/#invite=${token}`);
  fireEvent(window, new HashChangeEvent('hashchange'));
  expect(await screen.findByRole('form', { name: 'Artisan application' })).toBeTruthy();
  expect(check).toHaveBeenCalledWith(token);
});
it('preserves details and request ID on a failed submission, then confirms persistence and clears the token', async () => {
  submit.mockRejectedValueOnce(new Error('Connection interrupted'));
  render(<ArtisanApplicationForm />);
  const form = await screen.findByRole('form', { name: 'Artisan application' });
  for (const field of content.fields.filter(item => item.required)) {
    fireEvent.change(screen.getByLabelText(new RegExp(field.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))), { target: { value: `Sample ${field.name}` } });
  }
  fireEvent.click(screen.getByLabelText(/I confirm I am 18/));
  fireEvent.click(screen.getByLabelText(/I confirm my details are accurate/));
  fireEvent.click(screen.getByLabelText(/I have read and acknowledge the material dispatch/));
  selectIdentity();
  fireEvent.submit(form);
  expect((await screen.findByRole('alert')).textContent).toBe('Connection interrupted');
  expect(screen.getByLabelText(/Full name/)).toHaveProperty('value', 'Sample fullName');
  expect(screen.queryByRole('link', { name: 'Share work video on WhatsApp' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Arrange ID review on WhatsApp' })).toBeNull();
  fireEvent.submit(form);
  expect((await screen.findByRole('status')).textContent).toContain('saved-reference');
  expect(screen.getByText(/Luvia will email you about the review decision/)).toBeTruthy();
  expect(submit.mock.calls[0][1]).toBe(submit.mock.calls[1][1]);
  expect(submit.mock.calls[0][2]).toBe(token);
  expect(submit.mock.calls[0].slice(3)).toEqual([true, identity, null]);
  expect(window.location.hash).toBe('');
  expect(screen.queryByRole('form')).toBeNull();
  expect(localStorage.getItem('artisan-application')).toBeNull();
  const link = screen.getByRole('link', { name: 'Share work video on WhatsApp' });
  const url = new URL(link.getAttribute('href')!);
  expect(url.origin).toBe('https://wa.me');
  expect(url.pathname).toBe('/919205907350');
  expect(url.searchParams.get('text')).toContain('Application reference: saved-reference');
  expect(url.href).not.toContain(token);
  expect(url.searchParams.get('text')).not.toContain('Sample fullName');
  expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  expect(screen.getByText(/A video is not required/).textContent).toContain('not publish it without separate permission');
  expect(screen.getByText(/Attach your video in WhatsApp/)).toBeTruthy();
  const callUrl = new URL(screen.getByRole('link', { name: 'Arrange ID review on WhatsApp' }).getAttribute('href')!);
  expect(callUrl.pathname).toBe('/919205907350');
  expect(callUrl.searchParams.get('text')).toContain('Application reference: saved-reference');
  expect(callUrl.href).not.toContain(token);
  expect(callUrl.searchParams.get('text')).not.toContain('Sample fullName');
  expect(screen.getByText(/the call is not booked automatically/)).toBeTruthy();
});
it('keeps the profile photo separate from ID, requires consent and reuses prepared bytes on retry', async () => {
  const photo = { contentType: 'image/webp', data: 'fixture', consent: true, consentVersion: '2026-10-30.1' };
  preparePhoto.mockResolvedValue(photo); submit.mockRejectedValueOnce(new Error('Interrupted'));
  render(<ArtisanApplicationForm />); const form = await screen.findByRole('form');
  fireEvent.change(screen.getByLabelText('Delivery address *'), { target: { value: 'Synthetic address' } });
  fireEvent.click(screen.getByLabelText(/I have read and acknowledge the material dispatch/));
  selectIdentity();
  fireEvent.change(screen.getByLabelText(/^Profile photo \(/), { target: { files: [new File(['fixture'], 'portrait.jpg', { type: 'image/jpeg' })] } });
  fireEvent.submit(form);
  expect((await screen.findByRole('alert')).textContent).toContain('Consent to private profile-photo');
  expect(preparePhoto).not.toHaveBeenCalled(); expect(prepare).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByLabelText(/I consent to private database storage of my profile photo/));
  fireEvent.submit(form); await screen.findByText('Interrupted');
  fireEvent.submit(form); await screen.findByRole('region', { name: 'Application confirmation' });
  expect(preparePhoto).toHaveBeenCalledOnce();
  expect(submit.mock.calls[0][0].address).toBe('Synthetic address');
  expect(submit.mock.calls[0][1]).toBe(submit.mock.calls[1][1]);
  expect(submit.mock.calls[0][4]).toEqual(identity); expect(submit.mock.calls[0][5]).toEqual(photo);
});
it('shows all material terms and blocks a submission without their acknowledgement', async () => {
  render(<ArtisanApplicationForm />);
  const form = await screen.findByRole('form');
  for (const paragraph of content.dispatchTerms) expect(screen.getByText(paragraph)).toBeTruthy();
  fireEvent.submit(form);
  expect((await screen.findByRole('alert')).textContent).toContain('courier charge terms');
  expect(submit).not.toHaveBeenCalled();
});
it('requires separate masked-ID consent, preserves prepared bytes on retry, and saves one image', async () => {
  const identity = { documentType: 'masked_aadhaar', contentType: 'image/webp', consent: true, data: 'fixture' };
  prepare.mockResolvedValue(identity); submit.mockRejectedValueOnce(new Error('Interrupted'));
  render(<ArtisanApplicationForm />); const form = await screen.findByRole('form');
  fireEvent.click(screen.getByLabelText(/I have read and acknowledge the material dispatch/));
  const file = new File(['synthetic'], 'id.jpg', { type: 'image/jpeg' });
  fireEvent.change(screen.getByLabelText(/Government ID photo/), { target: { files: [file] } });
  fireEvent.submit(form);
  expect((await screen.findByRole('alert')).textContent).toContain('Confirm the ID requirements');
  expect(submit).not.toHaveBeenCalled(); expect(prepare).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText(/If I am providing Aadhaar/));
  fireEvent.submit(form); expect((await screen.findByRole('alert')).textContent).toBe('Interrupted');
  fireEvent.submit(form);
  await screen.findByRole('region', { name: 'Application confirmation' });
  expect(prepare).toHaveBeenCalledTimes(1);
  expect(submit.mock.calls[0][1]).toBe(submit.mock.calls[1][1]);
  expect(submit.mock.calls[1][4]).toEqual(identity);
});

it('requires an ID upload for new applications, including after removing a selected file', async () => {
  render(<ArtisanApplicationForm />);
  const form = await screen.findByRole('form');
  fireEvent.click(screen.getByLabelText(/I have read and acknowledge the material dispatch/));
  expect(screen.getByLabelText(/Government ID photo/)).toHaveProperty('required', true);
  fireEvent.submit(form);
  expect((await screen.findByRole('alert')).textContent).toBe('Upload one government ID photo to submit your application.');
  expect(submit).not.toHaveBeenCalled();
  selectIdentity();
  fireEvent.click(screen.getByRole('button', { name: 'Remove selected ID photo' }));
  fireEvent.submit(form);
  expect((await screen.findByRole('alert')).textContent).toBe('Upload one government ID photo to submit your application.');
  expect(submit).not.toHaveBeenCalled();
  expect(prepare).not.toHaveBeenCalled();
});
it('allows an unmasked alternative ID while still requiring Aadhaar masking and separate consent', async () => {
  const alternative = { ...identity, documentType: 'alternative_id' };
  prepare.mockResolvedValue(alternative);
  render(<ArtisanApplicationForm />);
  const form = await screen.findByRole('form');
  expect(screen.getByText(/Other government IDs may be unmasked/).textContent).toContain('For Aadhaar, permanently cover');
  fireEvent.click(screen.getByLabelText(/I have read and acknowledge the material dispatch/));
  fireEvent.change(screen.getByLabelText('ID type'), { target: { value: 'alternative_id' } });
  fireEvent.change(screen.getByLabelText(/Government ID photo/),
    { target: { files: [new File(['synthetic'], 'id.jpg', { type: 'image/jpeg' })] } });
  fireEvent.submit(form);
  expect((await screen.findByRole('alert')).textContent).toContain('consent to private identity review');
  fireEvent.click(screen.getByLabelText(/If I am providing Aadhaar/));
  fireEvent.submit(form);
  await screen.findByRole('region', { name: 'Application confirmation' });
  expect(prepare).toHaveBeenCalledWith(expect.any(File), 'alternative_id');
  expect(submit.mock.calls[0][4]).toEqual(alternative);
});
