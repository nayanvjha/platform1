'use client';

import type { AdminProfessionalRecord } from '@tatva/contracts';
import { useState } from 'react';
import { longDate } from '@/lib/admin-list';
import { EXTRAS_COPY, qualificationDetail } from '@/lib/professional-extras';
import { Button } from '../ui/Button';
import { RegionError } from './Operations';
import operations from './operations.module.css';
import styles from './professional-extras.module.css';
import { StaffFileImage } from './StaffFileImage';

type Qualification = AdminProfessionalRecord['qualifications'][number];

/** The logo, opened under the reason already given; a failed open can be tried again. */
export function StaffLogo({
  fileId,
  reason,
  name,
}: {
  fileId: string | null;
  reason: string | null;
  name: string;
}) {
  const [attempt, setAttempt] = useState(0);
  if (!fileId) return <p className={operations.small}>{EXTRAS_COPY.noLogo}</p>;
  return (
    <StaffFileImage
      key={`${fileId}:${attempt}`}
      fileId={fileId}
      reason={reason}
      className={styles.logo}
      alt={`Logo of ${name}`}
      failed={
        <RegionError
          text={EXTRAS_COPY.logoFailed}
          action={
            <Button
              variant="secondary"
              size="sm"
              aria-label="Try the logo again"
              onClick={() => setAttempt((n) => n + 1)}
            >
              Try again
            </Button>
          }
        />
      }
    />
  );
}

/** The professional's own words: the title, then the kind, who gave it and when. */
export function QualificationWords({ q }: { q: Qualification }) {
  return (
    <span className={styles.lines}>
      <span>{q.title}</span>
      <span className={operations.caption}>{qualificationDetail(q)}</span>
    </span>
  );
}

export const checkedText = (q: Qualification): string =>
  q.checked_at
    ? `Checked by ${q.checked_by ?? 'staff'}, ${longDate(q.checked_at)}`
    : EXTRAS_COPY.notChecked;
