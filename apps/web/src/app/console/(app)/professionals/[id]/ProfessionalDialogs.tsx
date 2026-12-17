'use client';

import {
  AdminProfessionalNote,
  ProfessionalStandingResult,
  type AdminProfessionalRecord,
  type RevocationReasonCode,
} from '@tatva/contracts';
import { useState } from 'react';
import type { ZodType } from 'zod';
import { WhatHappens } from '@/components/admin/Operations';
import { ReasonDialog } from '@/components/admin/ReasonDialog';
import { SelectField, TextAreaField } from '@/components/ui/Field';
import { Banner } from '@/components/ui/Status';
import { AdminApiError, adminSend, isSignedOut, writeError } from '@/lib/admin-client';
import { REGISTER_COPY, reasonLabel, REVOCATION_OPTIONS } from '@/lib/professionals-register';

export type ProfessionalAction = 'hide' | 'show' | 'revoke' | 'reinstate' | 'note';

function problemOf(err: unknown, action: ProfessionalAction): { text: string; changed: boolean } {
  if (err instanceof AdminApiError && err.code === 'SELF_ACTION_NOT_ALLOWED') {
    return {
      text: action === 'reinstate' ? REGISTER_COPY.ownSuspension : REGISTER_COPY.ownAccount,
      changed: false,
    };
  }
  if (err instanceof AdminApiError && err.status === 409) {
    return { text: REGISTER_COPY.changed, changed: true };
  }
  return { text: writeError(err), changed: false };
}

/**
 * Hide and show the listing (C1), suspend and reinstate verification (C2) and add a note (R). Each
 * says what homeowners and the professional will see, and the typed text is kept when a save fails.
 */
export function ProfessionalDialogs({
  record,
  action,
  onClose,
  onDone,
}: {
  record: AdminProfessionalRecord;
  action: ProfessionalAction | null;
  onClose: () => void;
  onDone: (toast: string) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [code, setCode] = useState<'' | RevocationReasonCode>('');
  const [note, setNote] = useState('');
  const [fieldShown, setFieldShown] = useState(false);
  const [last, setLast] = useState<ProfessionalAction | null>(null);
  // A fresh dialog each time one opens (adjusting state during render, not in an effect).
  if (action !== last) {
    setLast(action);
    setError(null);
    setBlocked(false);
    setCode('');
    setNote('');
    setFieldShown(false);
  }
  const name = record.display_name;
  const path = `/professionals/${record.id}`;

  async function save<T>(
    to: string,
    body: unknown,
    schema: ZodType<T>,
    reason: string,
    toast: (result: T) => string,
  ) {
    if (!action) return;
    setSaving(true);
    setError(null);
    try {
      onDone(toast(await adminSend('POST', `${path}${to}`, body, schema, reason)));
    } catch (err) {
      if (isSignedOut(err)) return;
      const p = problemOf(err, action);
      setError(p.text);
      setBlocked(p.changed);
    } finally {
      setSaving(false);
    }
  }
  /** Read back from the live rule: showing a listing does not always make it live. */
  const standing = (s: ProfessionalStandingResult) =>
    s.live ? `${name} is in the marketplace.` : `${name} is not in the marketplace.`;
  const common = { submitting: saving, error, onClose, confirmDisabled: blocked, guide: true };

  return (
    <>
      <ReasonDialog
        {...common}
        open={action === 'hide'}
        title={`Hide ${name} from the marketplace?`}
        body={null}
        level="C1"
        confirmLabel="Hide listing"
        confirmLoadingLabel="Hiding"
        onConfirm={(r) =>
          void save('/listing', { action: 'hide' }, ProfessionalStandingResult, r, standing)
        }
      >
        <WhatHappens
          title="What happens"
          items={[
            'Homeowners stop seeing the profile and projects within seconds.',
            'Verification stays in place, and open conversations continue.',
            'The professional is not told automatically. Contact them if they need to know.',
          ]}
        />
      </ReasonDialog>
      <ReasonDialog
        {...common}
        open={action === 'show'}
        title={`Show ${name} in the marketplace?`}
        body="The profile returns to the marketplace if nothing else holds it back."
        level="C1"
        confirmLabel="Show listing"
        confirmLoadingLabel="Showing"
        onConfirm={(r) =>
          void save('/listing', { action: 'show' }, ProfessionalStandingResult, r, standing)
        }
      />
      <ReasonDialog
        {...common}
        open={action === 'revoke'}
        title={`Suspend the verification of ${name}?`}
        body={null}
        destructive
        level="C2"
        confirmLabel="Suspend verification"
        confirmLoadingLabel="Suspending"
        confirmDisabled={blocked || code === ''}
        onConfirmBlocked={() => setFieldShown(true)}
        onConfirm={(r) =>
          void save(
            '/verification-status',
            { action: 'revoke', reason_code: code },
            ProfessionalStandingResult,
            r,
            standing,
          )
        }
      >
        <WhatHappens
          title="What happens"
          items={[
            'Homeowners stop seeing the profile and projects within seconds.',
            'The professional is told, with the reason you choose below.',
            'They can still sign in, and open conversations continue.',
            'A different staff member must reinstate it.',
          ]}
        />
        <SelectField
          label="Reason the professional sees"
          value={code}
          disabled={saving}
          error={fieldShown && code === '' ? 'Choose a reason.' : null}
          onChange={(e) => setCode(e.target.value as RevocationReasonCode)}
        >
          <option value="" disabled>
            Choose a reason
          </option>
          {REVOCATION_OPTIONS.map((c) => (
            <option key={c} value={c}>
              {reasonLabel(c)}
            </option>
          ))}
        </SelectField>
      </ReasonDialog>
      <ReasonDialog
        {...common}
        open={action === 'reinstate'}
        title={`Reinstate the verification of ${name}?`}
        body="The profile returns to the marketplace if nothing else holds it back. The professional is told."
        level="C2"
        confirmLabel="Reinstate verification"
        confirmLoadingLabel="Reinstating"
        confirmDisabled={blocked || record.verification_suspension?.by_you === true}
        notice={
          record.verification_suspension?.by_you ? (
            <Banner tone="info" title={REGISTER_COPY.ownSuspension} live={false} />
          ) : null
        }
        onConfirm={(r) =>
          void save(
            '/verification-status',
            { action: 'reinstate' },
            ProfessionalStandingResult,
            r,
            standing,
          )
        }
      />
      <ReasonDialog
        {...common}
        open={action === 'note'}
        title="Add an internal note"
        body={REGISTER_COPY.noteGuide}
        level="R"
        confirmLabel="Save note"
        confirmLoadingLabel="Saving"
        confirmDisabled={blocked || note.trim() === ''}
        onConfirmBlocked={() => setFieldShown(true)}
        onConfirm={(r) =>
          void save('/notes', { body: note.trim() }, AdminProfessionalNote, r, () => 'Note saved.')
        }
      >
        <TextAreaField
          label="Note"
          value={note}
          maxLength={2000}
          readOnly={saving}
          error={fieldShown && note.trim() === '' ? 'Write the note.' : null}
          onChange={(e) => setNote(e.target.value)}
        />
      </ReasonDialog>
    </>
  );
}
