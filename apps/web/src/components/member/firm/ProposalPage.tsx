'use client';

import {
  firmRoleCan,
  formatInr,
  GST_STATE_CHOICES,
  type FirmJobSummary,
  type ProposalBlocker,
  type ProposalDesk,
  type ProposalState,
  type ProposalSummary,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { Field, SelectField, TextAreaField } from '@tatva/ui-web/ui/Field';
import { Banner } from '@tatva/ui-web/ui/Status';
import Link from 'next/link';
import { useCallback, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { dayText } from '@/lib/job-estimate';
import { QuoteShareActions } from '../ProQuotes';
import styles from '../quote.module.css';
import spine from '../spine.module.css';
import { FIRM_PATHS, firmClient } from './firm-client';
import { makeProblem, proposalApi, type ProposalApi } from './proposal-api';
import own from './proposal.module.css';
import { Answers, Difference, ProposalPaper, sealOf } from './ProposalPaper';
import { useFirmRead } from './use-firm-read';

/** A firm reads the proposal as its client would, sees what stands in the way, and makes it. */
export function ProposalPage({ firmId, projectId }: { firmId: string; projectId: string }) {
  const api = useMemo(() => proposalApi(firmId, projectId), [firmId, projectId]);
  const { data: firm, wait: firmWait } = useFirmRead(
    useCallback(() => firmClient.get(firmId), [firmId]),
  );
  const { data: jobs } = useFirmRead(useCallback(() => firmClient.jobs(firmId), [firmId]));
  const { data, wait } = useFirmRead(useCallback(() => api.read(), [api]));
  if (!firm) return firmWait;
  if (!data) return wait;
  return (
    <article className={spine.page} aria-labelledby="proposal-title">
      <Link href={FIRM_PATHS.cost(firmId, projectId)}>Cost of this design</Link>
      <ProposalDeskView
        api={api}
        first={data}
        jobs={(jobs?.data ?? []).filter((j) => j.status === 'open')}
        write={firmRoleCan(firm.role, 'price.write')}
        firm={{ id: firmId, name: firm.name }}
        projectId={projectId}
      />
    </article>
  );
}

const STATE: Record<ProposalState, string> = {
  open: 'Waiting for your client',
  agreed: 'Agreed',
  expired: 'Its last day has passed',
  replaced: 'Replaced by a newer version',
  broken: 'Not as it was made. Do not use it',
};
/** Until the firm has checked it, a proposal does not wait for the client. */
const stateOf = (p: ProposalSummary) =>
  p.state !== 'open' || p.check === null || p.check === 'right'
    ? STATE[p.state]
    : p.check === 'needed'
      ? 'Your firm has not checked it yet'
      : 'Something in it is wrong';
const lines = (n = 1) => (n === 1 ? '1 line' : `${n} lines`);

function inTheWay(
  b: ProposalBlocker,
  paths: { cost: string; details: string },
  onCost?: () => void,
): { says: string; go?: ReactNode } {
  const cost = onCost ? (
    <button type="button" className={own.link} onClick={onCost}>
      Put in your rates
    </button>
  ) : (
    <Link href={paths.cost}>Put in your rates</Link>
  );
  const details = <Link href={paths.details}>Open your firm’s details</Link>;
  switch (b.code) {
    case 'example_rates':
      return {
        says: `${lines(b.count)} on example rates. Tatva made them up, so they cannot be a price from your firm.`,
        go: cost,
      };
    case 'rate_needed':
      return { says: `${lines(b.count)} without a rate.`, go: cost };
    case 'plan_problem':
      return {
        says: `The plan has ${b.count === 1 ? 'a problem' : `${b.count} problems`} to settle first: ${b.detail ?? ''}`,
      };
    case 'change_waiting':
      return { says: 'A change of this design is waiting for an answer. Accept or drop it first.' };
    case 'business_details':
      return {
        says: 'Your firm’s address is missing. It is printed on the proposal.',
        go: details,
      };
    case 'gstin':
      return { says: 'Your GST number is missing, and the price has GST in it.', go: details };
  }
}

/** `api` is swapped by the tests. */
export function ProposalDeskView({
  api,
  first,
  jobs,
  write,
  firm,
  projectId,
  onCost,
}: {
  api: ProposalApi;
  first: ProposalDesk;
  jobs: readonly FirmJobSummary[];
  write: boolean;
  firm: { id: string; name: string };
  projectId: string;
  /** On a client's room, which has its own heading and its own cost tab: opens that tab. */
  onCost?: () => void;
}) {
  const [desk, setDesk] = useState(first);
  const [said, setSaid] = useState('');
  const { now, proposals, job, since_agreed: since } = desk;
  const current = proposals.find((p) => p.version === desk.current);
  const paths = {
    cost: FIRM_PATHS.cost(firm.id, projectId),
    details: FIRM_PATHS.details(firm.id),
  };
  return (
    <>
      <header className={styles.tight}>
        <p className={styles.muted}>
          Proposal from version {now.design_version} of the design
          {job ? `, for ${job.client}` : ''}
        </p>
        {onCost ? null : (
          <h1 id="proposal-title" className="t-title-1">
            {now.content.title}
          </h1>
        )}
      </header>
      <p role="status" className={said ? undefined : 'visually-hidden'}>
        {said}
      </p>
      {since ? (
        <section className={styles.summary} aria-labelledby="since-title">
          <h2 id="since-title" className="t-title-2">
            Your client’s yes is out of date
          </h2>
          <p>
            They agreed to version {since.version}. The design or its price is different now. Make a
            new version, and they are asked about the difference only.
          </p>
          <Difference of={since} />
        </section>
      ) : null}

      <div className={own.columns}>
        <section aria-labelledby="reads-title" className={styles.tight}>
          <h2 id="reads-title" className="t-title-2">
            As your client reads it
          </h2>
          <div className={own.sheet}>
            <ProposalPaper
              content={now.content}
              price={{
                before_gst: now.subtotal.display,
                gst: gstOf(desk),
                gst_rounded: true,
                gst_percent: now.gst_percent,
                total: now.total.display,
              }}
              terms={[]}
            />
          </div>
        </section>

        <div className={styles.stack}>
          {current ? (
            <section className={styles.tight} aria-labelledby="made-title">
              <h2 id="made-title" className="t-title-2">
                Version {current.version} is made
              </h2>
              <p>
                {stateOf(current)}. {current.total.display}
                {current.valid_until ? `, valid until ${dayText(current.valid_until)}` : ''}.
              </p>
              <Answers answers={current.answers} recorded={current.recorded_by_firm} />
              {job && current.state === 'open' && (current.check ?? 'right') !== 'right' ? (
                <div className={styles.tight} data-testid="proposal-check">
                  <p>
                    {current.check === 'needed'
                      ? 'A person of your firm reads the quote before your client gets it. Then the link and the PDF are here.'
                      : 'The person who checked it found something wrong. Correct the design or its rates, then make a new version.'}
                  </p>
                  <div>
                    <Link
                      href={FIRM_PATHS.version(firm.id, job.id, current.version)}
                      className={buttonClass('primary')}
                    >
                      {current.check === 'needed' ? 'Check the quote' : 'See what is wrong'}
                    </Link>
                  </div>
                </div>
              ) : write && job ? (
                <>
                  <p>
                    Copy the private link and pass it on yourself. Tatva sends nothing to your
                    client. Whoever has the link can read this version and answer it.
                  </p>
                  <QuoteShareActions
                    key={current.version}
                    api={firmClient.quote(firm.id, job.id)}
                    version={current.version}
                    quoteNumber={current.quote_number}
                    business={firm.name}
                    validUntil={current.valid_until}
                  />
                </>
              ) : null}
            </section>
          ) : (
            <section className={styles.tight} aria-labelledby="before-title">
              <h2 id="before-title" className="t-title-2">
                Before you send
              </h2>
              {desk.blockers.length ? (
                <ul className={own.checks} data-testid="proposal-blockers">
                  {desk.blockers.map((b) => {
                    const { says, go } = inTheWay(b, paths, onCost);
                    return (
                      <li key={b.code}>
                        {says}
                        {go}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p>
                  Every rate is your own, and nothing in the plan breaks a rule Tatva checks. The
                  measurements are yours to confirm.
                </p>
              )}
              {desk.look_at.length ? (
                <div className={styles.tight} data-testid="proposal-look-at">
                  <h3 className="t-title-3">Worth a look first</h3>
                  <ul className={own.checks}>
                    {desk.look_at.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {!write ? (
                <Banner
                  tone="info"
                  title="You can read this"
                  message="Someone who sets prices in your firm makes the proposal."
                />
              ) : desk.blockers.length === 0 ? (
                <MakeForm
                  desk={desk}
                  jobs={jobs}
                  firmId={firm.id}
                  onMake={async (body) => {
                    const r = await api.make(body);
                    if (r.ok) {
                      setDesk(r.data);
                      setSaid(`Version ${r.data.current} is made. Nothing has been sent.`);
                      return null;
                    }
                    const again = await api.read();
                    if (again.ok) setDesk(again.data);
                    return makeProblem(r);
                  }}
                />
              ) : null}
            </section>
          )}
          {proposals.length ? (
            <section className={styles.tight} aria-labelledby="versions-title">
              <h2 id="versions-title" className="t-title-2">
                Every version
              </h2>
              <ul className={own.checks} data-testid="proposal-versions">
                {proposals.map((p) => (
                  <li key={p.version}>
                    <span>
                      <strong>Version {p.version}</strong>, {p.total.display}. {stateOf(p)}.
                    </span>
                    {p.version === desk.current ? null : (
                      <Answers answers={p.answers} recorded={p.recorded_by_firm} />
                    )}
                    <span className={styles.small}>
                      Made {dayText(p.made_at)} from version {p.design_version} of the design.
                      Fingerprint {sealOf(p.fingerprint)}
                    </span>
                    {job ? (
                      <Link href={FIRM_PATHS.version(firm.id, job.id, p.version)}>
                        Open quote {p.quote_number ?? p.version}
                      </Link>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
    </>
  );
}

const gstOf = ({ now }: ProposalDesk) => formatInr(now.total.paise - now.subtotal.paise);
const inDays = (n: number) =>
  new Date(Date.now() + 19_800_000 + n * 86_400_000).toISOString().slice(0, 10);

function MakeForm({
  desk,
  jobs,
  firmId,
  onMake,
}: {
  desk: ProposalDesk;
  jobs: readonly FirmJobSummary[];
  firmId: string;
  onMake: (body: Parameters<ProposalApi['make']>[0]) => Promise<string | null>;
}) {
  const again = desk.proposals.length > 0;
  const [job, setJob] = useState(desk.job?.id ?? '');
  const [until, setUntil] = useState(() => inDays(30));
  const [terms, setTerms] = useState(desk.payment_terms);
  const [state, setState] = useState(desk.state_code ?? '');
  const [why, setWhy] = useState('');
  const [wrong, setWrong] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!desk.job && jobs.length === 0)
    return (
      <p>
        A proposal belongs to a job of a client.{' '}
        <Link href={FIRM_PATHS.firm(firmId)}>Start a job for this client</Link>, then come back.
      </p>
    );
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const missing = {
      ...(job ? {} : { job: 'Choose the job this is for.' }),
      ...(until >= inDays(0) ? {} : { until: 'Choose today or a later day.' }),
      ...(state ? {} : { state: 'Choose the state.' }),
      ...(again && why.trim().length < 5 ? { why: 'Say in a few words what changed.' } : {}),
    };
    setWrong(missing);
    if (Object.keys(missing).length) return;
    setBusy(true);
    setError(null);
    const problem = await onMake({
      design_version: desk.now.design_version,
      total_paise: desk.now.total.paise,
      job_id: job,
      valid_until: until,
      payment_terms: terms,
      place_of_supply_state_code: state,
      ...(again ? { change_reason: why } : {}),
    });
    setBusy(false);
    setError(problem);
  };
  return (
    <form className={own.answer} noValidate onSubmit={(e) => void save(e)}>
      {desk.job ? (
        <p>
          Job: {desk.job.title}, for {desk.job.client}
        </p>
      ) : (
        <SelectField
          label="Job"
          value={job}
          error={wrong.job}
          onChange={(e) => setJob(e.target.value)}
        >
          <option value="">Choose one</option>
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.title}, {j.client.name}
            </option>
          ))}
        </SelectField>
      )}
      <Field
        label="Valid until"
        type="date"
        value={until}
        min={inDays(0)}
        error={wrong.until}
        onChange={(e) => setUntil(e.target.value)}
      />
      <TextAreaField
        label="Payment terms"
        helper="Optional. In your own words, for example what is paid before you begin."
        rows={3}
        maxLength={2000}
        value={terms}
        onChange={(e) => setTerms(e.target.value)}
      />
      <SelectField
        label="State where the work is done"
        helper="It decides how GST is shown."
        value={state}
        error={wrong.state}
        onChange={(e) => setState(e.target.value)}
      >
        <option value="">Choose one</option>
        {GST_STATE_CHOICES.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </SelectField>
      {again ? (
        <Field
          label="What changed since the last version"
          maxLength={280}
          value={why}
          error={wrong.why}
          onChange={(e) => setWhy(e.target.value)}
        />
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      <button type="submit" className={buttonClass('primary')} disabled={busy}>
        {busy ? 'Making it' : `Make proposal, ${desk.now.total.display}`}
      </button>
      <p className={styles.small}>
        It gets a number and can no longer be changed. Nothing is sent: you pass the link on
        yourself.
      </p>
    </form>
  );
}
