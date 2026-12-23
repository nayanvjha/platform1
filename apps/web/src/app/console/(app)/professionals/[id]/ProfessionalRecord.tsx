'use client';

import { AdminProfessionalRecord, CLIENT_FEATURE } from '@tatva/contracts';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import consoleStyles from '@/components/admin/console.module.css';
import {
  AuditedNotice,
  HistoryPanel,
  KeyValues,
  MiniTable,
  Panel,
} from '@/components/admin/Operations';
import styles from '@/components/admin/operations.module.css';
import { PageState } from '@/components/admin/PageState';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { Banner } from '@/components/ui/Status';
import { useToast } from '@/components/ui/Toast';
import { useOnline } from '@/components/ui/useOnline';
import { AccessReasonDialog } from '@/components/verification/AccessReason';
import { Tag } from '@/components/verification/Parts';
import { AdminApiError, adminRead, isSignedOut } from '@/lib/admin-client';
import { longDate } from '@/lib/admin-list';
import { dateTime, RECORD_COPY, VERIFICATION_WORD } from '@/lib/operations';
import {
  BLOCKER_LINE,
  CASE_STATUS_WORD,
  historyRow,
  MINIMUM_WORD,
  missingWord,
  PROJECT_WORD,
  reasonLabel,
  REGISTER_COPY,
} from '@/lib/professionals-register';
import { reasonFor, rememberReason } from '@/lib/verification-session';
import { StagePill } from '../ProfessionalsView';
import { BadgesPanel } from './BadgesPanel';
import { ExtrasPanels, type Qualification } from './ExtrasPanels';
import { ProfessionalDialogs, type ProfessionalAction } from './ProfessionalDialogs';
import { QualificationCheck } from './QualificationCheck';

type Phase =
  | { at: 'reason' | 'loading' | 'failed' | 'gone' }
  | { at: 'ready'; record: AdminProfessionalRecord };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const reasonKey = (id: string) => `professional:${id}`;

/** One audited read; null when the session ended (the console is already leaving). */
async function read(id: string, why: string): Promise<Phase | null> {
  try {
    const record = await adminRead(`/professionals/${id}`, AdminProfessionalRecord, {
      accessReason: why,
      features: CLIENT_FEATURE.profileMinimum,
    });
    return { at: 'ready', record };
  } catch (err) {
    if (isSignedOut(err)) return null;
    return { at: err instanceof AdminApiError && err.status === 404 ? 'gone' : 'failed' };
  }
}

/**
 * One professional for staff: whether homeowners can see them and why not, the profile, portfolio,
 * verification history and internal notes, with the listing and verification actions. Documents
 * are opened on the case page only, where each look is recorded.
 */
