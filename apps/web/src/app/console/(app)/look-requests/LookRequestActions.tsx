'use client';

import { AdminLookRequest, type LookRequestStatus } from '@tatva/contracts';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ReasonDialog } from '@/components/admin/ReasonDialog';
import styles from '@/components/admin/console.module.css';
import { useToast } from '@/components/ui/Toast';
import { useOnline } from '@/components/ui/useOnline';
import { adminSend, OFFLINE_LINE, writeError } from '@/lib/admin-client';

const ACTION: Record<LookRequestStatus, { label: string; body: string; done: string }> = {
  contacted: {
    label: 'Mark contacted',
    body: 'Someone from Tatva has spoken to the member. This sends nothing to anyone.',
    done: 'Marked contacted',
  },
  closed: {
    label: 'Close',
    body: 'There is nothing more to do on this request. This sends nothing to anyone.',
    done: 'Request closed',
  },
  new: {
    label: 'Open again',
    body: 'The request goes back to the new list. This sends nothing to anyone.',
    done: 'Request open again',
  },
};

/** INT-03 FR-8: move a request on, with a reason for the audit log. */
export function LookRequestActions({ request }: { request: AdminLookRequest }) {
  const router = useRouter();
  const toast = useToast();
  const online = useOnline();
  const [next, setNext] = useState<LookRequestStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function confirm(reason: string) {
    if (!next) return;
    setSubmitting(true);
    setError(null);
    try {
      await adminSend(
        'PATCH',
        `/look-requests/${request.id}`,
        { status: next },
        AdminLookRequest,
        reason,
      );
      toast(ACTION[next].done);
      setNext(null);
      router.refresh();
    } catch (err) {
      setError(writeError(err));
    } finally {
      setSubmitting(false);
    }
  }

  const choices = (['contacted', 'closed', 'new'] as const).filter((s) => s !== request.status);
  return (
    <>
      <span className={styles.actions}>
        {choices.map((s) => (
          <button
            key={s}
            type="button"
            className={styles.linkButton}
            aria-label={`${ACTION[s].label}: request from ${request.member.name ?? 'a member'}`}
            aria-disabled={!online || undefined}
            onClick={() => {
              if (!online) return;
              setError(null);
              setNext(s);
            }}
          >
            {ACTION[s].label}
          </button>
        ))}
      </span>
      <ReasonDialog
        open={next !== null}
        title={next ? `${ACTION[next].label}?` : ''}
        body={next ? ACTION[next].body : ''}
        confirmLabel={next ? ACTION[next].label : ''}
        confirmLoadingLabel="Saving"
        level="R"
        submitting={submitting}
        error={!online ? OFFLINE_LINE : error}
        confirmDisabled={!online}
        onConfirm={(r) => void confirm(r)}
        onClose={() => setNext(null)}
      />
    </>
  );
}
