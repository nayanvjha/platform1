'use client';

import {
  ACTUAL_WORDS,
  FIRM_FILE_WORDS,
  firmRoleCan,
  FIRM_WORDS as F,
  QUOTE_WORDS as Q,
  TIMING_WORDS,
  type FirmJob,
  type FirmNeed,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { Dialog } from '@tatva/ui-web/ui/Dialog';
import { SelectField } from '@tatva/ui-web/ui/Field';
import Link from 'next/link';
import { useCallback, useState } from 'react';
import { dayText } from '@/lib/job-estimate';
import type { MemberResult } from '@/lib/member-api';
import styles from '../quote.module.css';
import spine from '../spine.module.css';
import { FIRM_PATHS, firmClient, firmProblem, ownPlans, type OwnPlan } from './firm-client';
import { QuoteRates } from './QuoteRates';
import { JobSite } from './SiteWork';
import { JobRooms } from './rooms/JobRooms';
import { useFirmRead } from './use-firm-read';

/** One job for a client who is not on Tatva: its plans, its quotes and what was agreed. */
export function FirmJobPage({
  firmId,
  jobId,
  rates,
  rooms,
  site,
  files,
  timing,
  actuals,
}: {
  firmId: string;
  jobId: string;
  rates?: true | undefined;
  rooms?: true | undefined;
  site?: true | undefined;
  files?: true | undefined;
  timing?: true | undefined;
  actuals?: true | undefined;
}) {
  const { data: firm } = useFirmRead(useCallback(() => firmClient.get(firmId), [firmId]));
  const {
    data: job,
    again,
    wait,
  } = useFirmRead(useCallback(() => firmClient.job(firmId, jobId), [firmId, jobId]));
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null);
  const [ending, setEnding] = useState<'done' | 'dropped' | null>(null);
  if (!job) return wait;
  const open = job.status === 'open' || job.status === 'approved';
  const can = (n: FirmNeed) => open && firm !== null && firmRoleCan(firm.role, n);
  const run = async <T,>(work: () => Promise<MemberResult<T>>, done: (d: T) => string | null) => {
    setBusy(true);
    setSaid(null);
    const r = await work();
    setBusy(false);
    const text = r.ok ? done(r.data) : firmProblem(r);
    setSaid(text ? { text, bad: !r.ok } : null);
    if (r.ok) again();
    return r.ok;
  };
  const draft = job.quotes?.find((q) => q.state === 'draft');
  const drafting = draft !== undefined;
  return (
    <article className={spine.page} aria-labelledby="job-title">
      <Link href={FIRM_PATHS.firm(firmId)}>{firm?.name ?? F.title}</Link>
      <div className={spine.head}>
        <h1 id="job-title" className="t-title-1">
          {job.title}
        </h1>
        <span className={styles.marks}>
          <span className={styles.evidence}>{F.outside}</span>
          <span>{F.status[job.status]}</span>
        </span>
      </div>
      <p className={styles.muted}>
        For {job.client.name}. Started by {job.started_by}. {F.nothingSent}
      </p>
      {said ? <p role={said.bad ? 'alert' : 'status'}>{said.text}</p> : null}

      {rooms && firm && firmRoleCan(firm.role, 'price.read') ? (
        <JobRooms firmId={firmId} jobId={jobId} writes={can('price.write')} />
      ) : null}
      {site && firm ? (
        <JobSite
          firmId={firmId}
          jobId={jobId}
          client={job.client.name}
          rooms={rooms === true && firmRoleCan(firm.role, 'price.read')}
        />
      ) : null}
      <section className={styles.tight} aria-labelledby="plans-title">
        <h2 id="plans-title" className="t-title-2">
          Plans
        </h2>
        {job.plans.length === 0 ? <p className={styles.muted}>No plans yet.</p> : null}
        <ul className={styles.rows} data-testid="firm-plans">
          {job.plans.map((p) => (
            <li key={p.id} className={styles.row}>
              <span className={styles.tight}>
                <Link href={`/studio/plan?plan=${p.id}`} className={styles.source}>
                  {p.title}
                </Link>
                <span className={styles.small}>
                  Version {p.version}, {dayText(p.updated_at)}
                </span>
              </span>
              {can('price.write') ? (
                <span className={styles.actions}>
                  <button
                    type="button"
                    className={buttonClass('secondary')}
                    disabled={busy}
                    aria-label={`Put the quantities of ${p.title} in the quote`}
                    onClick={() =>
                      void run(
                        () => firmClient.fill(firmId, jobId, p.id),
                        (d) =>
                          `${d.added} ${d.added === 1 ? 'item is' : 'items are'} in the draft quote, from version ${d.plan_version} of the plan. Rates are yours to type.`,
                      )
                    }
                  >
                    Put its quantities in the quote
                  </button>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
        {can('plan.write') ? (
          <CopyPlan
            busy={busy}
            onCopy={(id) =>
              void run(
                () => firmClient.copyPlan(firmId, jobId, id),
                () => 'The plan was copied to this job. Your own plan stays as it was.',
              )
            }
          />
        ) : null}
      </section>

      {job.quotes ? (
        <section className={styles.tight} aria-labelledby="quotes-title">
          <h2 id="quotes-title" className="t-title-2">
            Quotes
          </h2>
          {job.quotes.length === 0 ? <p className={styles.muted}>No quote yet.</p> : null}
          <Quotes
            firmId={firmId}
            job={job}
            drafts={can('price.write')}
            files={firm && firmRoleCan(firm.role, 'price.read') ? files : undefined}
          />
          {rates && draft && firm && firmRoleCan(firm.role, 'price.read') ? (
            <QuoteRates
              // Read again after the plan's quantities were put in.
              key={`${draft.version} ${said?.text ?? ''}`}
              firmId={firmId}
              jobId={jobId}
              version={draft.version}
              draft={can('price.write')}
              onChanged={again}
            />
          ) : null}
          {/* Rooms with proposals get their next version in the room, not in one quote over them all. */}
          {can('price.write') && !(job.quotes.length && job.quotes.every((q) => q.room)) ? (
            <div>
              <Link
                href={FIRM_PATHS.quote(firmId, jobId)}
                // With rooms, a job begins with the client's message and not with an empty quote.
                className={buttonClass(rooms && !job.quotes.length ? 'secondary' : 'primary')}
              >
                {drafting
                  ? 'Open the draft quote'
                  : job.quotes.length > 0
                    ? 'Make a new version'
                    : 'Start the quote'}
              </Link>
            </div>
          ) : null}
        </section>
      ) : null}

      {timing || (actuals && job.quotes?.some((q) => q.approval ?? q.agreed_on_link)) ? (
        <section className={styles.tight} aria-labelledby="learn-title">
          <h2 id="learn-title" className="t-title-2">
            Time and cost
          </h2>
          <ul className={styles.rows}>
            {timing ? (
              <li className={styles.row}>
                <Link href={FIRM_PATHS.time(firmId, jobId)} className={styles.source}>
                  {TIMING_WORDS.open}
                </Link>
              </li>
            ) : null}
            {actuals && job.quotes?.some((q) => q.approval ?? q.agreed_on_link) ? (
              <li className={styles.row}>
                <Link href={FIRM_PATHS.costs(firmId, jobId)} className={styles.source}>
                  {ACTUAL_WORDS.open}
                </Link>
              </li>
            ) : null}
          </ul>
        </section>
      ) : null}

      {can('job.write') ? (
        <div className={styles.actions}>
          {job.status === 'approved' ? (
            <button
              type="button"
              className={buttonClass('secondary')}
              onClick={() => setEnding('done')}
            >
              Mark this job done
            </button>
          ) : null}
          <button
            type="button"
            className={buttonClass('tertiary')}
            onClick={() => setEnding('dropped')}
          >
            Drop this job
          </button>
        </div>
      ) : null}
      <Dialog
        open={ending !== null}
        destructive={ending === 'dropped'}
        title={ending === 'done' ? 'Mark this job done?' : 'Drop this job?'}
        body="It can be read but no longer changed, and it cannot be opened again. Your client is not told."
        confirmLabel={ending === 'done' ? 'Mark it done' : 'Drop it'}
        confirmLoadingLabel="Saving"
        submitting={busy}
        onClose={() => setEnding(null)}
        onConfirm={() =>
          ending &&
          void run(
            () => firmClient.closeJob(firmId, jobId, ending),
            () => null,
          ).then(() => setEnding(null))
        }
      />
    </article>
  );
}

function Quotes({
  firmId,
  job,
  drafts,
  files,
}: {
  firmId: string;
  job: FirmJob;
  drafts: boolean;
  files?: true | undefined;
}) {
  return (
    <ul className={styles.rows} data-testid="firm-quotes">
      {job.quotes!.map((q) => {
        const name = Q.number(q.quote_number, q.version);
        const href =
          q.state === 'draft'
            ? drafts
              ? FIRM_PATHS.quote(firmId, job.id)
              : null
            : FIRM_PATHS.version(firmId, job.id, q.version);
        return (
          <li key={q.version} className={styles.row}>
            <span className={styles.tight}>
              {href ? (
                <Link href={href} className={styles.source}>
                  {name}
                </Link>
              ) : (
                <span>{name}</span>
              )}
              {q.room ? <span className={styles.small}>Proposal for {q.room}</span> : null}
              <span className={styles.small}>
                {q.approval
                  ? F.recordedLine(q.approval.recorded_by, dayText(q.approval.recorded_at))
                  : q.made_final_on
                    ? `${F.quote[q.state]}, ${dayText(q.made_final_on)}`
                    : F.quote[q.state]}
              </span>
              {files ? (
                <Link
                  href={FIRM_PATHS.files(firmId, job.id, q.version)}
                  className={styles.source}
                  aria-label={`${FIRM_FILE_WORDS.open}, ${name}`}
                >
                  {FIRM_FILE_WORDS.open}
                </Link>
              ) : null}
              {q.agreed_on_link ? (
                <span className={styles.small}>
                  Agreed on the private link by {q.agreed_on_link.name},{' '}
                  {dayText(q.agreed_on_link.at)}
                </span>
              ) : null}
              {q.approval ? (
                <span className={styles.small}>
                  {F.proof[q.approval.proof_kind]}, agreed on {dayText(q.approval.approved_on)}
                  {q.approval.proof_note ? `. ${q.approval.proof_note}` : ''}
                </span>
              ) : null}
            </span>
            <span>
              {q.state === 'draft' && q.total.paise === 0
                ? 'No rates yet'
                : (q.approval?.total ?? q.total).display}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** A copy of one of the person's own plans. The list is read only when they ask for it. */
function CopyPlan({ busy, onCopy }: { busy: boolean; onCopy: (planId: string) => void }) {
  const [plans, setPlans] = useState<OwnPlan[] | null | 'reading' | 'failed'>(null);
  const [pick, setPick] = useState('');
  if (plans === null || plans === 'reading' || plans === 'failed')
    return (
      <div className={styles.tight}>
        <div>
          <button
            type="button"
            className={buttonClass('secondary')}
            disabled={plans === 'reading'}
            onClick={() => {
              setPlans('reading');
              void ownPlans().then((p) => setPlans(p ?? 'failed'));
            }}
          >
            Copy one of your plans here
          </button>
        </div>
        {plans === 'failed' ? <p role="alert">Your plans could not be read. Try again.</p> : null}
      </div>
    );
  if (plans.length === 0)
    return (
      <p>
        You have no plan to copy yet. <Link href="/studio/plan">Make one in Plan Studio</Link>, then
        come back.
      </p>
    );
  return (
    <div className={styles.tight}>
      <SelectField label="Your plans" value={pick} onChange={(e) => setPick(e.target.value)}>
        <option value="">Choose a plan</option>
        {plans.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </SelectField>
      <div>
        <button
          type="button"
          className={buttonClass('secondary')}
          disabled={busy || !pick}
          onClick={() => onCopy(pick)}
        >
          Copy it to this job
        </button>
      </div>
    </div>
  );
}
