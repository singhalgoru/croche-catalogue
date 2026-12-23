import { useCallback, useEffect, useState } from 'react';
import content from '../../content/artisanOnboarding.json';
import { artisanStatuses, confirmArtisanLiveIdentityReview, deleteArtisanApplication, downloadArtisanIdentity, fetchArtisanApplications, fetchArtisanHistory, fetchArtisanOverview, prepareArtisanIdentity, readArtisanIdentity, removeArtisanIdentity, renewArtisanIdentityConsent, saveArtisanIdentity, updateArtisanApplication } from '../../services/artisans';
import type { ArtisanApplication, ArtisanDirectoryApplication, ArtisanHistory, ArtisanIdentityUpload, ArtisanOverview, ArtisanStatus } from '../../services/artisans';
import ArtisanInvitations from './ArtisanInvitations';
import ArtisanProfile from './ArtisanProfile';
import ArtisanPayments from './ArtisanPayments';
import ArtisanWorkAssignments from './ArtisanWorkAssignments';
import AllArtisanPayments from './AllArtisanPayments';
import ArtisanPaymentDetails from './ArtisanPaymentDetails';
import { paymentStatus, requestPaymentDetails } from '../../services/artisanPaymentDetails';
import AdminDialog from './AdminDialog';

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const identityStatus = (application: ArtisanApplication) => !application.identity_type ? 'Not uploaded / no ID retained'
  : application.identity_expires_at && Date.parse(application.identity_expires_at) <= Date.now() ? 'Expired / upload needed' : 'Uploaded (not verified)';
const statusColors: Record<ArtisanStatus, string> = {
  New: 'bg-blue-100 text-blue-900',
  Contacted: 'bg-cyan-100 text-cyan-900',
  Trial: 'bg-violet-100 text-violet-900',
  'More information required': 'bg-amber-100 text-amber-900',
  Approved: 'bg-green-100 text-green-900',
  Declined: 'bg-red-100 text-red-900',
  Inactive: 'bg-slate-100 text-slate-900',
};

function ArtisanWorkSummary({ application, checkedAt }: { application: ArtisanDirectoryApplication; checkedAt: number }) {
  const active = application.work_in_progress > 0;
  const due = application.work_next_due;
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(checkedAt);
  const days = due ? Math.round((Date.parse(due) - Date.parse(today)) / 86400000) : null;
  const timing = days === null ? '' : days < 0 ? `${-days} day${days === -1 ? '' : 's'} overdue`
    : days === 0 ? 'Due today' : days <= 7 ? `Due in ${days} day${days === 1 ? '' : 's'}` : 'Upcoming deadline';
  const colors = !active ? 'border-cocoa/15 bg-cream text-cocoa/70'
    : days !== null && days < 0 ? 'border-red-300 bg-red-50 text-red-900'
      : days !== null && days <= 7 ? 'border-amber-300 bg-amber-50 text-amber-900'
        : 'border-blue-200 bg-blue-50 text-blue-900';
  return <div className={`mt-3 rounded-xl border p-3 text-sm ${colors}`}
    aria-label={`Work summary for ${application.details.fullName}`}>
    <p className="font-bold">{active
      ? `Work in progress · ${application.work_in_progress} active assignment${application.work_in_progress === 1 ? '' : 's'}`
      : 'No work in progress'}</p>
    {active && due && <p className="mt-1 font-semibold">
      Next due: <time dateTime={due}>{new Date(`${due}T00:00:00Z`).toLocaleDateString('en-IN', {
        timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric',
      })}</time> · {timing}
    </p>}
    <p className="mt-2 text-xs">Assigned: {application.work_assigned} · Completed: {application.work_completed} · In progress: {application.work_in_progress}</p>
    <p className="mt-1 text-xs">Active work is accepted and not yet completed. Assigned totals also include pending and expired offers.</p>
  </div>;
}

