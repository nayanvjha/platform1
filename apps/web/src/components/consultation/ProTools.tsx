'use client';

import {
  type ConversationDetail,
  type DeclineEnquiry,
  EnquiryDeclineReason,
  type EnquiryDeclineReason as Reason,
} from '@tatva/contracts';
import { DECLINE_REASON_CHOICE } from '@tatva/core';
import { useRef, useState } from 'react';
import styles from '../plan-studio/studio.module.css';
import { threadApi } from './consultation-client';
import { CONSULT_COPY as C, replyRefusal } from './consultation-copy';

/**
 * HZ-09 FR-7 (web): the professional's other two answers. A call link goes into the thread as the
 * existing `call_link` message, checked by the server; declining uses the enquiry's own reasons and is
 * offered only until the first reply.
 */
export function ProTools({
  detail,
  onSent,
  onDeclined,
}: {
  detail: ConversationDetail;
  onSent: () => void;
  onDeclined: (d: ConversationDetail) => void;
}) {
  const [open, setOpen] = useState<null | 'link' | 'decline'>(null);
  const [url, setUrl] = useState('');
  const [reason, setReason] = useState<Reason | ''>('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One id per link, so a second try after a lost answer never posts it twice.
  const sending = useRef<{ url: string; id: string } | null>(null);
  const show = (what: typeof open) => {
    setOpen(what);
    setError(null);
  };

  async function sendLink(e: React.FormEvent) {
    e.preventDefault();
    const link = url.trim();
    if (!link || busy) return;
    if (sending.current?.url !== link) sending.current = { url: link, id: crypto.randomUUID() };
    setBusy(true);
    setError(null);
    const r = await threadApi.send(detail.id, {
      kind: 'call_link',
      url: link,
      client_msg_id: sending.current.id,
    });
    setBusy(false);
    if (!r.ok) {
      setError(r.code === 'CALL_LINK_INVALID' ? C.linkInvalid : replyRefusal(r.code));
      return;
    }
    sending.current = null;
    setUrl('');
    show(null);
    onSent();
  }

  async function decline(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!reason) {
      setError(C.needReason);
      return;
    }
    const words = note.trim();
    if (reason === 'other' && !words) {
      setError(C.needNote);
      return;
    }
    setBusy(true);
    setError(null);
    const body: DeclineEnquiry = { reason_code: reason, ...(words ? { note: words } : {}) };
    const r = await threadApi.decline(detail.id, body);
    setBusy(false);
    if (r.ok) onDeclined(r.data);
    else setError(r.code === 'DECLINE_NOT_ALLOWED' ? C.declineGone : C.declineFailed);
  }

  const problem = error ? (
    <p role="alert" className={styles.error}>
      {error}
    </p>
  ) : null;
  const buttons = (label: string) => (
    <div className={styles.row}>
      <button type="submit" className={styles.btnPrimary} disabled={busy}>
        {label}
      </button>
      <button type="button" className={styles.btnGhost} onClick={() => show(null)}>
        {C.cancel}
      </button>
    </div>
  );
  if (open === 'link')
    return (
      <form
        onSubmit={(e) => void sendLink(e)}
        noValidate
        style={{ display: 'grid', gap: 'var(--tv-space-12)' }}
      >
        <label className={styles.field}>
          <span>{C.linkField}</span>
          <input
            className={styles.input}
            type="url"
            inputMode="url"
            maxLength={500}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <span className={styles.caption}>{C.linkHint}</span>
        </label>
        {problem}
        {buttons(C.linkSend)}
      </form>
    );
  if (open === 'decline' && detail.can_decline)
    return (
      <form
        onSubmit={(e) => void decline(e)}
        noValidate
        style={{ display: 'grid', gap: 'var(--tv-space-12)' }}
      >
        <label className={styles.field}>
          <span>{C.declineReason}</span>
          <select
            className={styles.select}
            value={reason}
            onChange={(e) => setReason(e.target.value as Reason)}
          >
            <option value="">{C.needReason}</option>
            {EnquiryDeclineReason.options.map((r) => (
              <option key={r} value={r}>
                {DECLINE_REASON_CHOICE[r]}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span>{reason === 'other' ? C.declineNoteNeeded : C.declineNote}</span>
          <textarea
            className={styles.textarea}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <span className={styles.caption}>{C.declineHint}</span>
        </label>
        {problem}
        {buttons(C.declineSend)}
      </form>
    );
  return (
    <div className={styles.row} data-testid="pro-tools">
      <button type="button" className={styles.btn} onClick={() => show('link')}>
        {C.linkOpen}
      </button>
      {detail.can_decline ? (
        <button type="button" className={styles.btnGhost} onClick={() => show('decline')}>
          {C.declineOpen}
        </button>
      ) : null}
    </div>
  );
}
