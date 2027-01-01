'use client';

import {
  ApprovalList,
  HomeProjectDetail,
  HomeProjectJobList,
  HomeProjectSteps,
  PANEL_WORDS,
  ProjectAssetList,
  ProjectCoverResult,
  ProjectMember,
  ProjectMemberList,
  SpineProjectList,
  type ProjectAsset,
  type ProjectAssetKind,
  type ProjectMemberRole,
  type SpineProject as SpineProjectRow,
  stagesOf,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { APPROVAL_SHEET_COPY } from '@tatva/ui-web/kit/ApprovalSheet';
import { EmptyState } from '@tatva/ui-web/states/EmptyState';
import { ErrorPanel } from '@tatva/ui-web/states/ErrorPanel';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { memberFetch } from '@/lib/member-api';
import { signInFor } from '@/lib/member-shell';
import type { ProjectTools } from '@/lib/next-step-web';
import { takeProjectNotice } from '@/lib/project-notice';
import {
  APPROVAL_KIND_LABEL,
  APPROVER_ROLE_LABEL,
  activityLabel,
  assetQuery,
  JOB_STATUS_LABEL,
  KIND_LABEL,
  PROFESSIONAL_ROLE_HINT,
  ROLE_LABEL,
} from '@/lib/project-spine';
import { BrainPanel } from './BrainPanel';
import { AssetGrid, KindChips } from './AssetGrid';
import { FromTatvaAi } from './FromTatvaAi';
import { JourneyCard, type JourneyTools } from './JourneyCard';
import { ProjectCover } from './ProjectCover';
import { ProjectJourney } from './ProjectJourney';
import { ProjectNext } from './ProjectNext';
import { ProjectSkeleton } from './ProjectSkeleton';
import { ProjectStages } from './ProjectStages';
import look from './projects.module.css';
import { ProjectPlans } from './ProjectPlans';
import panelStyles from './quote.module.css';
import { RequirementsSection } from './RequirementsSection';
import styles from './spine.module.css';

const formText = (d: FormData, k: string): string => {
  const v = d.get(k);
  return typeof v === 'string' ? v : '';
};

type Head =
  | { kind: 'loading' }
  | { kind: 'ready'; project: SpineProjectRow }
  | { kind: 'gone' }
  | { kind: 'failed' };

/**
 * G-10: `/projects/[id]` with the project spine on. The project's assets by kind (with filters),
 * the people on it with their roles, and its checklist steps. Editors and the owner may remove an
 * asset; only the owner invites, changes roles and removes people; a member may leave. A project
 * the person cannot use reads "not available" (the API's 404), never "forbidden".
 *
 * W0.03: the brief is shown to every member (read-only for everyone but the owner), the jobs linked
 * to the project are listed with their professional, status and accepted estimate, and the invite
 * form offers the Professional role with one line on what it can do.
 */
export function SpineProject({
  id,
  journey,
  toPlan = false,
  aiRecords = false,
  tools = { ideas: false, canvas: false, design: false },
  uploadPlan = false,
  brain,
  rooms,
}: {
  id: string;
  /** SMC-26: offer "Convert to plan" on this project's canvases. */
  toPlan?: boolean;
  /** PS-06 (`mvx_plan_upload_in_project`): the plan list with "Upload a plan". */
  uploadPlan?: boolean;
  /** The rooms designed in this project (`lab_room_save`). Absent while it is off. */
  rooms?: ReactNode;
  /** INT-07 (`mvx_brain_panel`): the seven steps and the Project Brain. Absent while it is off. */
  brain?: { thread: boolean };
  /** INT-02 (`mvx_ai_project_records`): "From Tatva AI", what was chosen for each room. */
  aiRecords?: boolean;
  /** SMC-26 (`smc_journey`): the tools a first step may open. Absent: no journey card. */
  journey?: JourneyTools;
  /** What this site has on, for the next step's link. */
  tools?: ProjectTools;
}) {
  const [head, setHead] = useState<Head>({ kind: 'loading' });
  const [assets, setAssets] = useState<ProjectAsset[]>([]);
  const [assetsFailed, setAssetsFailed] = useState(false);
  const [counts, setCounts] = useState<Partial<Record<ProjectAssetKind, number>> | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [kind, setKind] = useState<ProjectAssetKind | undefined>(undefined);
  const [people, setPeople] = useState<ProjectMemberList | null>(null);
  const [steps, setSteps] = useState<HomeProjectSteps | null>(null);
  const [detail, setDetail] = useState<HomeProjectDetail | null>(null);
  const [jobs, setJobs] = useState<HomeProjectJobList | null | 'failed'>(null);
  const [approvals, setApprovals] = useState<ApprovalList | null>(null);
  const [tick, setTick] = useState(0);
  const [brainOpen, setBrainOpen] = useState(false);
  const brainButton = useRef<HTMLButtonElement>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const page = useRef<HTMLElement>(null);
  const retried = useRef(false);
  /** A pressed button that goes away hands its focus to the heading of its own part of the page. */
  const focusTitle = (part: 'project' | 'assets' | 'people') =>
    page.current?.querySelector<HTMLElement>(`#${part}-title`)?.focus();
  /** A link to one part of this page arrives before the part is drawn, so it is found once it is. */
  useEffect(() => {
    if (brain && head.kind === 'ready' && window.location.hash.length > 1)
      document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the page is first drawn
  }, [head.kind]);
  useEffect(() => {
    if (head.kind !== 'ready' || !retried.current) return;
    retried.current = false;
    focusTitle('project');
  }, [head.kind]);

  useEffect(() => {
    let live = true;
    void memberFetch('/me/projects', SpineProjectList).then((r) => {
      if (!live) return;
      if (r.status === 401) return window.location.assign(signInFor(`/projects/${id}`));
      if (!r.ok) return setHead({ kind: 'failed' });
      const p = r.data.data.find((x) => x.id === id && !x.invite_id);
      setHead(p ? { kind: 'ready', project: p } : { kind: 'gone' });
      // UX-06: "Project created with 3 boards", left by the page that made it.
      const left = p ? takeProjectNotice(id) : null;
      if (left) setNotice(left);
    });
    void memberFetch(`/home-projects/${id}/members`, ProjectMemberList).then(
      (r) => live && r.ok && setPeople(r.data),
    );
    void memberFetch(`/home-projects/${id}/steps`, HomeProjectSteps).then(
      (r) => live && setSteps(r.ok ? r.data : null),
    );
    // PS-06: the plan card's labels are asked for only while the card is shown.
    const labels = uploadPlan ? '?include=plan_label' : '';
    void memberFetch(`/home-projects/${id}${labels}`, HomeProjectDetail).then(
      (r) => live && setDetail(r.ok ? r.data : null),
    );
    void memberFetch(`/home-projects/${id}/jobs`, HomeProjectJobList).then(
      (r) => live && setJobs(r.ok ? r.data : 'failed'),
    );
    void memberFetch(`/home-projects/${id}/approvals`, ApprovalList).then(
      (r) => live && setApprovals(r.ok ? r.data : null),
    );
    return () => {
      live = false;
    };
  }, [id, tick]);

  const load = useCallback(
    (after: string | null) =>
      memberFetch(
        `/home-projects/${id}/assets?${assetQuery({ kind }, after)}`,
        ProjectAssetList,
      ).then((r) => {
        setAssetsFailed(!r.ok);
        if (!r.ok) return;
        setAssets((x) => (after ? [...x, ...r.data.data] : r.data.data));
        setCounts(r.data.counts);
        setCursor(r.data.next_cursor);
      }),
    [id, kind],
  );
  useEffect(() => {
    void load(null);
  }, [load, tick]);

  const back = (
    <Link href="/projects" className={look.back}>
      All projects
    </Link>
  );
  if (head.kind === 'loading')
    return (
      <div className={look.page}>
        {back}
        <ProjectSkeleton label="Loading this project" />
      </div>
    );
  if (head.kind === 'gone')
    return (
      <EmptyState
        icon="project"
        title="This project is not available"
        headingLevel={1}
        action={
          <Link href="/projects" className={buttonClass('primary', 'md')}>
            All projects
          </Link>
        }
      >
        It may have been deleted, or you may no longer have access.
      </EmptyState>
    );
  if (head.kind === 'failed')
    return (
      <div className={look.page}>
        {back}
        <ErrorPanel
          onRetry={() => {
            retried.current = true;
            setTick((n) => n + 1);
          }}
        />
      </div>
    );

  const p = head.project;
  const canEdit = p.role === 'owner' || p.role === 'editor' || p.role === 'professional';
  const owner = p.role === 'owner';
  const stages = stagesOf({
    counts,
    plans: detail?.plans.length ?? null,
    jobs: jobs === 'failed' ? null : (jobs?.data ?? null),
    approvals: approvals?.data.length ?? null,
  });

  const remove = async (a: ProjectAsset) => {
    const r = await memberFetch(`/home-projects/${id}/assets/${a.id}`, null, { method: 'DELETE' });
    if (r.ok) {
      setNotice(`Removed ${a.title} from this project. The original is unchanged.`);
      focusTitle('assets');
      setTick((n) => n + 1);
    }
  };

  const makeCover = async (a: ProjectAsset) => {
    const r = await memberFetch(`/home-projects/${id}/assets/${a.id}/cover`, ProjectCoverResult, {
      method: 'POST',
      body: {},
    });
    if (r.ok) {
      setHead({ kind: 'ready', project: { ...p, cover_file_id: r.data.cover_file_id } });
      setNotice(`${a.title} is now the project cover.`);
    } else setNotice('That picture could not be made the cover.');
  };

  const invite = async (form: HTMLFormElement) => {
    const data = new FormData(form);
    const r = await memberFetch(`/home-projects/${id}/members`, ProjectMember, {
      method: 'POST',
      body: {
        phone: formText(data, 'phone'),
        role: (formText(data, 'role') || 'viewer') as ProjectMemberRole,
      },
    });
    if (r.ok) {
      form.reset();
      setNotice(
        'Invitation added. They will see it in Projects when they sign in with that number.',
      );
      setTick((n) => n + 1);
    } else
      setNotice(
        r.status === 422
          ? 'This project already has as many people as it can hold.'
          : 'That invitation could not be added.',
      );
  };

  const removePerson = async (memberId: string, self: boolean) => {
    const r = await memberFetch(`/home-projects/${id}/members/${memberId}`, null, {
      method: 'DELETE',
    });
    if (r.ok && self) window.location.assign('/projects');
    else if (r.ok) {
      focusTitle('people');
      setTick((n) => n + 1);
    }
  };

  const columns = (
    <div className={look.columns}>
      <div className={look.column}>
        <section className={styles.section} aria-labelledby="assets-title">
          <h2 id="assets-title" tabIndex={-1} className="t-title-2">
            {kind ? KIND_LABEL[kind] : 'Everything in this project'}
          </h2>
          <KindChips counts={counts ?? {}} current={kind} onPick={setKind} />
          {canEdit ? (
            <Link href={`/canvas?project=${encodeURIComponent(id)}`} className={styles.lone}>
              New moodboard in this project
            </Link>
          ) : null}
          {assetsFailed ? (
            <div role="alert" className={look.nextActions}>
              <p>These could not be loaded.</p>
              <button
                type="button"
                className={buttonClass('secondary', 'md')}
                onClick={() => {
                  focusTitle('assets');
                  void load(assets.length ? cursor : null);
                }}
              >
                Retry
              </button>
            </div>
          ) : null}
          {assets.length === 0 ? (
            // Said only once the list was read: loading or a failed read is not "nothing".
            counts === null || assetsFailed ? null : (
              <EmptyState icon="library" title="Nothing here yet" headingLevel={2}>
                Save designs from Collections into this project, and your plans and room versions
                will join them.
              </EmptyState>
            )
          ) : (
            <AssetGrid
              assets={assets}
              label={`Items in ${p.name}`}
              onRemove={canEdit ? (a) => void remove(a) : undefined}
              onMakeCover={canEdit ? (a) => void makeCover(a) : undefined}
              coverFileId={p.cover_file_id}
              toPlan={toPlan && canEdit}
              beside
            />
          )}
          {cursor ? (
            <button
              type="button"
              className={buttonClass('secondary', 'md')}
              onClick={() => void load(cursor)}
            >
              Show more
            </button>
          ) : null}
        </section>

        {aiRecords ? (
          <FromTatvaAi projectId={id} toDesigner={tools.design} guided={tools.designer === true} />
        ) : null}
        <BriefSection detail={detail} owner={owner} />
        {/* W1.10: each requirement with Met, Open or Conflict. */}
        <RequirementsSection projectId={id} canConfirm={owner || p.role === 'professional'} />

        <section className={styles.section} aria-labelledby="jobs-title" data-testid="jobs">
          <h2 id="jobs-title" className="t-title-2">
            Jobs
          </h2>
          {jobs === null ? (
            <p role="status" className={styles.muted}>
              Loading
            </p>
          ) : jobs === 'failed' ? (
            <p className={styles.muted}>Jobs could not be loaded. Try again later.</p>
          ) : jobs.data.length === 0 ? (
            <p className={styles.muted}>
              No jobs yet. When a professional starts a job for this project, it shows here.
            </p>
          ) : (
            <ul className={styles.people}>
              {jobs.data.map((j) => (
                <li key={j.id} className={styles.person}>
                  {/* MVP-T16: the job's own page, where the homeowner decides on the web. */}
                  <Link href={`/projects/${id}/jobs/${j.id}`} className={styles.lone}>
                    {j.title}
                  </Link>
                  <span className={styles.muted}>
                    {j.professional_name ?? 'Professional'} · {JOB_STATUS_LABEL[j.status]}
                    {j.accepted_estimate_version
                      ? ` · quote version ${j.accepted_estimate_version} accepted`
                      : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {approvals ? (
          <section
            className={styles.section}
            aria-labelledby="approvals-title"
            data-testid="approvals"
          >
            <h2 id="approvals-title" className="t-title-2">
              Approvals
            </h2>
            {approvals.data.length === 0 ? (
              <p className={styles.muted}>
                No approvals yet. Every sign-off on this project is listed here, newest first.
              </p>
            ) : (
              <ul className={styles.people}>
                {approvals.data.map((a) => (
                  <li key={a.id} className={styles.person}>
                    <span>
                      {APPROVAL_KIND_LABEL[a.subject_kind]}, version {a.subject_version}.{' '}
                      {APPROVAL_SHEET_COPY.decision[a.decision]}
                    </span>
                    <span className={styles.muted} title={`Hash ${a.content_hash}`}>
                      {a.approver_name}, {APPROVER_ROLE_LABEL[a.approver_role]} ·{' '}
                      {activityLabel(a.decided_at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}
      </div>
      <div className={look.column}>
        <section className={styles.section} aria-labelledby="people-title">
          <h2 id="people-title" tabIndex={-1} className="t-title-2">
            People
          </h2>
          <ul className={styles.people} data-testid="people">
            <li className={styles.person}>
              <span>{people?.owner_first_name ?? 'Owner'}</span>
              <span className={styles.muted}>{ROLE_LABEL.owner}</span>
            </li>
            {(people?.data ?? []).map((m) => (
              <li key={m.id} className={styles.person}>
                <span>
                  {m.first_name ?? (m.phone_last4 ? `Number ending ${m.phone_last4}` : 'Invited')}
                  {m.status === 'invited' ? <span className={styles.muted}> · invited</span> : null}
                </span>
                <span className={styles.muted}>{ROLE_LABEL[m.role]}</span>
                {owner ? (
                  <button
                    type="button"
                    className={styles.chip}
                    aria-label={`Remove: ${m.first_name ?? (m.phone_last4 ? `number ending ${m.phone_last4}` : 'invited person')}`}
                    onClick={() => void removePerson(m.id, false)}
                  >
                    Remove
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
          {owner ? (
            <form
              className={styles.form}
              onSubmit={(e) => {
                e.preventDefault();
                void invite(e.currentTarget);
              }}
            >
              <label>
                Phone number
                <input
                  name="phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="off"
                  required
                  minLength={8}
                  maxLength={20}
                />
              </label>
              <label>
                Role
                <select name="role" defaultValue="viewer">
                  <option value="viewer">{ROLE_LABEL.viewer}</option>
                  <option value="commenter">{ROLE_LABEL.commenter}</option>
                  <option value="editor">{ROLE_LABEL.editor}</option>
                  <option value="professional">{ROLE_LABEL.professional}</option>
                </select>
              </label>
              <p className={styles.muted} id="professional-hint">
                {PROFESSIONAL_ROLE_HINT}
              </p>
              <button type="submit" className={buttonClass('secondary', 'md')}>
                Invite
              </button>
            </form>
          ) : (
            <LeaveButton
              members={people}
              onLeave={(memberId) => void removePerson(memberId, true)}
            />
          )}
        </section>

        {steps && steps.items.length ? (
          <section className={styles.section} aria-labelledby="steps-title">
            <h2 id="steps-title" className="t-title-2">
              Steps
            </h2>
            <ol className={styles.steps}>
              {steps.items.map((s) => (
                <li key={s.id}>
                  {s.title}
                  {s.done ? <span className={styles.muted}> · done</span> : null}
                </li>
              ))}
            </ol>
          </section>
        ) : null}
      </div>
    </div>
  );

  const jobCount =
    jobs && jobs !== 'failed' ? jobs.data.filter((j) => j.status !== 'cancelled').length : 0;
  return (
    <article ref={page} className={look.page} aria-labelledby="project-title">
      {back}
      <header className={look.head}>
        <ProjectCover project={p} sizes="(min-width: 768px) 60vw, 100vw" priority />
        <div className={look.words}>
          <h1 id="project-title" tabIndex={-1} className={`t-title-1 ${look.name}`}>
            {p.name}
          </h1>
          <span className={styles.muted}>
            {activityLabel(p.last_activity_at)}
            {owner ? '' : ` · ${ROLE_LABEL[p.role]}`}
          </span>
          {jobCount > 0 ? (
            <span className={styles.muted} data-testid="job-count">
              Jobs with professionals: {jobCount}
            </span>
          ) : null}
          {brain ? (
            <button
              ref={brainButton}
              type="button"
              className={buttonClass('secondary', 'md')}
              aria-expanded={brainOpen}
              onClick={() => setBrainOpen(!brainOpen)}
            >
              {PANEL_WORDS.brain}
            </button>
          ) : null}
        </div>
      </header>
      {notice ? (
        <p role="status" className={styles.muted}>
          {notice}
        </p>
      ) : null}

      {brain ? (
        <ProjectJourney projectId={id} refresh={tick} />
      ) : journey ? (
        <JourneyCard id={id} owner={owner} canEdit={canEdit} tools={journey} onShow={setKind} />
      ) : (
        <ProjectStages steps={stages} />
      )}
      <ProjectNext
        key={id}
        projectId={id}
        // A design is filed here only by someone who may edit the project, and not once it is
        // archived; anyone else opens Tatva AI on its own, as before.
        tools={canEdit && !detail?.archived ? tools : { ...tools, designer: false }}
      />
      {rooms}
      {uploadPlan ? (
        <ProjectPlans
          projectId={id}
          plans={detail ? detail.plans : null}
          canAdd={canEdit}
          owner={owner}
          onRestored={() => setTick((n) => n + 1)}
        />
      ) : null}

      {brain && brainOpen ? (
        <div className={panelStyles.withPanel}>
          {columns}
          <BrainPanel
            projectId={id}
            thread={brain.thread}
            onFollow={(href) => {
              // On a narrow page the Brain covers the part the link points to.
              if (window.innerWidth >= 1024) return;
              setBrainOpen(false);
              const part = href.split('#')[1];
              if (part) setTimeout(() => document.getElementById(part)?.scrollIntoView(), 0);
            }}
            onClose={() => {
              setBrainOpen(false);
              brainButton.current?.focus();
            }}
          />
        </div>
      ) : (
        columns
      )}
    </article>
  );
}

const HOME_LABEL: Record<string, string> = {
  apartment: 'Apartment',
  independent_house: 'Independent house',
  row_house: 'Row house',
  villa: 'Villa',
};

/** W0.03: the brief every member designs to; only the owner changes it (on the plan pages). */
function BriefSection({ detail, owner }: { detail: HomeProjectDetail | null; owner: boolean }) {
  if (!detail) return null;
  const b = detail.brief;
  const req = detail.requirements as Record<string, unknown> | null;
  const noted = req
    ? Object.entries(req).filter(
        ([k, v]) =>
          !['schema', 'sources', 'city_rule_set_id'].includes(k) &&
          v !== null &&
          v !== undefined &&
          !(Array.isArray(v) && v.length === 0),
      ).length
    : 0;
  return (
    <section className={styles.section} aria-labelledby="brief-title" data-testid="brief">
      <h2 id="brief-title" className="t-title-2">
        Brief
      </h2>
      {b ? (
        <p>
          {HOME_LABEL[b.home] ?? 'Home'} · {b.bedrooms} bedroom{b.bedrooms === 1 ? '' : 's'} ·{' '}
          {b.bathrooms} bathroom{b.bathrooms === 1 ? '' : 's'} ·{' '}
          {b.kitchen === 'open' ? 'open kitchen' : 'closed kitchen'}
        </p>
      ) : (
        <p className={styles.muted}>No brief written yet.</p>
      )}
      <p className={styles.muted}>
        {noted > 0 ? `${noted} requirements noted.` : 'No requirements noted yet.'}
        {owner ? '' : ' Read only: the owner keeps the brief up to date.'}
      </p>
    </section>
  );
}

/** A member leaves (their own membership row, which the members list names). */
function LeaveButton({
  members,
  onLeave,
}: {
  members: ProjectMemberList | null;
  onLeave: (id: string) => void;
}) {
  const own = members?.viewer_member_id;
  if (!own) return null;
  return (
    <button type="button" className={buttonClass('secondary', 'md')} onClick={() => onLeave(own)}>
      Leave this project
    </button>
  );
}
