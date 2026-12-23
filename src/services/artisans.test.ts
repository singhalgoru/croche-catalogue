import { beforeEach, expect, it, vi } from 'vitest';
import { checkArtisanInvitation, confirmArtisanLiveIdentityReview, createArtisanInvitation, downloadArtisanIdentity, emptyArtisanDetails, fetchArtisanApplications, fetchArtisanOverview, prepareArtisanIdentity, readArtisanIdentity, removeArtisanIdentity, renewArtisanIdentityConsent, saveArtisanIdentity, submitArtisanApplication, updateArtisanApplication, validateArtisanDetails } from './artisans';

const { session, anonymous, rpc, invoke, captcha, convert } = vi.hoisted(() => ({
  session: vi.fn(), anonymous: vi.fn(), rpc: vi.fn(), invoke: vi.fn(), captcha: vi.fn(), convert: vi.fn(),
}));
vi.mock('../lib/supabaseConfig', () => ({ loadSupabase: async () => ({
  auth: { getSession: session, signInAnonymously: anonymous }, rpc, functions: { invoke },
}) }));
vi.mock('./cartCaptcha', () => ({ requestCartCaptcha: captcha }));
vi.mock('../utils/imageUploadConversion', () => ({ convertImageForUpload: convert }));
const details = { ...emptyArtisanDetails, fullName: 'Sample Maker', email: 'Maker@Example.Test', address: 'Synthetic address', mobile: '9876543210', city: 'Gurugram',
  state: 'Haryana', pin: '122001', language: 'Hindi, evenings', skills: 'Crochet flowers', availability: '5 hours/week', adult: true, consent: true };
const identity = { documentType: 'alternative_id' as const, contentType: 'image/webp' as const, consent: true as const, data: 'fixture' };
beforeEach(() => {
  vi.clearAllMocks(); session.mockResolvedValue({ data: { session: {} } });
  anonymous.mockResolvedValue({ error: null }); captcha.mockResolvedValue('captcha');
  rpc.mockResolvedValue({ data: 'receipt' });
});
it('sends only explicit application details, consent version and invitation token', async () => {
  expect(await submitArtisanApplication(details, 'receipt', 'private-token', true, identity)).toBe('receipt');
  const { email, ...applicationDetails } = details;
  expect(rpc).toHaveBeenCalledWith('submit_artisan_application', {
    request_id: 'receipt', application_details: applicationDetails, applicant_email: email.toLowerCase(),
    privacy_version: '2026-12-23.1', invitation_token: 'private-token',
    dispatch_terms_version: '2026-10-29.1', identity_document: identity, profile_photo: null,
  });
  expect(anonymous).not.toHaveBeenCalled();
});
it('preserves Hindi and mixed-script answers and preferred language through submission and directory reads', async () => {
  const hindi = { ...details, fullName: 'परीक्षण कारीगर', address: 'परीक्षण गली', city: 'गुरुग्राम', state: 'हरियाणा',
    language: 'हिन्दी, शाम को', skills: 'क्रोशिया flowers और अमिगुरुमी', notes: 'फोन पर संपर्क करें' };
  await submitArtisanApplication(hindi, 'receipt', 'private-token', true, identity);
  const { email, ...applicationDetails } = hindi;
  expect(rpc).toHaveBeenLastCalledWith('submit_artisan_application', expect.objectContaining({
    application_details: applicationDetails, applicant_email: email.toLowerCase(),
  }));
  const application = { id: 'receipt', details: hindi, status: 'New', admin_notes: '', version: 1,
    created_at: '', updated_at: '', consent_version: '2026-10-29.2', total_paid: 0,
    work_assigned: 0, work_completed: 0, work_in_progress: 0, work_next_due: null };
  rpc.mockResolvedValueOnce({ data: { applications: [application], total: 1 } });
  expect((await fetchArtisanApplications('', '', 0)).applications[0].details).toEqual(hindi);
});
it('creates a CAPTCHA-protected guest session only if needed', async () => {
  session.mockResolvedValue({ data: { session: null } });
  await submitArtisanApplication(details, 'receipt', 'token', true, identity);
  expect(anonymous).toHaveBeenCalledWith({ options: { captchaToken: 'captcha' } });
});
it.each([
  [{ fullName: ' ' }, 'full name'], [{ mobile: '123' }, 'mobile number'], [{ pin: '000000' }, 'PIN code'],
  [{ email: 'not-an-email' }, 'valid email address'],
  [{ address: '' }, 'delivery address'], [{ address: ' \t\n' }, 'delivery address'],
  [{ address: undefined }, 'delivery address'], [{ address: 'x'.repeat(1001) }, 'delivery address'],
  [{ adult: false }, '18 or older'], [{ consent: false }, 'privacy notice'],
  [{ portfolioUrl: 'javascript:alert(1)' }, 'https://'], [{ portfolioUrl: 'https://user:pass@example.test' }, 'credentials'],
  [{ skills: 'x'.repeat(1001) }, '1'],
])('rejects invalid applicant data before submission: %j', (change, message) => {
  expect(() => validateArtisanDetails({ ...details, ...change })).toThrow(message);
  expect(rpc).not.toHaveBeenCalled();
});
it('allows beginners without portfolios, tools or trial opt-in', () => {
  expect(() => validateArtisanDetails(details)).not.toThrow();
});
it('does not report success for session errors, database errors or invalid receipts', async () => {
  session.mockResolvedValueOnce({ data: { session: null }, error: { message: 'Session unavailable' } });
  await expect(submitArtisanApplication(details, 'receipt', 'token', true, identity)).rejects.toThrow('Session unavailable');
  rpc.mockResolvedValueOnce({ error: { message: 'Invitation expired' } });
  await expect(submitArtisanApplication(details, 'receipt', 'token', true, identity)).rejects.toThrow('Invitation expired');
  rpc.mockResolvedValueOnce({ data: 'different' });
  await expect(submitArtisanApplication(details, 'receipt', 'token', true, identity)).rejects.toThrow('receipt could not be confirmed');
});
it('requires explicit dispatch acknowledgement before contacting the backend', async () => {
  await expect(submitArtisanApplication(details, 'receipt', 'token')).rejects.toThrow('courier charge terms');
  expect(rpc).not.toHaveBeenCalled(); expect(session).not.toHaveBeenCalled();
});
it('rejects a missing ID before starting a session or submitting an application', async () => {
  await expect(submitArtisanApplication(details, 'receipt', 'token', true)).rejects.toThrow('Upload one government ID photo');
  expect(session).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});
