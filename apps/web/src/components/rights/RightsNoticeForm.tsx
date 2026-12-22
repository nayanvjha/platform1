'use client';

import { RightsNoticeReceived } from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { useId, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import styles from './rights-notice.module.css';

/**
 * PT-10 FR-5: the public rights notice form. No sign-in. The reply is the same whatever the
 * content is, so the page never says whether something exists. The text stays in the fields on
 * an error so nothing is lost. Copy kept here, in one place, ready for Hindi.
 * LEGAL GATE: the wording waits for counsel (CQ-05); the page is off in production until then.
 */
export const RIGHTS_NOTICE_COPY = {
  name: 'Your full name',
  email: 'Your email',
  emailHint: 'We send the acknowledgement and any questions here.',
  work: 'The work you own',
  workHint: 'Describe your photograph, drawing or text, and when you made it.',
  ref: 'Where it appears on Tatva',
  refHint: 'Paste the link of the page, or its id.',
  statement:
    'I believe in good faith that this use is not allowed by me or the law, and the information in this notice is accurate.',
  signature: 'Type your full name as your signature',
  send: 'Send notice',
  sending: 'Sending',
  done: 'We have received your notice.',
  doneNext:
    'We will look at it and write to you at the email you gave. The content stays as it is until our team has reviewed the notice.',
  offline: 'You are offline. Connect to send your notice; your text is kept.',
  tooMany: 'Too many notices from this connection. Try again in an hour; your text is kept.',
  failed: 'The notice did not send. Try again; your text is kept.',
  invalid: 'Check the fields marked above.',
} as const;

const C = RIGHTS_NOTICE_COPY;

type Fields = { name: string; email: string; work: string; ref: string; signature: string };
const EMPTY: Fields = { name: '', email: '', work: '', ref: '', signature: '' };

export function RightsNoticeForm() {
  const base = useId();
  const [fields, setFields] = useState<Fields>(EMPTY);
  const [statement, setStatement] = useState(false);
  const [trap, setTrap] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const set = (k: keyof Fields) => (e: { target: { value: string } }) =>
    setFields((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: { preventDefault: () => void }) {
    e.preventDefault();
    if (busy) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setError(C.offline);
      return;
    }
    setBusy(true);
    setError(null);
    const res = await memberFetch('/public/rights-notices', RightsNoticeReceived, {
      method: 'POST',
      body: {
        name: fields.name,
        email: fields.email,
        work: fields.work,
        content_ref: fields.ref,
        statement,
        signature: fields.signature,
        ...(trap ? { website_url: trap } : {}),
      },
    });
    setBusy(false);
    if (res.ok) {
      setDone(true);
      return;
    }
    setError(
      res.status === 0
        ? C.offline
        : res.status === 429
          ? C.tooMany
          : res.status === 400
            ? C.invalid
            : C.failed,
    );
  }

  if (done) {
    return (
      <div role="status" className={styles.done}>
        <p className="t-title-3">{C.done}</p>
        <p>{C.doneNext}</p>
      </div>
    );
  }

  const field = (k: keyof Fields, label: string, hint?: string, long = false, type = 'text') => {
    const fid = `${base}-${k}`;
    return (
      <div className={styles.field}>
        <label htmlFor={fid} className="t-label">
          {label}
        </label>
        {long ? (
          <textarea
            id={fid}
            value={fields[k]}
            onChange={set(k)}
            required
            maxLength={1000}
            rows={4}
            aria-describedby={hint ? `${fid}-hint` : undefined}
          />
        ) : (
          <input
            id={fid}
            type={type}
            value={fields[k]}
            onChange={set(k)}
            required
            maxLength={k === 'ref' ? 500 : k === 'email' ? 254 : 120}
            autoComplete={k === 'name' ? 'name' : k === 'email' ? 'email' : 'off'}
            aria-describedby={hint ? `${fid}-hint` : undefined}
          />
        )}
        {hint ? (
          <p id={`${fid}-hint`} className={`t-small ${styles.hint}`}>
            {hint}
          </p>
        ) : null}
      </div>
    );
  };

  return (
    <form className={styles.form} onSubmit={(e) => void submit(e)} noValidate={false}>
      {field('name', C.name)}
      {field('email', C.email, C.emailHint, false, 'email')}
      {field('work', C.work, C.workHint, true)}
      {field('ref', C.ref, C.refHint)}
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={statement}
          onChange={(e) => setStatement(e.target.checked)}
          required
        />
        <span>{C.statement}</span>
      </label>
      {field('signature', C.signature)}
      {/* Honeypot: hidden from people and screen readers; a bot that fills it stores nothing. */}
      <div className={styles.trap} aria-hidden="true">
        <label htmlFor={`${base}-site`}>Website</label>
        <input
          id={`${base}-site`}
          tabIndex={-1}
          autoComplete="off"
          value={trap}
          onChange={(e) => setTrap(e.target.value)}
        />
      </div>
      {error ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
      <div>
        <button type="submit" className={buttonClass('primary')} disabled={busy || !statement}>
          {busy ? C.sending : C.send}
        </button>
      </div>
    </form>
  );
}
