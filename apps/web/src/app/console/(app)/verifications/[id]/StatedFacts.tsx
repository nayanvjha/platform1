'use client';

import { AdminProfessionalRecord } from '@tatva/contracts';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { RegionError } from '@/components/admin/Operations';
import { checkedText, QualificationWords, StaffLogo } from '@/components/admin/ProfessionalExtras';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { Fact, Region } from '@/components/verification/Parts';
import { adminRead, isSignedOut } from '@/lib/admin-client';
import { declarationText, EXTRAS_COPY, priceText } from '@/lib/professional-extras';
import { reasonFor } from '@/lib/verification-session';
import styles from './case.module.css';

type State = { at: 'loading' | 'failed' } | { at: 'ready'; record: AdminProfessionalRecord };

/**
 * What the professional added about themselves, and the declaration sent with this case (D-PM-10).
 * The case answer does not carry it: it is read from the professional's record, audited with the
 * reason already given for the case. A failure stays inside this panel; the case can be decided.
 */
export function StatedFacts({
  caseId,
  professionalId,
  reasonsGiven,
  onNeedReason,
}: {
  caseId: string;
  professionalId: string;
  /** Counts the times a reason was given on this page, so a waiting panel reads again. */
  reasonsGiven: number;
  /** "Try again" after the 30 minutes a reason lasts. */
  onNeedReason: () => void;
}) {
  const [state, setState] = useState<State>({ at: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [given, setGiven] = useState(reasonsGiven);
  const panel = useRef<HTMLDivElement>(null);
  const reason = reasonFor(caseId);

  function again() {
    setState({ at: 'loading' });
    setAttempt((n) => n + 1);
    // The button that was pressed goes away; the keyboard stays with the panel.
    panel.current?.focus();
  }
  if (given !== reasonsGiven) {
    setGiven(reasonsGiven);
    if (state.at === 'failed') {
      setState({ at: 'loading' });
      setAttempt((n) => n + 1);
    }
  }

  useEffect(() => {
    let here = true;
    const why = reasonFor(caseId);
    const read = why
      ? adminRead(`/professionals/${professionalId}`, AdminProfessionalRecord, {
          accessReason: why,
        })
      : Promise.reject(new Error('reason'));
    read
      .then((record) => {
        if (here) setState({ at: 'ready', record });
      })
      .catch((err: unknown) => {
        if (here && !isSignedOut(err)) setState({ at: 'failed' });
      });
    return () => {
      here = false;
    };
  }, [caseId, professionalId, attempt]);

  return (
    <div ref={panel} tabIndex={-1} className={styles.stated}>
      <Region
        label="Added by the professional"
        title="Added by the professional"
        busy={state.at === 'loading'}
      >
        {state.at === 'ready' ? (
          <Facts r={state.record} caseId={caseId} reason={reason} />
        ) : state.at === 'loading' ? (
          <Skeleton lines={3} label="Loading what the professional added" />
        ) : (
          <RegionError
            text={EXTRAS_COPY.loadFailed}
            action={
              <Button
                variant="secondary"
                size="sm"
                onClick={() => (reasonFor(caseId) ? again() : onNeedReason())}
              >
                Try again
              </Button>
            }
          />
        )}
      </Region>
    </div>
  );
}

function Facts({
  r,
  caseId,
  reason,
}: {
  r: AdminProfessionalRecord;
  caseId: string;
  reason: string | null;
}) {
  const declaration = r.declarations.find((d) => d.case_id === caseId);
  return (
    <>
      <div className={styles.statedFacts}>
        <Fact label="Logo">
          <StaffLogo fileId={r.logo_file_id} reason={reason} name={r.display_name} />
        </Fact>
        <Fact label="Qualifications">
          {r.qualifications.length > 0 ? (
            <ul className={styles.statedList}>
              {r.qualifications.map((q) => (
                <li key={q.id}>
                  <QualificationWords q={q} />
                  <span className={styles.secondary}>{checkedText(q)}</span>
                </li>
              ))}
            </ul>
          ) : (
            EXTRAS_COPY.noQualifications
          )}
        </Fact>
        <Fact label="Prices set by the professional">
          {r.rates.length > 0 ? (
            <ul className={styles.statedList}>
              {r.rates.map((p, i) => (
                <li key={i}>
                  <span>{priceText(p)}</span>
                  {p.note ? <span className={styles.secondary}>{p.note}</span> : null}
                </li>
              ))}
            </ul>
          ) : (
            EXTRAS_COPY.noPrices
          )}
        </Fact>
        <Fact label="Declaration sent with this case">
          {declaration ? declarationText(declaration) : EXTRAS_COPY.notRecorded}
        </Fact>
      </div>
      <p className={styles.small}>
        <Link href={`/professionals/${r.id}`}>Open the professional&apos;s record</Link> to mark a
        qualification as checked.
      </p>
    </>
  );
}
