'use client';

import {
  EstimateStaleness,
  IssueList,
  MilestoneList,
  needsFeeOption,
  Project,
  QUOTE_BUILDER_WORDS,
  QUOTE_WORDS as Q,
  QuoteDocument,
  type Milestone,
  type ProjectIssue,
} from '@tatva/contracts';
import { jobTitle, ProjectContext, projectWord } from '@tatva/contracts';
import { MILESTONE_CONFIRM_WORDING_VERSION, milestoneConfirmWording } from '@tatva/core';
import { buttonClass } from '@tatva/ui-web';
import { ApprovalSheet } from '@tatva/ui-web/kit/ApprovalSheet';
import { Dialog } from '@tatva/ui-web/ui/Dialog';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  JOB_COPY as C,
  firstName,
  openDecisions,
  REOPEN_REASON_MIN,
  type Decision,
} from '@/lib/job-decisions';
import { ESTIMATE_COPY } from '@/lib/job-estimate';
import { memberFetch } from '@/lib/member-api';
import { signInFor } from '@/lib/member-shell';
import { inr } from '@/lib/project-record-admin';
import { JobEstimate } from './JobEstimate';
import { JobHub, JobStarted } from './JobHub';
import { QuotePdfButton } from './ProQuotes';
import { AgreedAmounts, QuoteView } from './QuoteView';
import quoteStyles from './quote.module.css';
import styles from './spine.module.css';

type State =
  | { kind: 'loading' }
  | {
      kind: 'ready';
      project: Project;
      milestones: Milestone[];
      /** The milestones could not be read, so "none" is not said. */
      milestonesFailed: boolean;
      issues: ProjectIssue[];
      /** MVP-T28: has the plan changed since the waiting version was filled from it? */
      planStale: EstimateStaleness | null;
      /** INT-05: the current version as a quote; null when it could not be read or is not asked for. */
      quote: QuoteDocument | null;
    }
  | { kind: 'gone' }
  | { kind: 'failed' };

type Sheet =
  | { kind: 'estimate-accept' | 'estimate-decline'; version: number; total: number }
  | { kind: 'milestone'; milestone: Milestone }
  | { kind: 'issue-accept' | 'issue-reopen'; issue: ProjectIssue };

/**
 * MVP-T16: `/projects/[id]/jobs/[jobId]`, the homeowner's decisions on one job (a project record)
 * on the web: accept or decline the sent estimate, confirm a submitted milestone, accept or reopen a
 * fixed snag. Each goes through the same confirmation the phone shows (the approval sheet with the
 * same words) and the same route, so the phone sees the result. A job the person cannot use reads
 * "not available" (the API's 404).
 */
/**
 * UX-07 FR-6: where a Job sits, as a navigation landmark: Projects, then its Project, then this
 * Job. Shown only while `mvx_project_words` is on.
 */
export function JobBreadcrumb({
  projectHref,
  projectName,
  professionalName,
}: {
  projectHref: string;
  /** The project's own name; the plain word until it is read. */
  projectName?: string | null;
  professionalName: string | null | undefined;
}) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className={styles.meta}>
        <li>
          <Link href="/projects">{projectWord('project').plural}</Link>
        </li>
        <li aria-hidden="true">/</li>
        <li>
          <Link href={projectHref}>{projectName || projectWord('project').singular}</Link>
        </li>
        <li aria-hidden="true">/</li>
        <li aria-current="page">{jobTitle(professionalName)}</li>
      </ol>
    </nav>
  );
}

/** UX-07 FR-6: the project's own name for the breadcrumb; null until it is read, or when it cannot be. */
function useProjectName(id: string | null): string | null {
  const [read, setRead] = useState<{ id: string; name: string } | null>(null);
  useEffect(() => {
    if (!id) return undefined;
    const ctl = new AbortController();
    void memberFetch(`/home-projects/${encodeURIComponent(id)}/context?for=self`, ProjectContext, {
      signal: ctl.signal,
    }).then((r) => {
      const name = r.ok ? r.data.project.name : null;
      if (name && !ctl.signal.aborted) setRead({ id, name });
    });
    return () => ctl.abort();
  }, [id]);
  return read && read.id === id ? read.name : null;
}

/** INT-06 AC-4: what the other person does shows within 5 seconds while the page is open. */
const STAGE_POLL_MS = 4_000;