function ArtisanReview({ application, onClose, onChanged, onUpdated }: {
  application: ArtisanApplication; onClose: () => void; onChanged: () => void; onUpdated: (application: ArtisanApplication) => void;
}) {
  const [status, setStatus] = useState<ArtisanStatus>(application.status);
  const [notes, setNotes] = useState(application.admin_notes);
  const [applicantMessage, setApplicantMessage] = useState(application.applicant_message ?? '');
  const [history, setHistory] = useState<ArtisanHistory[]>([]);
  const [historyError, setHistoryError] = useState('');
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyKey, setHistoryKey] = useState(0);
  const [paymentKey, setPaymentKey] = useState(0);
  const [error, setError] = useState('');
  const [emailNotice, setEmailNotice] = useState<{ message: string; returnToList: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [identity, setIdentity] = useState<{ source: string; expiresAt: string | null } | null>(null);
  const [confirmRemoveIdentity, setConfirmRemoveIdentity] = useState(false);
  const [identityFile, setIdentityFile] = useState<File | null>(null);
  const [identityType, setIdentityType] = useState<ArtisanIdentityUpload['documentType']>('masked_aadhaar');
  const [identityConsent, setIdentityConsent] = useState(false);
  const [retentionConsent, setRetentionConsent] = useState(false);
  const [identityMessage, setIdentityMessage] = useState('');
  const [liveReviewConfirmed, setLiveReviewConfirmed] = useState(false);
  const [identityCheckTime] = useState(() => Date.now());
  const identityAvailable = Boolean(application.identity_type)
    && (!application.identity_expires_at || Date.parse(application.identity_expires_at) > identityCheckTime);
  const focusHeading = useCallback((element: HTMLHeadingElement | null) => element?.focus(), []);
  useEffect(() => {
    if (!identity) return;
    const timer = window.setTimeout(() => setIdentity(null), 60_000);
    const hide = () => { if (document.visibilityState !== 'visible') setIdentity(null); };
    document.addEventListener('visibilitychange', hide);
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', hide); };
  }, [identity]);
  useEffect(() => {
    let current = true;
    void fetchArtisanHistory(application.id).then(rows => {
      if (current) { setHistory(rows); setHistoryError(''); }
    }).catch(failure => {
      if (current) setHistoryError(failure instanceof Error ? failure.message : 'Unable to load history.');
    }).finally(() => { if (current) setHistoryLoading(false); });
    return () => { current = false; };
  }, [application.id, historyKey]);
  return <section aria-labelledby="artisan-review-heading" className="space-y-4 rounded-2xl bg-white p-4 shadow-sm sm:p-6">
    <button disabled={busy} onClick={onClose} className="min-h-11 underline">Back to applications</button>
    <div className="flex flex-wrap items-center gap-3">
      <h2 id="artisan-review-heading" className="font-heading text-2xl font-bold" tabIndex={-1}
        ref={focusHeading}>{application.details.fullName}</h2>
      <span aria-label={`Current status: ${application.status}`}
        className="rounded-full bg-amber-100 px-3 py-1 text-sm font-semibold text-[#604239]">{application.status}</span>
    </div>
    <p className="break-all text-xs">Reference: {application.id}</p>
    <p className="text-sm">Applied {new Date(application.created_at).toLocaleString('en-IN')} · Privacy notice {application.consent_version}</p>
    <dl className="grid gap-3 sm:grid-cols-2">
      {content.fields.map(field => <div key={field.name} className="min-w-0">
        <dt className="text-sm font-semibold">{field.label}</dt>
        <dd className="whitespace-pre-wrap break-words">{(field.name === 'address' ? application.delivery_address || application.details.address
          : field.name === 'email' ? application.contact_email || application.details.email
          : Reflect.get(application.details, field.name)) || 'Not provided'}</dd>
      </div>)}
      <div><dt className="text-sm font-semibold">Paid trial interest</dt><dd>{application.details.paidTrial ? 'Yes' : 'Not selected'}</dd></div>
      <div><dt className="text-sm font-semibold">Confirmations</dt><dd>18 or older; application privacy consent recorded.</dd></div>
      <div><dt className="text-sm font-semibold">Material dispatch acknowledgement</dt>
        <dd>{application.dispatch_terms_version && application.dispatch_terms_accepted_at
          ? `Version ${application.dispatch_terms_version}, accepted ${new Date(application.dispatch_terms_accepted_at).toLocaleString('en-IN')}`
          : 'Not recorded (earlier application). Obtain acknowledgement before dispatch.'}</dd></div>
    </dl>
    <section aria-label="Private identity document" className="space-y-3 rounded-xl border border-mustard/40 p-4 text-sm">
      <h3 className="font-semibold">National / government ID</h3>
      <p className="font-semibold">ID status: {identityStatus(application)}</p>
      <div className="space-y-2 rounded-lg bg-cream p-3" aria-label="Identity verification steps">
        <p>Document verification: {application.identity_verified_at ? `Provider-confirmed${application.identity_provider ? ` (${application.identity_provider})` : ''}` : 'Pending — a verification provider is not connected yet.'}</p>
        <p>Manual video ID review: {application.identity_live_reviewed_at ? `Recorded ${new Date(application.identity_live_reviewed_at).toLocaleString('en-IN')} (not provider-verified)` : 'Not completed'}</p>
        <p>{application.identity_verification_required
          ? 'A consented live video ID review is required before Trial or Approved. Uploading an ID alone does not complete the review; a manual check does not prove document authenticity.'
          : 'Existing artisan: the new Trial/Approved verification gate is not applied retroactively.'}</p>
        {!application.identity_live_reviewed_at && identityAvailable && <form aria-label="Record live identity review" onSubmit={event => {
          event.preventDefault(); setBusy(true); setError('');
          void confirmArtisanLiveIdentityReview(application, liveReviewConfirmed)
            .then(saved => { onUpdated(saved); setLiveReviewConfirmed(false); setHistoryKey(value => value + 1); })
            .catch(failure => setError(failure instanceof Error ? failure.message : 'Unable to record live identity review.'))
            .finally(() => setBusy(false));
        }}>
          <label className="flex items-start gap-3"><input type="checkbox" required disabled={busy} checked={liveReviewConfirmed}
            onChange={event => setLiveReviewConfirmed(event.target.checked)} />
            With the artisan’s consent, I completed a live video call, saw their ID, and compared the person and ID with the uploaded ID. I understand this is a manual review, not provider authentication.</label>
          <button type="submit" disabled={busy} className="mt-2 min-h-11 underline">Record live identity review</button>
        </form>}
      </div>
      {!identityAvailable && <form aria-label="Upload artisan ID" className="space-y-3" onSubmit={event => {
        event.preventDefault(); setError(''); setIdentityMessage('');
        if (!identityFile || !identityConsent) { setError('Select an ID photo and confirm the artisan’s consent before uploading.'); return; }
        setBusy(true);
        void prepareArtisanIdentity(identityFile, identityType)
          .then(prepared => saveArtisanIdentity(application, prepared, identityConsent))
          .then(saved => {
            onUpdated(saved); setIdentityFile(null); setIdentityConsent(false); setIdentity(null);
            setConfirmRemoveIdentity(false); setHistoryKey(value => value + 1);
            setIdentityMessage('Private ID uploaded. Document authenticity has not been verified.');
          })
          .catch(failure => setError(failure instanceof Error ? failure.message : 'Unable to upload ID.'))
          .finally(() => setBusy(false));
      }}>
        <p>No current ID is available. Ask the artisan for one government ID and permission for private storage and manual review.</p>
        <p>Permanently hide Aadhaar’s first 8 digits, QR/barcodes, address and unrelated details. Alternative government IDs may be unmasked. Aadhaar specifically is not mandatory.</p>
        <label className="block">ID type<select value={identityType} disabled={busy} className="mt-1 block min-h-11 w-full rounded border p-2"
          onChange={event => {
            if (event.target.value === 'masked_aadhaar' || event.target.value === 'alternative_id') {
              setIdentityType(event.target.value); setIdentityConsent(false);
            }
          }}><option value="masked_aadhaar">Masked Aadhaar</option><option value="alternative_id">Alternative government ID</option></select></label>
        <label className="block">Artisan ID photo (JPG, PNG or WebP; up to 5 MB)<input type="file" required disabled={busy}
          accept="image/jpeg,image/png,image/webp" className="mt-1 block min-h-11 w-full max-w-full rounded border p-2"
          onChange={event => { setIdentityFile(event.target.files?.[0] ?? null); setIdentityConsent(false); }} /></label>
        <label className="flex items-start gap-3"><input type="checkbox" required disabled={busy} checked={identityConsent}
          onChange={event => setIdentityConsent(event.target.checked)} />
          I confirmed the artisan consented to private ID storage and manual review without automatic ID expiry, including an unmasked alternative ID if supplied, and any Aadhaar is masked as described. The ID is retained until manually removed or the application is deleted. The artisan can request removal at hello@luviacreations.com; private backups may retain it longer.</label>
        <button type="submit" disabled={busy} className="min-h-11 rounded-full border border-cocoa/30 px-4 font-semibold disabled:opacity-50">
          {busy ? 'Uploading…' : 'Upload private ID'}
        </button>
      </form>}
      {identityMessage && <p role="status">{identityMessage}</p>}
      {application.identity_type && <>
        <p>{application.identity_type === 'masked_aadhaar' ? 'Masked Aadhaar' : 'Alternative ID'} · {application.identity_expires_at
          ? `Original consent: access expires ${new Date(application.identity_expires_at).toLocaleString('en-IN')}.`
          : 'No automatic ID expiry. Retained until manually removed or the application is deleted.'}</p>
        {identityAvailable && application.identity_expires_at && <form aria-label="Renew ID retention consent" className="space-y-2 rounded-lg bg-cream p-3" onSubmit={event => {
          event.preventDefault(); setBusy(true); setError(''); setIdentityMessage('');
          void renewArtisanIdentityConsent(application, retentionConsent).then(saved => {
            onUpdated(saved); setRetentionConsent(false); setHistoryKey(value => value + 1);
            setIdentityMessage('Renewed consent recorded. This ID no longer has an automatic expiry.');
          }).catch(failure => setError(failure instanceof Error ? failure.message : 'Unable to renew ID consent.'))
            .finally(() => setBusy(false));
        }}>
          <p>Keep this ID without automatic expiry only after obtaining renewed artisan consent. Otherwise, its original expiry and deletion schedule still apply.</p>
          <label className="flex items-start gap-3"><input type="checkbox" required disabled={busy} checked={retentionConsent}
            onChange={event => setRetentionConsent(event.target.checked)} />
            I obtained the artisan's renewed consent to private ID storage and manual review without automatic ID expiry, until manually removed or the application is deleted. I explained that they can request removal at hello@luviacreations.com and private backups may retain the image longer.</label>
          <button type="submit" disabled={busy || !retentionConsent} className="min-h-11 underline disabled:opacity-50">Record renewed consent and remove expiry</button>
        </form>}
        <p>Upload is not proof of authenticity or Aadhaar authentication. Views and download requests are recorded. Do not share the image. Manual removal remains available. Preview hides after one minute or when you leave this tab.</p>
        {identityAvailable && <>
        {!identity ? <button type="button" disabled={busy} className="min-h-11 underline" onClick={() => {
          setBusy(true); setError('');
          void readArtisanIdentity(application.id).then(result => {
            if (document.visibilityState === 'visible') setIdentity(result);
            setHistoryKey(value => value + 1);
          })
            .catch(failure => setError(failure instanceof Error ? failure.message : 'Unable to open ID.'))
            .finally(() => setBusy(false));
        }}>View private ID</button> : <div className="space-y-2">
          <img src={identity.source} alt="Private artisan identity document" draggable={false} className="max-h-96 max-w-full object-contain" />
          <button type="button" className="min-h-11 underline" onClick={() => setIdentity(null)}>Hide ID</button>
        </div>}
        <button type="button" disabled={busy} className="ml-4 min-h-11 underline" onClick={() => {
          setBusy(true); setError('');
          void downloadArtisanIdentity(application.id).then(result => {
            const link = document.createElement('a');
            link.href = result.source; link.download = `artisan-${application.id}-id.webp`;
            document.body.append(link);
            try { link.click(); } finally { link.remove(); }
            setHistoryKey(value => value + 1);
          }).catch(failure => setError(failure instanceof Error ? failure.message : 'Unable to download ID.'))
            .finally(() => setBusy(false));
        }}>Download private ID</button>
        <p className="text-xs">Downloads are sensitive local copies and do not expire automatically. Keep them private and delete them after review; server deletion cannot remove downloaded files.</p>
        </>}
        {!confirmRemoveIdentity ? <button type="button" disabled={busy} className="ml-4 min-h-11 text-red-700 underline"
          onClick={() => setConfirmRemoveIdentity(true)}>Remove ID after review</button> : <div className="flex flex-wrap gap-3">
          <p>Delete the stored ID image permanently? Application details will be kept.</p>
          <button type="button" disabled={busy} className="min-h-11 text-red-700 underline" onClick={() => {
            setBusy(true); setError(''); setIdentity(null);
            void removeArtisanIdentity(application).then(onChanged)
              .catch(failure => setError(failure instanceof Error ? failure.message : 'Unable to remove ID.'))
              .finally(() => setBusy(false));
          }}>Confirm ID removal</button><button type="button" disabled={busy} className="min-h-11 underline"
            onClick={() => setConfirmRemoveIdentity(false)}>Cancel ID removal</button>
        </div>}
      </>}
    </section>
    <p className="text-xs">Portfolio links are unverified. Review only for selection; do not republish without separate permission.</p>
    <ArtisanProfile application={application} onUpdated={onUpdated} disabled={busy} onBusyChange={setBusy}
      onActivityChanged={() => setHistoryKey(value => value + 1)} />
    <ArtisanPaymentDetails id={application.id} refreshKey={paymentKey} />
    <form aria-label="Review artisan" className="space-y-3" onSubmit={event => {
      event.preventDefault(); setBusy(true); setError('');
      void (async () => {
        if (application.identity_verification_required && status !== application.status
          && (status === 'Trial' || status === 'Approved')
          && !application.identity_live_reviewed_at) {
          throw new Error('Complete the consented live video ID review before starting Trial or approving this artisan.');
        }
        if (status === 'Trial' && application.status !== 'Trial') {
          const payment = await paymentStatus(application.id);
          if (!payment.verified) {
            if (payment.provided) {
              setPaymentKey(value => value + 1);
              throw new Error('Review the payment details and confirm the artisan’s name before starting Trial.');
            }
            if (!payment.requested) await requestPaymentDetails(application.id);
            setPaymentKey(value => value + 1);
            setHistoryKey(value => value + 1);
            setEmailNotice({
              message: payment.requested
                ? 'A payment-details request is already active. No new email was queued. Trial has not started; save the review after details are confirmed.'
                : 'A payment-details email has been queued. Delivery is not yet confirmed. Trial has not started; save the review after details are confirmed.',
              returnToList: false,
            });
            return;
          }
        }
        await updateArtisanApplication(application, status, notes, applicantMessage);
        const statusChanged = status !== application.status;
        const informationChanged = status === 'More information required'
          && applicantMessage.trim() !== (application.applicant_message ?? '');
        const sendsStatusEmail = (statusChanged || informationChanged)
          && (status === 'Approved' || status === 'Declined' || status === 'More information required');
        if ((sendsStatusEmail || (statusChanged && status === 'Trial')) && application.contact_email) {
          setEmailNotice({
            message: status === 'Trial'
              ? 'The review was saved. A Trial welcome email is queued only once per application; if already queued earlier, no new email is sent. Delivery is not confirmed here.'
              : `The review was saved and the ${status} email was queued. Delivery is not yet confirmed.`,
            returnToList: true,
          });
        } else if ((sendsStatusEmail || (statusChanged && status === 'Trial')) && !application.contact_email) {
          setEmailNotice({ message: 'The review was saved, but no email was queued because this application has no email address.', returnToList: true });
        } else {
          onChanged();
        }
      })()
        .catch(failure => setError(failure instanceof Error ? failure.message : 'Unable to save review.'))
        .finally(() => setBusy(false));
    }}>
      <label className="block text-sm font-semibold">Application status<select value={status} disabled={busy}
        onChange={event => { const next = artisanStatuses.find(value => value === event.target.value); if (next) setStatus(next); }}
        className="mt-1 block min-h-11 w-full rounded border p-2">
        {artisanStatuses.map(value => <option key={value}>{value}</option>)}
      </select></label>
      <p className="text-xs">Approved is an internal review status, not a signed work agreement. Agree trial/batch terms separately before work starts.</p>
      {status === 'More information required' && <label className="block text-sm font-semibold">Message to artisan (sent by email; not an internal note)
        <textarea rows={4} maxLength={1500} required value={applicantMessage} disabled={busy}
          placeholder={'List the exact details needed, one per line.\nFor example:\n1. A link to photos of your recent crochet work.\n2. How many hours per week you are available.'}
          onChange={event => setApplicantMessage(event.target.value)} className="mt-1 block w-full rounded border p-2" />
      </label>}
      <p className="text-xs">Changing status to Trial sends a one-time welcome email. Changing status to Approved, Declined or More information required sends an email. Updating the message while More information required remains selected sends the revised request. Internal notes are never included.</p>
      <label className="block text-sm font-semibold">Internal review notes<textarea rows={4} maxLength={3000} value={notes} disabled={busy}
        onChange={event => setNotes(event.target.value)} className="mt-1 block w-full rounded border p-2" /></label>
      <p className="text-xs">Record work-related decisions only. Do not enter bank details, identity documents or sensitive personal information.</p>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <button disabled={busy} className="min-h-11 rounded-full bg-cocoa px-5 py-2 font-semibold text-cream disabled:opacity-50">{busy ? 'Saving...' : 'Save review'}</button>
    </form>
    {emailNotice && <AdminDialog title="Email notification" onClose={() => {
      const returnToList = emailNotice.returnToList;
      setEmailNotice(null);
      if (returnToList) onChanged();
    }}>
      <p role="status" className="p-4 text-sm">{emailNotice.message}</p>
    </AdminDialog>}
    <section aria-label="Application history" className="space-y-2">
      <h3 className="font-semibold">Review history</h3>
      {historyError ? <><p role="alert" className="text-red-700">{historyError}</p><button className="min-h-11 underline" onClick={() => { setHistoryError(''); setHistoryLoading(true); setHistoryKey(value => value + 1); }}>Retry history</button></>
        : historyLoading ? <p role="status">Loading history...</p>
          : <ul className="space-y-1 text-sm">{history.map(entry => <li key={entry.id}>
            {new Date(entry.created_at).toLocaleString('en-IN')} — {entry.action}: {entry.old_status ? `${entry.old_status} → ` : ''}{entry.new_status}
          </li>)}</ul>}
    </section>
    {!confirmDelete ? <button disabled={busy} className="min-h-11 text-red-700 underline" onClick={() => setConfirmDelete(true)}>Delete application</button>
      : <div className="space-y-2 rounded-xl border border-red-200 p-3 text-sm">
        <p>Permanently delete this application and its review history? The invitation cannot be used again. This cannot be undone.</p>
        <button disabled={busy} className="mr-4 min-h-11 text-red-700 underline" onClick={() => {
          setBusy(true); setError('');
          void deleteArtisanApplication(application).then(onChanged)
            .catch(failure => setError(failure instanceof Error ? failure.message : 'Unable to delete application.'))
            .finally(() => setBusy(false));
        }}>Confirm permanent deletion</button>
        <button disabled={busy} className="min-h-11 underline" onClick={() => setConfirmDelete(false)}>Cancel deletion</button>
      </div>}
  </section>;
}