export function ProfessionalRecord({ id }: { id: string }) {
  const router = useRouter();
  const toast = useToast();
  const online = useOnline();
  const [reason, setReason] = useState<string | null>(() => reasonFor(reasonKey(id)));
  const [phase, setPhase] = useState<Phase>({ at: reason ? 'loading' : 'reason' });
  const [action, setAction] = useState<ProfessionalAction | null>(null);
  const [checking, setChecking] = useState<Qualification | null>(null);
  /** A later read failed: the record on screen is from before it, and this line says so. */
  const [stale, setStale] = useState<string | null>(null);

  const load = useCallback(
    async (why: string, failedLine: string = REGISTER_COPY.staleRecord) => {
      const next = await read(id, why);
      if (!next) return;
      const keep = next.at === 'failed';
      setPhase((now) => (keep && now.at === 'ready' ? now : next));
      setStale(keep ? failedLine : null);
    },
    [id],
  );
  // A reason given in the last 30 minutes is reused: read straight away, once, on arrival.
  useEffect(() => {
    if (!reason) return;
    let here = true;
    void read(id, reason).then((next) => {
      if (here && next) setPhase(next);
    });
    return () => {
      here = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const crumbs = (
    <p className={styles.crumbs}>
      Waiting on us / <Link href="/professionals">Professionals</Link>
    </p>
  );

  if (phase.at === 'reason' || phase.at === 'loading') {
    return (
      <div aria-busy="true">
        {crumbs}
        <Skeleton lines={2} label="Loading this professional" />
        <div className={styles.cols} style={{ marginTop: 'var(--tv-space-24)' }}>
          <Skeleton variant="card" label="Loading" />
          <Skeleton variant="card" label="Loading" />
        </div>
        <AccessReasonDialog
          open={phase.at === 'reason'}
          kind="record"
          onConfirm={(why) => {
            rememberReason(reasonKey(id), why);
            setReason(why);
            setPhase({ at: 'loading' });
            void load(why);
          }}
          onClose={() => router.push('/professionals')}
        />
      </div>
    );
  }
  if (phase.at === 'gone') {
    return (
      <>
        {crumbs}
        <PageState
          eyebrow="Waiting on us"
          title={REGISTER_COPY.gone}
          action={{ href: '/professionals', label: 'Back to Professionals' }}
          code="NOT_FOUND"
        >
          {REGISTER_COPY.goneLine}
        </PageState>
      </>
    );
  }
  if (phase.at !== 'ready') {
    return (
      <>
        {crumbs}
        <section className={consoleStyles.block} aria-labelledby="record-failed">
          <h1 id="record-failed" className="t-title-1">
            {RECORD_COPY.loadFailed}
          </h1>
          <p className={consoleStyles.blockBody}>{RECORD_COPY.loadFailedLine}</p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              if (!reason) return;
              setPhase({ at: 'loading' });
              void load(reason);
            }}
          >
            Try again
          </Button>
        </section>
      </>
    );
  }

  const r = phase.record;
  const openCase = r.cases.find((c) => c.status === 'pending' || c.status === 'needs_more');
  const hidden = r.listing.hidden_at !== null;
  const off = !online;
  const none = 'Not given';
  const names = (list: { name: string }[]) => list.map((x) => x.name).join(', ') || none;

  return (
    <>
      <div className={styles.recordHead}>
        <div className={styles.recordTitle}>
          {crumbs}
          <h1 className="t-title-1">{r.display_name}</h1>
          <div className={styles.inline}>
            <StagePill stage={r.stage} />
            {r.is_sample ? <Tag>Sample</Tag> : null}
            <span className={styles.small}>
              {r.primary_category.name} · registered {longDate(r.registered_at)}
            </span>
          </div>
          {reason ? <AuditedNotice>{RECORD_COPY.recorded(reason)}</AuditedNotice> : null}
        </div>
        <div className={styles.recordActions}>
          {openCase ? (
            <ButtonLink href={`/verifications/${openCase.id}`} size="sm" disabled={off}>
              Open case
            </ButtonLink>
          ) : null}
          <Button
            variant="secondary"
            size="sm"
            disabled={off}
            onClick={() => setAction(hidden ? 'show' : 'hide')}
          >
            {hidden ? 'Show listing' : 'Hide listing'}
          </Button>
          {r.verification_status === 'verified' ? (
            <Button
              variant="destructive"
              size="sm"
              disabled={off}
              onClick={() => setAction('revoke')}
            >
              Suspend verification
            </Button>
          ) : null}
          {r.verification_status === 'suspended' ? (
            <Button size="sm" disabled={off} onClick={() => setAction('reinstate')}>
              Reinstate verification
            </Button>
          ) : null}
        </div>
      </div>

      <div className={styles.stack} style={{ marginTop: 'var(--tv-space-16)' }}>
        {stale ? (
          <p className={styles.small} role="alert">
            {stale}{' '}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                if (reason) void load(reason, stale);
              }}
            >
              Read it again
            </Button>
          </p>
        ) : null}
        <section aria-label="Marketplace">
          <Banner
            tone={r.listing.live ? 'success' : 'neutral'}
            title={r.listing.live ? REGISTER_COPY.live : REGISTER_COPY.notLive}
            live={false}
          />
          {r.listing.blockers.length > 0 ? (
            <ul className={styles.list} style={{ marginTop: 'var(--tv-space-12)' }}>
              {r.listing.blockers.map((b) => (
                <li key={b}>
                  {BLOCKER_LINE[b]}
                  {b === 'listing_hidden' && r.listing.hidden_at
                    ? ` ${r.listing.hidden_by ?? 'Staff'}, ${dateTime(r.listing.hidden_at)}.`
                    : ''}
                  {b === 'verification_suspended' && r.verification_suspension
                    ? ` ${reasonLabel(r.verification_suspension.reason_code)}. ${
                        r.verification_suspension.staff_name ?? 'Staff'
                      }, ${dateTime(r.verification_suspension.at)}.`
                    : ''}
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        <div className={styles.cols}>
          <Panel title="Profile">
            <KeyValues
              rows={[
                ['Business', r.business_name ?? none],
                ['Headline', r.headline ?? none],
                ['About', r.bio ?? none],
                ['Trades', names([r.primary_category, ...r.additional_categories])],
                ['Services', names(r.services)],
                ['Areas', names(r.areas)],
                [
                  'Experience',
                  r.years_experience === null ? none : plural(r.years_experience, 'year', 'years'),
                ],
                ['Team', r.team_size === null ? none : plural(r.team_size, 'person', 'people')],
                ...(r.coa_registration_no
                  ? ([
                      [
                        'COA number',
                        `${r.coa_registration_no}${r.coa_checked_at ? `, checked ${longDate(r.coa_checked_at)}` : ', not checked'}`,
                      ],
                    ] as [string, string][])
                  : []),
              ]}
            />
          </Panel>
          <Panel title="Account and verification">
            <KeyValues
              rows={[
                [
                  'Account',
                  <Link key="a" href={`/people/${r.user_id}`}>
                    Open person record
                  </Link>,
                ],
                ['Phone', r.phone_masked ?? none],
                ['Verification', VERIFICATION_WORD[r.verification_status]],
                ['Verified', r.verified_at ? longDate(r.verified_at) : 'Not yet'],
                [
                  'Set-up',
                  r.onboarding_completed_at
                    ? `Finished ${longDate(r.onboarding_completed_at)}`
                    : 'Not finished',
                ],
                ...(r.missing_items.length > 0
                  ? ([['Still missing', r.missing_items.map(missingWord).join(', ')]] as [
                      string,
                      string,
                    ][])
                  : []),
                ...(r.minimum_missing
                  ? ([
                      [
                        'Published minimum',
                        r.minimum_missing.length > 0
                          ? `Missing: ${r.minimum_missing.map((m) => MINIMUM_WORD[m]).join(', ')}`
                          : 'Met',
                      ],
                    ] as [string, string][])
                  : []),
              ]}
            />
          </Panel>
        </div>

        <ExtrasPanels record={r} reason={reason} disabled={off} onCheck={setChecking} />

        <BadgesPanel professionalId={id} disabled={off} />

        <Panel title="Verification cases" table={r.cases.length > 0}>
          {r.cases.length > 0 ? (
            <MiniTable
              caption="Verification cases, newest first"
              rows={r.cases}
              rowKey={(c) => c.id}
              columns={[
                {
                  key: 'sent',
                  label: 'Sent',
                  render: (c) => (
                    <Link href={`/verifications/${c.id}`}>{dateTime(c.submitted_at)}</Link>
                  ),
                },
                {
                  key: 'kind',
                  label: 'Kind',
                  render: (c) => (c.kind === 'initial' ? 'First' : 'Re-review'),
                },
                { key: 'status', label: 'Status', render: (c) => CASE_STATUS_WORD[c.status] },
                {
                  key: 'decided',
                  label: 'Decided',
                  render: (c) =>
                    c.decided_at
                      ? `${dateTime(c.decided_at)}, ${c.decided_by ?? 'staff'}`
                      : c.review_started_at
                        ? `Opened ${dateTime(c.review_started_at)}`
                        : 'Not opened yet',
                },
              ]}
            />
          ) : (
            <p className={styles.small}>Nothing has been sent for verification.</p>
          )}
        </Panel>

        <Panel title="Portfolio" table={r.projects.length > 0}>
          {r.projects.length > 0 ? (
            <MiniTable
              caption="Portfolio projects"
              rows={r.projects}
              rowKey={(p) => p.id}
              columns={[
                { key: 'title', label: 'Project', render: (p) => p.title },
                {
                  key: 'status',
                  label: 'Status',
                  render: (p) => (p.moderation_hidden ? 'Hidden by staff' : PROJECT_WORD[p.status]),
                },
                {
                  key: 'photos',
                  label: 'Photos ready',
                  end: true,
                  render: (p) => `${p.ready_photos} of ${p.photos}`,
                },
              ]}
            />
          ) : (
            <p className={styles.small}>No projects yet.</p>
          )}
        </Panel>

        <Panel title="Internal notes">
          {r.notes.length > 0 ? (
            <ul className={styles.hist}>
              {r.notes.map((n) => (
                <li key={n.id}>
                  <span style={{ whiteSpace: 'pre-wrap' }}>{n.body}</span>
                  <span className={styles.caption}>
                    {n.staff_name ?? 'Staff'}, {dateTime(n.created_at)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.small}>No notes. {REGISTER_COPY.noteGuide}</p>
          )}
          <div>
            <Button variant="secondary" size="sm" disabled={off} onClick={() => setAction('note')}>
              Add note
            </Button>
          </div>
        </Panel>

        <HistoryPanel
          title="History"
          caption="What was done, by whom and why. The 50 newest are shown."
          rows={r.history.map(historyRow)}
          empty="Nothing yet."
          foot={false}
        />
      </div>

      <ProfessionalDialogs
        record={r}
        action={action}
        onClose={() => setAction(null)}
        onDone={(text) => {
          setAction(null);
          toast(text);
          if (reason) void load(reason);
        }}
      />
      <QualificationCheck
        professionalId={r.id}
        entry={checking}
        onClose={() => setChecking(null)}
        onDone={(text) => {
          setChecking(null);
          toast(text);
          if (reason) void load(reason);
        }}
        onReload={() => {
          setChecking(null);
          if (reason) void load(reason, REGISTER_COPY.reloadFailed);
        }}
      />
    </>
  );
}
