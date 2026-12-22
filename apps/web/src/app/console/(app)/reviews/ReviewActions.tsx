'use client';

import { AdminJobReview, type ReviewDecision } from '@tatva/contracts';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ReasonDialog } from '@/components/admin/ReasonDialog';
import styles from '@/components/admin/console.module.css';
import { SelectField, TextAreaField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { useOnline } from '@/components/ui/useOnline';
import { adminSend, OFFLINE_LINE, writeError } from '@/lib/admin-client';
import { DECISION_REASON_LABEL } from './columns';

type Decision = ReviewDecision['decision'];
type Reason = ReviewDecision['reason_code'];

/** What each decision does, as the member will see it (the staff note stays private). */
export const DECISION_LINE: Record<Decision, string> = {
  publish:
    'The review shows on the profile again and counts in the rating. Any open dispute closes.',
  hold: 'The review is hidden from the profile and the rating while Tatva keeps checking.',
  remove:
    'The review is taken off the profile and out of the rating for good. Its author is told it was removed.',
};
const LABEL: Record<Decision, string> = { publish: 'Publish', hold: 'Hold', remove: 'Remove' };
const TOAST: Record<Decision, string> = {
  publish: 'Review published',
  hold: 'Review held',
  remove: 'Review removed',
};
/** The reason that fits each decision first, so the common case is one tap. */
const DEFAULT_REASON: Record<Decision, Reason> = {
  publish: 'staff_restored',
  hold: 'private_data',
  remove: 'abusive',
};
export const NOTE_FOR_OTHER = 'Say what you saw in the note.';

/**
 * Row actions (HZ-05, SCR-82): Publish, Hold or Remove, each with a reason code and an optional staff
 * note (required for "Other"), under an action reason (R; Remove is C1). Support sees them disabled.
 */
export function ReviewRowActions({ review, canAct }: { review: AdminJobReview; canAct: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const online = useOnline();
  const [decision, setDecision] = useState<Decision | null>(null);
  const [reason, setReason] = useState<Reason>('staff_restored');
  const [note, setNote] = useState('');
  const [shown, setShown] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const off = !canAct || !online;
  const noteProblem = reason === 'other' && !note.trim() ? NOTE_FOR_OTHER : null;

  async function confirm(actionReason: string) {
    if (!decision) return;
    setSubmitting(true);
    setError(null);
    const body: ReviewDecision = {
      decision,
      reason_code: reason,
      ...(note.trim() ? { note: note.trim() } : {}),
    };
    try {
      await adminSend('POST', `/reviews/${review.id}/decision`, body, AdminJobReview, actionReason);
      toast(TOAST[decision]);
      setDecision(null);
      router.refresh();
    } catch (err) {
      setError(writeError(err));
    } finally {
      setSubmitting(false);
    }
  }

  const choices: Decision[] = (['publish', 'hold', 'remove'] as const).filter(
    (d) =>
      !(d === 'hold' && review.status === 'held' && review.dispute?.status !== 'open') &&
      !(d === 'remove' && review.status === 'removed'),
  );

  return (
    <>
      <span className={styles.actions}>
        {choices.map((d) => (
          <button
            key={d}
            type="button"
            className={styles.linkButton}
            aria-label={`${LABEL[d]} review ${review.id.slice(0, 8)}`}
            aria-disabled={off || undefined}
            title={canAct ? undefined : 'Requires Ops role'}
            onClick={() => {
              if (off) return;
              setReason(DEFAULT_REASON[d]);
              setNote('');
              setShown(false);
              setError(null);
              setDecision(d);
            }}
          >
            {LABEL[d]}
          </button>
        ))}
      </span>
      <ReasonDialog
        open={decision !== null}
        title={decision ? `${LABEL[decision]} this review?` : ''}
        body={decision ? DECISION_LINE[decision] : ''}
        confirmLabel={decision ? `${LABEL[decision]} review` : ''}
        confirmLoadingLabel="Saving"
        destructive={decision === 'remove'}
        level={decision === 'remove' ? 'C1' : 'R'}
        submitting={submitting}
        error={!online ? OFFLINE_LINE : error}
        confirmDisabled={!online || noteProblem !== null}
        onConfirmBlocked={() => setShown(true)}
        onConfirm={(r) => void confirm(r)}
        onClose={() => setDecision(null)}
      >
        <SelectField
          label="Reason"
          value={reason}
          onChange={(e) => setReason(e.target.value as Reason)}
        >
          {(Object.keys(DECISION_REASON_LABEL) as Reason[]).map((r) => (
            <option key={r} value={r}>
              {DECISION_REASON_LABEL[r]}
            </option>
          ))}
        </SelectField>
        <TextAreaField
          label={reason === 'other' ? 'Staff note' : 'Staff note (optional)'}
          value={note}
          maxLength={1000}
          helper="Only staff see this note."
          error={shown ? noteProblem : null}
          onChange={(e) => setNote(e.target.value)}
        />
      </ReasonDialog>
    </>
  );
}
