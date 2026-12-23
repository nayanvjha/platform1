'use client';

import {
  AdminAppealCase,
  AdminAppealDecisionResult,
  type AppealContentState,
  type AppealOutcome,
} from '@tatva/contracts';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import consoleStyles from '@/components/admin/console.module.css';
import { AuditedNotice, KeyValues, Region } from '@/components/admin/Operations';
import styles from '@/components/admin/operations.module.css';
import { PageState } from '@/components/admin/PageState';
import { ReasonDialog } from '@/components/admin/ReasonDialog';
import { StaffFileImage } from '@/components/admin/StaffFileImage';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { Banner } from '@/components/ui/Status';
import { AccessReasonDialog } from '@/components/verification/AccessReason';
import { AdminApiError, adminRead, adminSend, isSignedOut, writeError } from '@/lib/admin-client';
import {
  appealRefusal,
  blockedLine,
  caseTargetWord,
  CONTENT_STATE_LINE,
  decisionWord,
  noticesText,
  OUTCOME_WORD,
} from '@/lib/appeals';
import { dueText, shortId } from '@/lib/content-model';
import { reasonFor, rememberReason } from '@/lib/verification-session';
import panel from '../../reports/reports.module.css';
import { AppealPill } from '../columns';

type Phase =
  | { at: 'reason' }
  | { at: 'loading' }
  | { at: 'ready'; record: AdminAppealCase }
  | { at: 'gone' }
  | { at: 'forbidden' }
  | { at: 'failed' };

const keyFor = (id: string) => `appeal:${id}`;

async function readCase(id: string, why: string): Promise<Phase | null> {
  try {
    return {
      at: 'ready',
      record: await adminRead(`/appeals/${id}`, AdminAppealCase, { accessReason: why }),
    };
  } catch (err) {
    if (isSignedOut(err)) return null;
    const status = err instanceof AdminApiError ? err.status : 0;
    return { at: status === 404 ? 'gone' : status === 403 ? 'forbidden' : 'failed' };
  }
}

const DIALOG: Record<
  AppealOutcome,
  { title: string; body: string; confirm: string; saving: string }
> = {
  upheld: {
    title: 'Keep the first decision?',
    body: 'The content stays hidden. The member is told that a different person checked it and the decision stays. This cannot be appealed again.',
    confirm: 'Keep decision',
    saving: 'Saving',
  },
  overturned: {
    title: 'Change the decision and put the content back?',
    body: 'The content goes back to how it was before the decision. The member is told.',
    confirm: 'Put it back',
    saving: 'Putting it back',
  },
};

/**
 * One appeal (PT-10 FR-7, AC-5): the access reason first, then the first decision and the member's
 * words on the left, and the two outcomes on the right. The staff member who made the first decision
 * reads it but cannot decide it; the API refuses it too.
 */
