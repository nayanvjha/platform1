'use client';

import {
  DIRECTORY_BUDGET_LABEL,
  LOOK_REQUEST_COPY as C,
  LOOK_REQUEST_NOTE_MAX,
  LookRequestCreated,
  lookRequestError,
  type LookRequestInput,
  type LookResults,
} from '@tatva/contracts';
import { useRef, useState } from 'react';
import styles from '@/app/site/professionals/professionals.module.css';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { TextAreaField } from '@/components/ui/Field';
import { useOnline } from '@/components/ui/useOnline';
import { memberFetch } from '@/lib/member-api';

/**
 * INT-03 FR-8 "Tell us what you need", for a look nobody fits. The member reads what is sent (the
 * trade, looks, budget and city on the page) and may add a note. Staff read it; no professional does.
 */
export function LookRequest({ applied }: { applied: LookResults['applied'] }) {
  const online = useOnline();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const inFlight = useRef(false);
  /** One key for one set of words: a retry is the same request, a changed note is a new one. */
  const parcel = useRef<{ note: string; key: string } | null>(null);

  // With a look, budget or city chosen the note is extra; with none it is the whole request.
  const noteOptional = Boolean(applied.styles.length || applied.budget_band || applied.city);
  const send = async () => {
    if (inFlight.current) return;
    const words = note.trim();
    if (!words && !noteOptional) return setError(C.empty);
    if (parcel.current?.note !== words) parcel.current = { note: words, key: crypto.randomUUID() };
    inFlight.current = true;
    setBusy(true);
    setError(null);
    const body: LookRequestInput = {
      style_ids: applied.styles.map((s) => s.id),
      trade: applied.trade.slug,
      ...(applied.budget_band ? { budget_band: applied.budget_band } : {}),
      ...(applied.city ? { city: applied.city.slug } : {}),
      ...(words ? { note: words } : {}),
    };
    const r = await memberFetch('/discovery/look-requests', LookRequestCreated, {
      method: 'POST',
      headers: { 'idempotency-key': parcel.current.key },
      body,
    });
    inFlight.current = false;
    setBusy(false);
    if (!r.ok) return setError(lookRequestError(r.code, r.status));
    setSent(true);
    setOpen(false);
  };

  if (sent) return <p role="status">{C.sent}</p>;
  return (
    <div>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {C.open}
      </Button>
      <Dialog
        open={open}
        title={C.open}
        body={C.intro}
        confirmLabel={C.send}
        confirmLoadingLabel={C.busy}
        submitting={busy}
        confirmDisabled={!online}
        error={online ? error : C.offline}
        onConfirm={() => void send()}
        onClose={() => setOpen(false)}
      >
        <div>
          <strong>{C.sending}</strong>
          <p className={styles.meta}>
            {C.trade}: {applied.trade.name}
          </p>
          <p className={styles.meta}>
            {C.looks}: {applied.styles.map((s) => s.name).join(', ') || C.none}
          </p>
          <p className={styles.meta}>
            {C.budget}: {applied.budget_band ? DIRECTORY_BUDGET_LABEL[applied.budget_band] : C.none}
          </p>
          <p className={styles.meta}>
            {C.city}: {applied.city?.name ?? C.none}
          </p>
        </div>
        <TextAreaField
          label={noteOptional ? `${C.note} (optional)` : C.note}
          helper={C.noteHelp}
          value={note}
          maxLength={LOOK_REQUEST_NOTE_MAX}
          rows={4}
          onChange={(e) => setNote(e.target.value)}
        />
      </Dialog>
    </div>
  );
}
