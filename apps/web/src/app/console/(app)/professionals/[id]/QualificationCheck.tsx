'use client';

import { AdminQualification } from '@tatva/contracts';
import { useState } from 'react';
import { WhatHappens } from '@/components/admin/Operations';
import { QualificationWords } from '@/components/admin/ProfessionalExtras';
import { ReasonDialog } from '@/components/admin/ReasonDialog';
import { Button } from '@/components/ui/Button';
import { AdminApiError, adminSend, isSignedOut, writeError } from '@/lib/admin-client';
import { EXTRAS_COPY } from '@/lib/professional-extras';
import { REGISTER_COPY } from '@/lib/professionals-register';
import type { Qualification } from './ExtrasPanels';

/** The server compared what staff read with what is stored now, or the entry is gone. */
function problemOf(err: unknown): { text: string; reload: boolean } {
  if (err instanceof AdminApiError) {
    if (err.code === 'SELF_ACTION_NOT_ALLOWED')
      return { text: REGISTER_COPY.ownAccount, reload: false };
    if (err.status === 404 || (err.status === 409 && err.details.reason === 'changed'))
      return { text: EXTRAS_COPY.wordsChanged, reload: true };
    if (err.status === 409) return { text: EXTRAS_COPY.checkChanged, reload: true };
  }
  return { text: writeError(err), reload: false };
}

/**
 * Mark a stated qualification as checked, or take the mark away (C1, D-PM-08). The entry's
 * `updated_at` goes with the change, so words nobody read are never shown as checked.
 */
export function QualificationCheck({
  professionalId,
  entry,
  onClose,
  onDone,
  onReload,
}: {
  professionalId: string;
  entry: Qualification | null;
  onClose: () => void;
  onDone: (toast: string) => void;
  /** Reads the record again after a conflict. */
  onReload: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<{ text: string; reload: boolean } | null>(null);
  const [last, setLast] = useState<Qualification | null>(null);
  // A fresh dialog each time one opens (adjusting state during render, not in an effect).
  if (entry !== last) {
    setLast(entry);
    setProblem(null);
  }
  const checked = entry?.checked_at != null;

  async function save(q: Qualification, reason: string) {
    setSaving(true);
    setProblem(null);
    try {
      await adminSend(
        'POST',
        `/professionals/${professionalId}/qualifications/${q.id}/check`,
        { checked: !checked, if_updated_at: q.updated_at },
        AdminQualification,
        reason,
      );
      onDone(checked ? `Check removed: ${q.title}.` : `Marked as checked: ${q.title}.`);
    } catch (err) {
      if (!isSignedOut(err)) setProblem(problemOf(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <ReasonDialog
      open={entry !== null}
      title={checked ? 'Remove the check from this entry?' : 'Mark this entry as checked?'}
      body={null}
      level="C1"
      guide
      confirmLabel={checked ? 'Remove check' : 'Mark as checked'}
      confirmLoadingLabel="Saving"
      submitting={saving}
      error={problem?.text ?? null}
      confirmDisabled={problem?.reload}
      onConfirm={(reason) => {
        if (entry) void save(entry, reason);
      }}
      onClose={onClose}
    >
      {problem?.reload ? (
        <div>
          <Button variant="secondary" size="sm" onClick={onReload}>
            Reload the record
          </Button>
        </div>
      ) : null}
      {entry ? <QualificationWords q={entry} /> : null}
      <WhatHappens
        title="What happens"
        items={
          checked
            ? ['Homeowners see that Tatva has not checked it.', 'The entry stays on the profile.']
            : [
                'Homeowners see "Checked by Tatva" next to it.',
                'If the professional edits the entry, the check is removed.',
              ]
        }
      />
    </ReasonDialog>
  );
}
