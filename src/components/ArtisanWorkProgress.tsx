import { useEffect, useRef, useState } from 'react';
import { readWorkProgress, submitWorkProgress, type WorkProgressAssignment } from '../services/artisanWork';
import { workProgressLabels, type WorkProgressDetails } from '../../supabase/functions/_shared/artisanWorkProgressEmail';

const input = 'mt-1 block min-h-11 w-full rounded border border-cocoa/30 bg-white p-2 font-normal';

export default function ArtisanWorkProgress({ token: suppliedToken }: { token?: string } = {}) {
  const [token] = useState(() => suppliedToken ?? new URLSearchParams(window.location.hash.slice(1)).get('progress') ?? '');
  const [assignment, setAssignment] = useState<WorkProgressAssignment | null>(null);
  const [quantities, setQuantities] = useState<string[]>([]);
  const [status, setStatus] = useState<WorkProgressDetails['status']>('on_track');
  const [expectedDate, setExpectedDate] = useState('');
  const [comment, setComment] = useState('');
  const [error, setError] = useState(() => /^[a-f0-9]{64}$/.test(token) ? '' : 'Invalid progress link. Contact Luvia.');
  const [today] = useState(() => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date()));
  const [busy, setBusy] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [saved, setSaved] = useState(false);
  const request = useRef<{ id: string; details: WorkProgressDetails } | null>(null);
  useEffect(() => {
    let active = true;
    if (!/^[a-f0-9]{64}$/.test(token)) return;
    void readWorkProgress(token).then(value => {
      if (!active) return;
      setAssignment(value);
      setQuantities(value.items.map((_, index) => String(value.latestUpdate?.details.completedQuantities[index] ?? 0)));
      setExpectedDate(value.latestUpdate?.details.expectedDate ?? '');
    }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Unable to load work progress.'); });
    return () => { active = false; };
  }, [token]);
  return <section className="mx-auto max-w-2xl space-y-4 rounded-xl bg-white p-4 sm:p-6">
    <h1 className="font-heading text-2xl font-bold">Your work progress</h1>
    <p className="text-sm">Keep this link private. Report work completed so far, not just since your last update. For urgent help, email <a className="underline" href="mailto:info@luviacreations.com">info@luviacreations.com</a>.</p>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {!assignment && !error && <p role="status">Loading your assignment...</p>}
    {assignment && <>
      <p>Hello {assignment.recipientName}. <strong>{assignment.subject}</strong><br />
        Delivery due: <time dateTime={assignment.deliveryDate}>{assignment.deliveryDate}</time></p>
      {assignment.completedAt ? <p role="status">This assignment is completed. No further updates are needed.</p>
        : <form className="space-y-4" onSubmit={event => {
          event.preventDefault();
          setError('');
          if (!request.current) {
            if (quantities.some((quantity, index) => !/^\d{1,5}$/.test(quantity)
              || Number(quantity) > assignment.items[index]!.quantity)) {
              setError('Completed quantities must be whole numbers between zero and the assigned quantity.'); return;
            }
            if (status !== 'on_track' && !comment.trim()) { setError('Please describe the challenge or delay so we can help.'); return; }
            request.current = { id: crypto.randomUUID(), details: {
              completedQuantities: quantities.map(Number), status, expectedDate: expectedDate || null, comment: comment.trim(),
            } };
          }
          const pending = request.current;
          setBusy(true); setAttempted(true);
          void submitWorkProgress(token, pending.id, pending.details).then(() => setSaved(true))
            .catch(reason => setError(reason instanceof Error ? reason.message : 'Unable to confirm your update. Retry the same update.'))
            .finally(() => setBusy(false));
        }}>
          {assignment.latestUpdate && !saved && <p className="text-sm">Last saved update: {new Date(assignment.latestUpdate.createdAt)
            .toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} (India time). Status: {workProgressLabels[assignment.latestUpdate.details.status]}.</p>}
          <fieldset disabled={busy || attempted || saved} className="space-y-4 disabled:opacity-70">
            <legend className="font-semibold">Completed units so far</legend>
            {assignment.items.map((item, index) => <label key={index} className="block text-sm font-semibold">
              {item.name} - completed out of {item.quantity}
              <input type="number" inputMode="numeric" min="0" max={item.quantity} step="1" required className={input}
                value={quantities[index] ?? ''} onChange={event => setQuantities(current => current.map((value, position) =>
                  position === index ? event.target.value : value))} />
            </label>)}
            <label className="block text-sm font-semibold">How is the work going?
              <select className={input} value={status} onChange={event => {
                if (event.target.value === 'on_track' || event.target.value === 'help_needed' || event.target.value === 'delayed') setStatus(event.target.value);
              }}>{Object.entries(workProgressLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
            </label>
            <label className="block text-sm font-semibold">Expected completion date (optional)
              <input type="date" className={input} value={expectedDate}
                min={today}
                onChange={event => setExpectedDate(event.target.value)} />
            </label>
            <label className="block text-sm font-semibold">Comments, challenges or materials needed
              <textarea rows={4} maxLength={2000} required={status !== 'on_track'} className={input} value={comment}
                onChange={event => setComment(event.target.value)} />
            </label>
          </fieldset>
          <p className="text-xs">Work updates only: do not include bank details, ID documents or sensitive personal information. Your response is saved with the assignment and emailed to Luvia. Leave at least one minute between updates (maximum 10 in 24 hours).</p>
          <p className="text-sm">Submitting all units as completed does not close the assignment or approve product quality. Luvia will review the work.</p>
          {saved ? <p role="status" className="rounded-lg border border-green-300 bg-green-50 p-3">Update saved. The admin email notification is queued; email delivery is not yet confirmed.</p>
            : <><button disabled={busy} className="min-h-11 rounded-full bg-cocoa px-5 py-2 font-semibold text-cream disabled:opacity-50">
              {busy ? 'Sending update...' : attempted ? 'Retry same update' : 'Send progress update'}</button>
              {attempted && !busy && <p className="text-sm">Your update is locked to prevent duplicates. Retry the same update to confirm whether it was saved. Reload this page to review saved progress before editing.</p>}</>}
        </form>}
    </>}
  </section>;
}