export function JobDecisions({
  projectId,
  jobId,
  projectWords = false,
  quotes = false,
  compare = false,
  jobStart = false,
}: {
  projectId: string;
  jobId: string;
  /** INT-05 (`quotation_studio`): the estimate is drawn as a quote, with its fee options. */
  quotes?: boolean;
  /** INT-05 FR-7 (`mvx_quote_compare`): a link to compare with another quote. */
  compare?: boolean;
  /** INT-06 (`mvx_job_start`): the start of the job, its tabs and its first things to do. */
  jobStart?: boolean;
  /** UX-07 FR-6: `mvx_project_words` is on, so the page names where it sits: Projects, Project, Job. */
  projectWords?: boolean;
}) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [option, setOption] = useState<string | null>(null);
  const back = `/projects/${projectId}`;
  const projectName = useProjectName(projectWords ? projectId : null);
  const base = `/projects/${jobId}`;

  /** Reads the job, its milestones and its issues; null after sending a signed-out person away. */
  const fetchJob = useCallback(async (): Promise<State | null> => {
    const p = await memberFetch(base, Project);
    if (p.status === 401) {
      window.location.assign(signInFor(`${back}/jobs/${jobId}`));
      return null;
    }
    if (p.status === 404) return { kind: 'gone' };
    if (!p.ok) return { kind: 'failed' };
    const sent = p.data.current_estimate?.status === 'sent' ? p.data.current_estimate : null;
    const version = p.data.current_estimate?.version;
    const [m, i, st, q] = await Promise.all([
      memberFetch(`${base}/milestones`, MilestoneList),
      memberFetch(`${base}/issues`, IssueList),
      // As the phone: a version whose plan changed cannot be accepted (the API refuses it too).
      sent ? memberFetch(`${base}/estimates/${sent.version}/staleness`, EstimateStaleness) : null,
      quotes && version
        ? memberFetch(`${base}/estimates/${version}/document`, QuoteDocument)
        : null,
    ]);
    return {
      kind: 'ready',
      project: p.data,
      milestones: m.ok ? m.data.data : [],
      milestonesFailed: !m.ok,
      issues: i.ok ? i.data.data : [],
      planStale: st?.ok ? st.data : null,
      quote: q?.ok ? q.data : null,
    };
  }, [back, base, jobId, quotes]);
  const load = async () => {
    const next = await fetchJob();
    if (next) setState(next);
    setRefresh((n) => n + 1);
  };

  useEffect(() => {
    let live = true;
    void fetchJob().then((next) => {
      if (live && next) setState(next);
    });
    return () => {
      live = false;
    };
  }, [fetchJob]);

  // Only the milestones are read again; the whole job is read when one of them moved. A decision
  // that is open is left alone, and a failed read changes nothing.
  const shown = state.kind === 'ready' && !state.milestonesFailed ? state.milestones : null;
  const deciding = sheet !== null || busy;
  useEffect(() => {
    if (!shown || deciding) return;
    let live = true;
    const read = async () => {
      if (window.document.visibilityState !== 'visible') return;
      const r = await memberFetch(`${base}/milestones`, MilestoneList);
      if (!live || !r.ok || JSON.stringify(r.data.data) === JSON.stringify(shown)) return;
      const next = await fetchJob();
      if (!live || next?.kind !== 'ready') return;
      setState(next);
      setRefresh((n) => n + 1);
    };
    const timer = window.setInterval(() => void read(), STAGE_POLL_MS);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [shown, deciding, base, fetchJob]);

  const close = () => {
    setSheet(null);
    setError(null);
    setReason('');
  };

  /** A decision: the answer is not read (the page reloads the job), only whether it went through. */
  const act = async (path: string, body: object, done: string) => {
    setBusy(true);
    setError(null);
    const r = await memberFetch(path, null, { method: 'POST', body });
    setBusy(false);
    if (r.ok) {
      close();
      setNotice(done);
      await load();
      return;
    }
    if (quotes && r.code === 'ESTIMATE_STALE' && r.details.reason === 'expired') {
      close();
      setNotice(Q.refused.expired);
      await load();
      return;
    }
    if (quotes && r.code === 'PROJECT_STATE' && r.details.reason === 'already_accepted') {
      close();
      setNotice(Q.refused.already_accepted);
      await load();
      return;
    }
    if (quotes && r.code === 'PROJECT_STATE' && r.details.reason === 'cancelled')
      return setError(Q.refused.cancelled);
    if (quotes && r.code === 'PROJECT_STATE' && r.details.reason === 'stages_over_option')
      return setError(Q.stagesOverAccept(chosen?.title ?? ''));
    if (r.code === 'VALIDATION_FAILED' && needsFeeOption(r.details))
      return setError(Q.refused.fee_option_required);
    if (quotes && r.code === 'BLOCKED_TEXT') return setError(Q.reasonBlocked);
    if (r.code === 'ESTIMATE_STALE' && state.kind === 'ready') {
      close();
      const who = firstName(state.project.professional_name);
      setNotice(
        r.details.reason === 'plan_changed'
          ? ESTIMATE_COPY.planChangedBody(who)
          : C.estimate.stale(who),
      );
      await load();
      return;
    }
    if (
      r.code === 'PROJECT_STATE' &&
      r.details.reason === 'professional_not_verified' &&
      state.kind === 'ready'
    ) {
      setError(ESTIMATE_COPY.notVerified(firstName(state.project.professional_name), projectWords));
      return;
    }
    setError(C.error);
  };

  if (state.kind === 'loading')
    return (
      <p className={styles.muted} role="status">
        {C.loading}
      </p>
    );
  if (state.kind !== 'ready')
    return (
      <div role="alert" className={styles.page}>
        <h1 className="t-title-2">{state.kind === 'gone' ? C.gone : C.failed}</h1>
        <div className={styles.chips}>
          {state.kind === 'failed' ? (
            <button
              type="button"
              className={buttonClass('primary')}
              onClick={() => {
                setState({ kind: 'loading' });
                void load();
              }}
            >
              Retry
            </button>
          ) : null}
          <Link href={back} className={buttonClass('secondary')}>
            {C.back}
          </Link>
        </div>
      </div>
    );

  const { project } = state;
  const first = firstName(project.professional_name);
  const open = openDecisions(project, state.milestones, state.issues);
  const approver = project.homeowner.display_name;
  const planStale = state.planStale?.stale ? state.planStale : null;

  const { quote } = state;
  const chosen = quote?.fee_options.find((o) => o.fee_option_id === option) ?? null;
  const waiting = project.current_estimate?.status === 'sent';
  /** INT-05: why this quote cannot be accepted yet, in words; null when it can. */
  const hold =
    !quotes || !waiting
      ? null
      : !quote
        ? Q.loadFailed
        : quote.expired
          ? Q.expiredAsk(first)
          : quote.fee_options.length > 0 && !chosen
            ? Q.chooseOption
            : null;
  const estimate = <JobEstimate project={project} planStale={state.planStale} refresh={refresh} />;
  const document = quote ? (
    <section id="estimate" className={styles.section} aria-label={Q.tabs.quote}>
      <QuoteView
        doc={quote}
        name={first}
        chosen={option}
        onChoose={
          waiting && !quote.expired && !project.frozen && project.my_side === 'homeowner'
            ? setOption
            : undefined
        }
        compareHref={
          compare && project.my_side === 'homeowner'
            ? `${back}/quotes?job=${encodeURIComponent(jobId)}`
            : null
        }
      />
      {project.my_side === 'professional' ? (
        <Link href={`/pro/quotes/${encodeURIComponent(jobId)}`}>{QUOTE_BUILDER_WORDS.revise}</Link>
      ) : null}
      {quote.status === 'draft' ? null : <QuotePdfButton jobId={jobId} version={quote.version} />}
      {quote.version > 1 ? (
        <details className={quoteStyles.tight}>
          <summary>All versions of this quote</summary>
          {estimate}
        </details>
      ) : null}
    </section>
  ) : (
    estimate
  );

  const row = (d: Decision, n: number) => {
    // One filled action on the page: the first decision that waits.
    const lead = buttonClass(n === 0 ? 'primary' : 'secondary');
    if (d.kind === 'estimate')
      return (
        <li key="estimate" className={styles.person} data-testid="decision-estimate">
          <span>
            {C.estimate.title(d.version)}, {inr(d.total_paise)}
          </span>
          <span className={styles.chips}>
            <a href="#estimate" className={buttonClass('tertiary')}>
              {ESTIMATE_COPY.readIt}
            </a>
            <button
              type="button"
              className={lead}
              disabled={!!planStale || hold !== null}
              aria-disabled={planStale || hold ? true : undefined}
              aria-describedby={planStale ? 'plan-stale-reason' : hold ? 'quote-hold' : undefined}
              onClick={() =>
                setSheet({ kind: 'estimate-accept', version: d.version, total: d.total_paise })
              }
            >
              {quotes ? Q.accept : C.estimate.accept}
            </button>
            <button
              type="button"
              className={buttonClass('secondary')}
              disabled={!!planStale}
              aria-disabled={planStale ? true : undefined}
              aria-describedby={planStale ? 'plan-stale-reason' : undefined}
              onClick={() =>
                setSheet({ kind: 'estimate-decline', version: d.version, total: d.total_paise })
              }
            >
              {C.estimate.decline}
            </button>
          </span>
        </li>
      );
    if (d.kind === 'milestone')
      return (
        <li key={d.milestone.id} className={styles.person} data-testid="decision-milestone">
          <span>{C.milestone.title(d.milestone.title)}</span>
          <span className={styles.muted}>{d.milestone.agreed_condition}</span>
          <button
            type="button"
            className={lead}
            onClick={() => setSheet({ kind: 'milestone', milestone: d.milestone })}
          >
            {C.milestone.confirm}
          </button>
        </li>
      );
    return (
      <li key={d.issue.id} className={styles.person} data-testid="decision-issue">
        <span>{C.issue.title(d.issue.title)}</span>
        {d.issue.resolution_note ? (
          <span className={styles.muted}>{d.issue.resolution_note}</span>
        ) : null}
        <span className={styles.chips}>
          <button
            type="button"
            className={lead}
            onClick={() => setSheet({ kind: 'issue-accept', issue: d.issue })}
          >
            {C.issue.accept}
          </button>
          <button
            type="button"
            className={buttonClass('secondary')}
            onClick={() => setSheet({ kind: 'issue-reopen', issue: d.issue })}
          >
            {C.issue.reopen}
          </button>
        </span>
      </li>
    );
  };

  const reasonOk = reason.trim().length >= REOPEN_REASON_MIN;

  return (
    <article className={styles.page} aria-labelledby="job-title">
      {projectWords ? (
        <JobBreadcrumb
          projectHref={back}
          projectName={projectName}
          professionalName={project.professional_name}
        />
      ) : null}
      <div className={styles.head}>
        <div>
          <h1 id="job-title" className="t-title-1">
            {project.title}
          </h1>
          <p className={styles.muted}>{project.professional_name ?? first}</p>
        </div>
        <Link href={back} className={buttonClass('secondary')}>
          {C.back}
        </Link>
      </div>
      {notice ? (
        <p role="status" className={styles.muted}>
          {notice}
        </p>
      ) : null}
      <section className={styles.section} aria-labelledby="decisions-title">
        <h2 id="decisions-title" className="t-title-2">
          {C.heading}
        </h2>
        {project.frozen ? (
          <p className={styles.muted}>{C.frozen}</p>
        ) : open.length === 0 ? (
          <p className={styles.muted}>{C.none}</p>
        ) : (
          <ul className={styles.people}>{open.map(row)}</ul>
        )}
        {planStale ? (
          <p id="plan-stale-reason" className={styles.muted} data-testid="decision-plan-stale">
            {ESTIMATE_COPY.planChangedBody(first)}
          </p>
        ) : null}
        {hold && !planStale && !project.frozen && project.my_side === 'homeowner' ? (
          <p id="quote-hold" className={styles.muted} data-testid="quote-hold">
            {hold}{' '}
            {quote ? null : (
              <button type="button" className={buttonClass('tertiary')} onClick={() => void load()}>
                Retry
              </button>
            )}
          </p>
        ) : null}
      </section>
      {jobStart && project.accepted_estimate_version && project.my_side === 'homeowner' ? (
        <JobStarted
          jobId={jobId}
          refresh={refresh}
          chatId={project.conversation_id}
          onStale={() => void load()}
          milestones={state.milestonesFailed ? null : state.milestones}
        />
      ) : null}
      {jobStart && project.accepted_estimate_version ? (
        <>
          {/* A new version that waits is read above the tabs; the agreed one is under Documents. */}
          {waiting ? document : null}
          <JobHub
            jobId={jobId}
            homeowner={project.my_side === 'homeowner'}
            milestones={state.milestones}
            agreedPaise={quotes ? (project.accepted_total_paise ?? null) : null}
            issues={state.issues}
            documents={waiting ? estimate : document}
            refresh={refresh}
            onChanged={() => void load()}
          />
        </>
      ) : (
        document
      )}

      <ApprovalSheet
        open={sheet?.kind === 'estimate-accept'}
        title={quotes ? Q.acceptTitle : C.estimate.acceptTitle}
        subject={C.estimate.subject(project.title)}
        version={sheet?.kind === 'estimate-accept' ? sheet.version : 1}
        scope="commercial"
        approverName={approver}
        wording={quotes ? Q.acceptBody : null}
        pins={chosen ? [Q.acceptOption(chosen.title, chosen.total.display)] : undefined}
        confirmLabel={quotes ? Q.accept : C.estimate.accept}
        confirmLoadingLabel={C.estimate.accepting}
        submitting={busy}
        error={error}
        onClose={close}
        onConfirm={() => {
          if (sheet?.kind !== 'estimate-accept') return;
          void act(
            `${base}/estimates/${sheet.version}/accept`,
            {
              version: sheet.version,
              total_paise: sheet.total,
              ...(chosen ? { fee_option_id: chosen.fee_option_id } : {}),
            },
            C.estimate.accepted,
          );
        }}
      >
        {quote ? <AgreedAmounts doc={quote} optionId={option} /> : null}
      </ApprovalSheet>
      <Dialog
        open={sheet?.kind === 'estimate-decline'}
        title={sheet?.kind === 'estimate-decline' ? C.estimate.declineTitle(sheet.version) : ''}
        body={C.estimate.declineBody(first)}
        confirmLabel={C.estimate.declineConfirm}
        confirmLoadingLabel={C.estimate.declining}
        destructive
        submitting={busy}
        error={error}
        onClose={close}
        onConfirm={() => {
          if (sheet?.kind !== 'estimate-decline') return;
          void act(
            `${base}/estimates/${sheet.version}/decline`,
            {
              version: sheet.version,
              total_paise: sheet.total,
              ...(quotes && reason.trim() ? { reason: reason.trim() } : {}),
            },
            C.estimate.declined,
          );
        }}
      >
        {quotes ? (
          <label className={styles.form}>
            <span>{Q.declineReason}</span>
            <textarea
              value={reason}
              rows={3}
              maxLength={300}
              aria-describedby="decline-help"
              onChange={(e) => setReason(e.target.value)}
            />
            <span id="decline-help" className={styles.muted}>
              {Q.declineReasonHelp}
            </span>
          </label>
        ) : null}
      </Dialog>
      <ApprovalSheet
        open={sheet?.kind === 'milestone'}
        title={C.milestone.confirmTitle}
        subject={sheet?.kind === 'milestone' ? C.milestone.title(sheet.milestone.title) : ''}
        version={sheet?.kind === 'milestone' ? sheet.milestone.estimate_version : 1}
        scope="execution"
        approverName={approver}
        wording={
          sheet?.kind === 'milestone' ? milestoneConfirmWording(sheet.milestone.title) : null
        }
        confirmLabel={C.milestone.confirm}
        confirmLoadingLabel={C.milestone.confirming}
        submitting={busy}
        error={error}
        onClose={close}
        onConfirm={() => {
          if (sheet?.kind !== 'milestone') return;
          void act(
            `${base}/milestones/${sheet.milestone.id}/confirm`,
            { wording_version: MILESTONE_CONFIRM_WORDING_VERSION },
            C.milestone.confirmed,
          );
        }}
      />
      <Dialog
        open={sheet?.kind === 'issue-accept'}
        title={C.issue.acceptTitle}
        body={C.issue.acceptBody}
        confirmLabel={C.issue.accept}
        confirmLoadingLabel={C.issue.accepting}
        submitting={busy}
        error={error}
        onClose={close}
        onConfirm={() => {
          if (sheet?.kind !== 'issue-accept') return;
          void act(`${base}/issues/${sheet.issue.id}/accept`, {}, C.issue.accepted);
        }}
      />
      <Dialog
        open={sheet?.kind === 'issue-reopen'}
        title={C.issue.reopenTitle}
        body={C.issue.reopenBody(first)}
        confirmLabel={C.issue.reopen}
        confirmLoadingLabel={C.issue.reopening}
        confirmDisabled={!reasonOk}
        submitting={busy}
        error={error}
        onClose={close}
        onConfirm={() => {
          if (sheet?.kind !== 'issue-reopen' || !reasonOk) return;
          void act(
            `${base}/issues/${sheet.issue.id}/reopen`,
            { reason: reason.trim() },
            C.issue.reopened,
          );
        }}
      >
        <label className={styles.form}>
          <span>{C.issue.reason}</span>
          <textarea
            value={reason}
            rows={3}
            maxLength={300}
            aria-describedby="reopen-help"
            onChange={(e) => setReason(e.target.value)}
          />
          <span id="reopen-help" className={styles.muted}>
            {reason.length > 0 && !reasonOk ? C.issue.reasonShort : C.issue.reasonHelp}
          </span>
        </label>
      </Dialog>
    </article>
  );
}