export default function ArtisanManager() {
  const [search, setSearch] = useState('');
  const [skill, setSkill] = useState('');
  const [filter, setFilter] = useState<{ search: string; status: string; skill: string; minimumRating: number | null }>({
    search: '', status: '', skill: '', minimumRating: null,
  });
  const [page, setPage] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [rows, setRows] = useState<ArtisanDirectoryApplication[]>([]);
  const [workCheckedAt, setWorkCheckedAt] = useState(() => Date.now());
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<ArtisanApplication | null>(null);
  const [paymentArtisan, setPaymentArtisan] = useState<{ id: string; name: string } | null>(null);
  const [workArtisan, setWorkArtisan] = useState<{ id: string; name: string; email: string | null; approved: boolean } | null>(null);
  const [message, setMessage] = useState('');
  const [overview, setOverview] = useState<ArtisanOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState('');
  const [overviewRefresh, setOverviewRefresh] = useState(0);
  useEffect(() => {
    let current = true;
    void fetchArtisanApplications(filter.search, filter.status, page, filter.skill, filter.minimumRating).then(result => {
      if (current) { setRows(result.applications); setTotal(result.total); setWorkCheckedAt(Date.now()); }
    }).catch(failure => {
      if (current) setError(failure instanceof Error ? failure.message : 'Unable to load applications.');
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [filter, page, refresh]);
  useEffect(() => {
    let current = true;
    queueMicrotask(() => {
      if (!current) return;
      setOverviewLoading(true); setOverviewError('');
      void fetchArtisanOverview().then(result => { if (current) setOverview(result); })
        .catch(failure => { if (current) setOverviewError(failure instanceof Error ? failure.message : 'Unable to load artisan overview.'); })
        .finally(() => { if (current) setOverviewLoading(false); });
    });
    return () => { current = false; };
  }, [refresh, overviewRefresh]);
  if (selected) return <ArtisanReview key={selected.id} application={selected} onUpdated={setSelected} onClose={() => {
    setSelected(null); setLoading(true); setRefresh(value => value + 1);
  }} onChanged={() => {
    setSelected(null); setPage(0); setLoading(true); setError(''); setRefresh(value => value + 1); setMessage('Application changes saved.');
  }} />;
  return <div className="space-y-5 text-cocoa">
    <section aria-label="Artisan overview" className="rounded-2xl bg-white p-4 shadow-sm sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-heading text-xl font-bold">Artisan overview</h2>
        <button type="button" disabled={overviewLoading} className="min-h-11 text-sm font-semibold underline disabled:opacity-50"
          onClick={() => setOverviewRefresh(value => value + 1)}>Refresh overview</button>
      </div>
      <p className="mt-1 text-sm text-cocoa/70">Current application statuses across all artisans, independent of directory filters. Invitations without an application are not counted. Select a status to show its applications, or Total applications to show all; this clears other directory filters.</p>
      {overviewLoading && <p role="status" className="mt-3">Loading artisan overview...</p>}
      {overviewError && <p role="alert" className="mt-3 text-red-700">{overviewError}</p>}
      {!overviewLoading && !overviewError && overview && <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[{ label: 'Total applications', status: '', count: overview.total },
          ...artisanStatuses.map(status => ({ label: status, status, count: overview.counts[status] }))].map(({ label, status, count }) =>
          <button key={label} type="button" aria-controls="artisan-directory"
            aria-pressed={filter.status === status && !filter.search && !filter.skill && filter.minimumRating === null}
            className="rounded-xl bg-cream p-3 text-left text-cocoa hover:bg-mustard/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cocoa aria-pressed:ring-2 aria-pressed:ring-cocoa"
            onClick={() => {
              setSearch(''); setSkill(''); setLoading(true); setError(''); setPage(0);
              setFilter({ search: '', status, skill: '', minimumRating: null });
            }}>
            <span className="block text-xs underline">{label}</span>{' '}
            <span className="block text-2xl font-bold">{count.toLocaleString('en-IN')}</span>
          </button>)}
      </div>}
    </section>
    <section id="artisan-directory" aria-labelledby="artisan-directory-title" className="space-y-4 rounded-2xl bg-white p-4 shadow-sm sm:p-6">
      <h2 id="artisan-directory-title" className="font-heading text-2xl font-bold">Artisan applications</h2>
      <p className="text-sm">Private applications and working profiles, not a public artisan directory. Unapproved applications without payment history expire after 180 days without an update.</p>
      <AllArtisanPayments onChanged={() => setRefresh(value => value + 1)} />
      {message && <p role="status">{message}</p>}
      <form role="search" aria-label="Search artisans" className="flex flex-wrap items-end gap-3" onSubmit={event => {
        event.preventDefault(); setLoading(true); setError(''); setPage(0); setFilter(current => ({ ...current, search: search.trim(), skill: skill.trim() })); setRefresh(value => value + 1);
      }}>
        <label className="min-w-0 flex-1 text-sm">Name, mobile, skill or location<input maxLength={100} value={search}
          onChange={event => setSearch(event.target.value)} className="mt-1 block min-h-11 w-full rounded border p-2" /></label>
        <label className="text-sm">Filter status<select value={filter.status} onChange={event => {
          setLoading(true); setError(''); setPage(0); setFilter(current => ({ ...current, status: event.target.value }));
        }} className="mt-1 block min-h-11 w-full rounded border p-2"><option value="">All statuses</option>
          {artisanStatuses.map(value => <option key={value}>{value}</option>)}
        </select></label>
        <label className="min-w-0 flex-1 text-sm">Skill / can create<input maxLength={100} value={skill}
          onChange={event => setSkill(event.target.value)} className="mt-1 block min-h-11 w-full rounded border p-2" /></label>
        <label className="text-sm">Minimum skill rating<select value={filter.minimumRating ?? ''} onChange={event => {
          setLoading(true); setError(''); setPage(0); setFilter(current => ({ ...current, minimumRating: event.target.value ? Number(event.target.value) : null }));
        }} className="mt-1 block min-h-11 w-full rounded border p-2">
          <option value="">All ratings (including unrated)</option>
          {[1, 2, 3, 4, 5].map(rating => <option key={rating} value={rating}>{rating}+ / 5</option>)}
        </select></label>
        <button disabled={loading} className="min-h-11 rounded-full bg-cocoa px-5 py-2 font-semibold text-cream disabled:opacity-50">Search / refresh</button>
      </form>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {loading ? <p role="status">Loading applications...</p> : !error && <>
        <p className="text-sm">{total} application{total === 1 ? '' : 's'} found</p>
        <ul className="grid gap-3 md:grid-cols-2">{rows.map(application => <li key={application.id} className="min-w-0 rounded-xl border border-mustard/40 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h3 className="min-w-0 flex-1 basis-48 break-words font-semibold">{application.details.fullName}</h3>
            <div className="flex max-w-full flex-wrap items-center gap-2">
              <span aria-label={`Current status: ${application.status}`}
                className={`inline-flex min-h-11 items-center rounded-full px-3 py-1 text-sm font-bold ${statusColors[application.status]}`}>{application.status}</span>
              <button type="button" title="View payment details"
                className="inline-flex min-h-11 max-w-full flex-wrap items-center gap-x-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-sm text-emerald-900 hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
                onClick={() => setPaymentArtisan({ id: application.id, name: application.details.fullName })}
                aria-label={`Total paid for ${application.details.fullName}: ${currency.format(application.total_paid)}. View payment details`}>
                <span className="whitespace-nowrap text-xs font-semibold">Total paid:</span>
                <span className="break-all font-bold tabular-nums">{currency.format(application.total_paid)}</span>
              </button>
            </div>
          </div>
          <ArtisanWorkSummary application={application} checkedAt={workCheckedAt} />
          <div className="mt-2 flex flex-wrap items-center gap-x-2">
            <span className="text-sm font-semibold">Skill rating</span>
            {application.skill_rating ? <span role="img" aria-label={`Skill rating: ${application.skill_rating} out of 5 stars`}
              className="inline-flex items-center gap-2">
              <span aria-hidden="true" className="text-xl tracking-wider text-amber-700">{'★'.repeat(application.skill_rating)}{'☆'.repeat(5 - application.skill_rating)}</span>
              <span aria-hidden="true" className="text-sm font-bold tabular-nums">{application.skill_rating}/5</span>
            </span> : <span className="text-sm">Not rated</span>}
          </div>
          <p className="text-sm">{application.details.city}, {application.details.state}</p>
          <p className="break-words text-sm">Preferred language / contact time: {application.details.language || 'Not provided'}</p>
          <p className="mt-1 line-clamp-2 break-words text-sm">{application.details.skills}</p>
          <p className="mt-2 text-sm font-semibold">National / government ID: {identityStatus(application)}</p>
          {application.identity_verification_required && <p className="text-sm">Manual video ID review: {application.identity_live_reviewed_at ? 'Completed (not provider-verified)' : 'Pending'}</p>}
          {application.capabilities && <p className="mt-1 line-clamp-2 break-words text-sm">Can create: {application.capabilities}</p>}
          <button onClick={() => { setMessage(''); setSelected(application); }} className="mt-2 min-h-11 underline">Review {application.details.fullName}</button>
          <button type="button" onClick={() => setPaymentArtisan({ id: application.id, name: application.details.fullName })}
            aria-label={`Payments for ${application.details.fullName}`} title="Payments"
            className="ml-4 inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-cocoa/30">
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 5h14M5 9h14M7 5c9 0 9 9 0 9H5l9 6" />
            </svg>
          </button>
          <button type="button" className="ml-3 min-h-11 rounded-full border border-cocoa/30 px-4 text-sm font-semibold"
            onClick={() => setWorkArtisan({ id: application.id, name: application.details.fullName,
              email: application.contact_email ?? null, approved: application.status === 'Approved' })}>
            {application.status === 'Approved' ? 'Assign Work' : 'Work history'}
          </button>
        </li>)}</ul>
        <div className="flex flex-wrap items-center gap-4">
          <button disabled={page === 0} onClick={() => { setLoading(true); setError(''); setPage(value => value - 1); }} className="min-h-11 underline disabled:opacity-40">Previous</button>
          <span className="text-sm">Page {page + 1}</span>
          <button disabled={(page + 1) * 25 >= total} onClick={() => { setLoading(true); setError(''); setPage(value => value + 1); }} className="min-h-11 underline disabled:opacity-40">Next</button>
        </div>
      </>}
    </section>
    <ArtisanInvitations />
    {paymentArtisan && <ArtisanPayments artisan={paymentArtisan} onClose={() => setPaymentArtisan(null)}
      onChanged={() => setRefresh(value => value + 1)} />}
    {workArtisan && <ArtisanWorkAssignments artisan={workArtisan} onClose={() => {
      setWorkArtisan(null); setLoading(true); setRefresh(value => value + 1);
    }} />}
  </div>;
}
