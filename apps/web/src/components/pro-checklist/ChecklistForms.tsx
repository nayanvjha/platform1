'use client';

import {
  PROFILE_BIO_CHARS,
  PROFILE_HEADLINE_CHARS,
  ProfessionalPhotoChecks,
  ProfessionalUpdateResult,
} from '@tatva/contracts';
import { Button } from '@tatva/ui-web/ui/Button';
import { Field, TextAreaField } from '@tatva/ui-web/ui/Field';
import { type FormEvent, useState } from 'react';
import { uploadRoomPhoto } from '@/components/ai-helpers/ai-client';
import { wallFileProblem } from '@/components/wall-studio/wall-model';
import { memberFetch } from '@/lib/member-api';

/** HZ-02: the checklist items a professional fills in on the web itself (own profile only). */
const FAILED = "That didn't save. Try again.";
const words = {
  headline: { label: 'Your headline', chars: PROFILE_HEADLINE_CHARS },
  bio: { label: 'About you', chars: PROFILE_BIO_CHARS },
} as const;

export function TextForm({
  field,
  initial,
  onSaved,
}: {
  field: 'headline' | 'bio';
  initial: string;
  onSaved: () => Promise<void>;
}) {
  const { label, chars } = words[field];
  const [text, setText] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const length = text.trim().length;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (length < chars.min || length > chars.max) {
      setError(`Write ${chars.min} to ${chars.max} characters. You have ${length}.`);
      return;
    }
    setBusy(true);
    setError(null);
    const r = await memberFetch('/professionals/me', ProfessionalUpdateResult, {
      method: 'PATCH',
      body: { [field]: text.trim() },
    });
    if (r.ok) await onSaved();
    else setError(FAILED);
    setBusy(false);
  }

  const input = {
    label,
    value: text,
    error,
    helper: `${length} of ${chars.min} to ${chars.max} characters`,
    onChange: (e: { target: { value: string } }) => setText(e.target.value),
    autoFocus: true,
  };
  return (
    <form onSubmit={(e) => void save(e)} noValidate>
      {field === 'bio' ? <TextAreaField {...input} rows={5} /> : <Field {...input} />}
      <Button type="submit" size="sm" loading={busy}>
        Save
      </Button>
    </form>
  );
}

/**
 * The profile picture: sent through the file pipeline, then remembered as the picture to use once
 * Tatva has checked it (`photo-checks`), as the phone does.
 */
export function PictureForm({ onSaved }: { onSaved: () => Promise<void> }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function send(file: File | undefined) {
    if (!file) return;
    const problem = wallFileProblem(file);
    if (problem) {
      setError(
        problem === 'type' ? 'Choose a JPEG, PNG or WebP picture.' : 'Choose a smaller picture.',
      );
      return;
    }
    setBusy(true);
    setError(null);
    const up = await uploadRoomPhoto(file, undefined, { purpose: 'cover' });
    const set = up.ok
      ? await memberFetch('/professionals/me/photo-checks/profile_photo', ProfessionalPhotoChecks, {
          method: 'PUT',
          body: { file_id: up.fileId },
        })
      : null;
    if (set?.ok) await onSaved();
    else setError("That picture didn't send. Try again.");
    setBusy(false);
  }

  return (
    <Field
      label="Choose a picture"
      type="file"
      accept="image/jpeg,image/png,image/webp"
      disabled={busy}
      error={error}
      helper={
        busy ? 'Sending your picture' : 'JPEG, PNG or WebP. Tatva checks it before clients see it.'
      }
      onChange={(e) => void send(e.target.files?.[0])}
    />
  );
}