it('prepares an ID image without a watermark and submits it atomically with the application', async () => {
  const file = new File(['original'], 'identity.jpg', { type: 'image/jpeg' });
  convert.mockResolvedValue(new File(['prepared'], 'identity.webp', { type: 'image/webp' }));
  const identity = await prepareArtisanIdentity(file, 'masked_aadhaar');
  expect(convert).toHaveBeenCalledWith(file, { watermark: false });
  expect(identity).toEqual({ documentType: 'masked_aadhaar', contentType: 'image/webp', data: btoa('prepared'), consent: true });
  await submitArtisanApplication(details, 'receipt', 'token', true, identity);
  expect(rpc).toHaveBeenCalledWith('submit_artisan_application', expect.objectContaining({ identity_document: identity }));
});
it('rejects unsupported, empty and oversized files without attempting conversion', async () => {
  for (const file of [
    new File(['pdf'], 'id.pdf', { type: 'application/pdf' }),
    new File([], 'empty.jpg', { type: 'image/jpeg' }),
    new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'large.jpg', { type: 'image/jpeg' }),
  ]) await expect(prepareArtisanIdentity(file, 'masked_aadhaar')).rejects.toThrow('up to 5 MB');
  expect(convert).not.toHaveBeenCalled();
  convert.mockResolvedValue(new File([new Uint8Array(1024 * 1024 + 1)], 'large.webp', { type: 'image/webp' }));
  await expect(prepareArtisanIdentity(new File(['jpg'], 'id.jpg', { type: 'image/jpeg' }), 'alternative_id')).rejects.toThrow('exceeds 1 MB');
});
it('validates ID preview responses and surfaces MFA or removal failures', async () => {
  rpc.mockResolvedValueOnce({ data: { contentType: 'image/webp', data: 'cHJlcGFyZWQ=', expiresAt: '2026-11-28' } });
  expect((await readArtisanIdentity('id')).source).toBe('data:image/webp;base64,cHJlcGFyZWQ=');
  rpc.mockResolvedValueOnce({ data: { contentType: 'text/html', data: 'markup', expiresAt: '' } });
  await expect(readArtisanIdentity('id')).rejects.toThrow('Invalid identity');
  rpc.mockResolvedValueOnce({ error: { message: 'Verified admin access required' } });
  await expect(readArtisanIdentity('id')).rejects.toThrow('Verified admin');
  rpc.mockResolvedValueOnce({ error: { message: 'Application changed' } });
  await expect(removeArtisanIdentity({ id: 'id', details, status: 'New', admin_notes: '', version: 1, created_at: '', updated_at: '', consent_version: '' })).rejects.toThrow('Application changed');
});
it('validates invitation status and admin directory response shapes', async () => {
  rpc.mockResolvedValueOnce({ data: 'available' });
  expect(await checkArtisanInvitation('token')).toBe('available');
  rpc.mockResolvedValueOnce({ data: 'unknown' });
  await expect(checkArtisanInvitation('token')).rejects.toThrow('Invalid invitation');
  rpc.mockResolvedValueOnce({ data: { applications: [], total: 0 } });
  expect(await fetchArtisanApplications('flowers', 'New', 0)).toEqual({ applications: [], total: 0 });
  expect(rpc).toHaveBeenLastCalledWith('list_artisan_applications', { search_text: 'flowers', status_filter: 'New', page_number: 0, skill_filter: '', minimum_rating: null });
  rpc.mockResolvedValueOnce({ data: { applications: [], total: 0 } });
  await fetchArtisanApplications('', 'Approved', 2, 'amigurumi', 4);
  expect(rpc).toHaveBeenLastCalledWith('list_artisan_applications', { search_text: '', status_filter: 'Approved', page_number: 2, skill_filter: 'amigurumi', minimum_rating: 4 });
  rpc.mockResolvedValueOnce({ data: { applications: [{}], total: 1 } });
  await expect(fetchArtisanApplications('', '', 0)).rejects.toThrow('Invalid artisan directory');
  const row = { id: 'id', details, status: 'New', admin_notes: '', version: 1, created_at: '', updated_at: '', consent_version: '',
    work_assigned: 0, work_completed: 0, work_in_progress: 0, work_next_due: null };
  for (const total_paid of [undefined, -1, '0', null]) {
    rpc.mockResolvedValueOnce({ data: { applications: [{ ...row, total_paid }], total: 1 } });
    await expect(fetchArtisanApplications('', '', 0)).rejects.toThrow('Invalid artisan directory');
  }
  for (const invalid of [
    { work_assigned: -1 }, { work_completed: 1 }, { work_in_progress: 1 }, { work_next_due: 'bad-date' }, { work_next_due: '2026-01-01' },
  ]) {
    rpc.mockResolvedValueOnce({ data: { applications: [{ ...row, total_paid: 0, ...invalid }], total: 1 } });
    await expect(fetchArtisanApplications('', '', 0)).rejects.toThrow('Invalid artisan directory');
  }
});
it('requires consent, saves IDs with version checking and validates the updated artisan', async () => {
  const application = { id: 'id', details, status: 'New' as const, admin_notes: '', version: 1, created_at: '', updated_at: '', consent_version: '' };
  await expect(saveArtisanIdentity(application, identity, false)).rejects.toThrow('artisan consented');
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockResolvedValueOnce({ data: { ...application, version: 2, identity_type: 'alternative_id' } });
  await expect(saveArtisanIdentity(application, identity, true)).resolves.toMatchObject({ version: 2 });
  expect(rpc).toHaveBeenCalledWith('save_artisan_identity_document', {
    application_id: 'id', expected_version: 1, identity_document: identity, artisan_consent_confirmed: true,
    retention_notice_version: '2026-12-23.1',
  });
  rpc.mockResolvedValueOnce({ data: { ...application, id: 'other' } });
  await expect(saveArtisanIdentity(application, identity, true)).rejects.toThrow('upload could not be confirmed');
  rpc.mockResolvedValueOnce({ error: { message: 'Application changed' } });
  await expect(saveArtisanIdentity(application, identity, true)).rejects.toThrow('Application changed');
});
it('requests downloads through the audited endpoint and reports expired or denied downloads', async () => {
  rpc.mockResolvedValueOnce({ data: { contentType: 'image/webp', data: 'cHJlcGFyZWQ=', expiresAt: '2026-12-30' } });
  await expect(downloadArtisanIdentity('id')).resolves.toMatchObject({ source: 'data:image/webp;base64,cHJlcGFyZWQ=' });
  expect(rpc).toHaveBeenLastCalledWith('download_artisan_identity_document', { application_id: 'id' });
  rpc.mockResolvedValueOnce({ error: { message: 'ID document not available or already expired.' } });
  await expect(downloadArtisanIdentity('id')).rejects.toThrow('already expired');
});
it('accepts explicit non-expiring ID responses but rejects missing expiry metadata', async () => {
  rpc.mockResolvedValueOnce({ data: { contentType: 'image/webp', data: 'cHJlcGFyZWQ=', expiresAt: null } });
  await expect(readArtisanIdentity('id')).resolves.toEqual({ source: 'data:image/webp;base64,cHJlcGFyZWQ=', expiresAt: null });
  rpc.mockResolvedValueOnce({ data: { contentType: 'image/webp', data: 'cHJlcGFyZWQ=' } });
  await expect(readArtisanIdentity('id')).rejects.toThrow('Invalid identity');
});
it('requires explicit renewed consent, sends the versioned notice and validates renewal receipts', async () => {
  const application = { id: 'id', details, status: 'New' as const, admin_notes: '', version: 1, created_at: '', updated_at: '', consent_version: '' };
  await expect(renewArtisanIdentityConsent(application, false)).rejects.toThrow('renewed artisan consent');
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockResolvedValueOnce({ data: { ...application, version: 2, identity_expires_at: null } });
  await expect(renewArtisanIdentityConsent(application, true)).resolves.toMatchObject({ version: 2 });
  expect(rpc).toHaveBeenLastCalledWith('renew_artisan_identity_consent', {
    application_id: 'id', expected_version: 1, confirmed: true, consent_version: '2026-12-23.1',
  });
  rpc.mockResolvedValueOnce({ error: { message: 'ID expired' } });
  await expect(renewArtisanIdentityConsent(application, true)).rejects.toThrow('ID expired');
  rpc.mockResolvedValueOnce({ data: null });
  await expect(renewArtisanIdentityConsent(application, true)).rejects.toThrow('could not be confirmed');
});
it('requires explicit live-review confirmation and validates the server result', async () => {
  const application = { id: 'id', details, status: 'New' as const, admin_notes: '', version: 1, created_at: '', updated_at: '', consent_version: '' };
  await expect(confirmArtisanLiveIdentityReview(application, false)).rejects.toThrow('consented live');
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockResolvedValueOnce({ data: { ...application, version: 2, identity_live_reviewed_at: '2026-12-11' } });
  await expect(confirmArtisanLiveIdentityReview(application, true)).resolves.toMatchObject({ version: 2 });
  expect(rpc).toHaveBeenCalledWith('confirm_artisan_live_identity_review', { application_id: 'id', expected_version: 1, confirmed: true });
  rpc.mockResolvedValueOnce({ data: null });
  await expect(confirmArtisanLiveIdentityReview(application, true)).rejects.toThrow('could not be confirmed');
});
it('validates complete overview counts and reports service failures', async () => {
  const counts = { New: 2, Contacted: 0, Trial: 1, 'More information required': 0, Approved: 3, Declined: 0, Inactive: 0 };
  rpc.mockResolvedValueOnce({ data: { total: 6, counts } });
  expect(await fetchArtisanOverview()).toEqual({ total: 6, counts });
  expect(rpc).toHaveBeenLastCalledWith('artisan_application_overview');
  for (const data of [{ total: 7, counts }, { total: 6, counts: { ...counts, Approved: -1 } },
    { total: 6, counts: { ...counts, Trial: null } }, { total: 0 }]) {
    rpc.mockResolvedValueOnce({ data });
    await expect(fetchArtisanOverview()).rejects.toThrow('Invalid artisan overview');
  }
  rpc.mockResolvedValueOnce({ error: { message: 'Verified admin access required.' } });
  await expect(fetchArtisanOverview()).rejects.toThrow('Verified admin');
});
it('passes the expected version to prevent overwriting another admin review', async () => {
  const application = { id: 'id', details, status: 'New' as const, admin_notes: '', version: 3, created_at: '', updated_at: '', consent_version: '2026-12-11.2' };
  rpc.mockResolvedValue({ data: { ...application, status: 'Contacted', version: 4 } });
  expect((await updateArtisanApplication(application, 'Contacted', 'Call arranged')).version).toBe(4);
  expect(rpc).toHaveBeenCalledWith('update_artisan_application', {
    application_id: 'id', expected_version: 3, next_status: 'Contacted', review_notes: 'Call arranged',
    applicant_message: '',
  });
  await expect(updateArtisanApplication(application, 'More information required', 'Private note')).rejects.toThrow('Enter the message to the artisan');
  await updateArtisanApplication(application, 'More information required', 'Private note', 'Please share a link to your crochet portfolio.');
  expect(rpc).toHaveBeenLastCalledWith('update_artisan_application', {
    application_id: 'id', expected_version: 3, next_status: 'More information required', review_notes: 'Private note',
    applicant_message: 'Please share a link to your crochet portfolio.',
  });
});
it('surfaces invitation email errors and validates the returned private link', async () => {
  const input = { id: 'id', token: 'token', name: 'Maker', channel: 'email' as const, contact: 'maker@example.test' };
  invoke.mockResolvedValueOnce({ error: { message: 'Failure', context: new Response(JSON.stringify({ error: 'Email provider unavailable' })) } });
  await expect(createArtisanInvitation(input)).rejects.toThrow('Email provider unavailable');
  invoke.mockResolvedValueOnce({ data: { link: 'https://other.test/', message: 'Sent' } });
  await expect(createArtisanInvitation(input)).rejects.toThrow('Invalid invitation receipt');
});