export function AppealCase({
  appealId,
  role,
}: {
  appealId: string;
  role: 'ops' | 'support' | 'super_admin';
}) {
  const router = useRouter();
  const [reason, setReason] = useState<string | null>(() => reasonFor(keyFor(appealId)));
  const [phase, setPhase] = useState<Phase>(() => ({ at: reason ? 'loading' : 'reason' }));
  const [deciding, setDeciding] = useState<AppealOutcome | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<AppealContentState | null>(null);

  const load = useCallback(
    async (why: string) => {
      const p = await readCase(appealId, why);
      if (p) setPhase(p);
    },
    [appealId],
  );
  useEffect(() => {
    if (!reason) return;
    let live = true;
    void readCase(appealId, reason).then((p) => {
      if (live && p) setPhase(p);
    });
    return () => {
      live = false;
    };
  }, [appealId, reason]);

  const crumbs = (
    <p className={styles.crumbs}>
      Waiting on us / <Link href="/appeals">Appeals</Link>
    </p>
  );

  if (phase.at === 'reason' || phase.at === 'loading')
    return (
      <>
        {crumbs}
        <div aria-busy="true" className={panel.case}>
          <div className={panel.ctx}>
            <Region title="Appeal" body={<Skeleton lines={4} label="Waiting for the reason" />} />
          </div>
          <div className={panel.decide}>
            <Region title="Decision" body={<Skeleton lines={3} label="Loading" />} />
          </div>
        </div>
        <AccessReasonDialog
          open={phase.at === 'reason'}
          kind="appeal"
          onConfirm={(why) => {
            rememberReason(keyFor(appealId), why);
            setPhase({ at: 'loading' });
            setReason(why);
          }}
          onClose={() => router.push('/appeals')}
        />
      </>
    );
  if (phase.at === 'gone' || phase.at === 'forbidden')
    return (
      <>
        {crumbs}
        <PageState
          eyebrow="Waiting on us"
          title={phase.at === 'gone' ? "We couldn't find this appeal." : 'Requires Ops role'}
          action={{ href: '/appeals', label: 'Back to appeals' }}
          code={phase.at === 'gone' ? 'NOT_FOUND' : 'FORBIDDEN'}
        >
          {phase.at === 'gone'
            ? 'It may have been opened from an old link.'
            : "Support can see that an appeal exists, not the member's words."}
        </PageState>
      </>
    );
  if (phase.at === 'failed')
    return (
      <>
        {crumbs}
        <section className={consoleStyles.block} aria-labelledby="appeal-failed">
          <h1 id="appeal-failed" className="t-title-1">
            {"We couldn't load this appeal."}
          </h1>
          <p className={consoleStyles.blockBody}>Nothing was changed. Try again.</p>
          <Button variant="secondary" size="sm" onClick={() => reason && void load(reason)}>
            Try again
          </Button>
        </section>
      </>
    );

  const a = phase.record;
  const blocked = blockedLine(a, role);

  async function decide(why: string) {
    if (!deciding || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await adminSend(
        'POST',
        `/appeals/${appealId}/decision`,
        { outcome: deciding },
        AdminAppealDecisionResult,
        why,
      );
      setDeciding(null);
      setDone(r.content_state);
      if (reason) await load(reason);
    } catch (err) {
      const said = err instanceof AdminApiError ? appealRefusal(err.code, err.details) : null;
      setError(said ?? writeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className={styles.recordHead}>
        <div className={styles.recordTitle}>
          {crumbs}
          <h1 className="t-title-1">Appeal: {caseTargetWord(a.target_type).toLowerCase()}</h1>
          <div className={styles.inline}>
            <AppealPill appeal={a} />
            <span className={styles.small}>Appealed {dueText(a.created_at)}</span>
          </div>
        </div>
      </div>
      <div role="status">
        {done ? <Banner tone="info" title={CONTENT_STATE_LINE[done]} /> : null}
      </div>
      <div className={panel.case}>
        <div className={panel.ctx}>
          <Region title="What the member says">
            <p className={panel.quote}>{a.reason ?? 'The member deleted their account.'}</p>
          </Region>
          {a.counter_notice ? (
            <Region title="Their answer to the rights notice">
              <p className={styles.caption}>Sent {dueText(a.counter_notice.sent_at)}</p>
              <p className={panel.quote}>
                {a.counter_notice.text ?? 'The member deleted their account.'}
              </p>
            </Region>
          ) : null}
          <Region title="First decision">
            <KeyValues
              rows={[
                ['Reason', decisionWord(a)],
                ['Decided', dueText(a.decided_at)],
                ['By', a.original_staff?.name ?? 'Not recorded'],
                ['Content', `${caseTargetWord(a.target_type)} ${shortId(a.target_id)}`],
                ...(a.earlier_rights_notices === null
                  ? []
                  : ([['Rights notices', noticesText(a.earlier_rights_notices)]] as [
                      string,
                      string,
                    ][])),
              ]}
            />
            {a.kind === 'report' ? (
              <p className={styles.small}>
                <Link
                  href={`/reports/${a.case_id}${a.target_type === 'message' ? '?t=message' : ''}`}
                >
                  Open the report and the content
                </Link>
              </p>
            ) : (
              <p className={styles.small}>
                <Link href="/removal-requests?status=resolved">Open the removal requests</Link>
                {`, request ${shortId(a.case_id)}`}
              </p>
            )}
          </Region>
          {/* A reported photo is its place in a project, not a file: the report page shows it. */}
          {a.target_type === 'file' ? (
            <Region title="The image">
              <StaffFileImage
                fileId={a.target_id}
                reason={reason}
                className={panel.appealImage}
                alt="The image this decision is about"
                failed={<p className={styles.small}>The image is no longer stored.</p>}
              />
            </Region>
          ) : null}
          <AuditedNotice>Opening this appeal was recorded with your name and reason.</AuditedNotice>
        </div>
        <div className={panel.decide}>
          <Region title="Decision">
            {a.outcome ? (
              <p>
                {OUTCOME_WORD[a.outcome]}
                {a.appeal_decided_by ? ` by ${a.appeal_decided_by.name}` : ''}
                {a.appeal_decided_at ? `, ${dueText(a.appeal_decided_at)}` : ''}
              </p>
            ) : blocked ? (
              <p>{blocked}</p>
            ) : (
              <div className={panel.appealActions}>
                <Button variant="secondary" onClick={() => setDeciding('upheld')}>
                  Keep the decision
                </Button>
                <Button variant="secondary" onClick={() => setDeciding('overturned')}>
                  Change it and put the content back
                </Button>
              </div>
            )}
          </Region>
          {a.outcome ? (
            <ButtonLink href="/appeals" variant="secondary" full>
              Back to appeals
            </ButtonLink>
          ) : null}
        </div>
      </div>
      {deciding ? (
        <ReasonDialog
          open
          level="C1"
          title={DIALOG[deciding].title}
          body={DIALOG[deciding].body}
          confirmLabel={DIALOG[deciding].confirm}
          confirmLoadingLabel={DIALOG[deciding].saving}
          submitting={busy}
          error={error}
          guide
          onConfirm={(why) => void decide(why)}
          onClose={() => {
            setDeciding(null);
            setError(null);
          }}
        />
      ) : null}
    </>
  );
}
