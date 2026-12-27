'use client';

import {
  ConversationList,
  LastOpened,
  MeHome,
  ProfileCompleteness,
  type ConversationSummary,
  type MeHomeWaitingItem,
} from '@tatva/contracts';
import { ErrorPanel } from '@tatva/ui-web/states/ErrorPanel';
import Link from 'next/link';
import { type ReactNode, useEffect, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import { signInFor } from '@/lib/member-shell';
import { activityLabel } from '@/lib/project-spine';
import type { MemberRole } from '@/lib/site-nav';
import { nameOf } from './Inbox';
import { ProjectCover } from './ProjectCover';
import { RowSkeleton } from './NotificationsList';
import styles from './home-today.module.css';
import { FinishRegistration } from './FinishRegistration';
import cards from './projects.module.css';

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

const WAITING_WORDS: Record<MeHomeWaitingItem['kind'], string> = {
  review_estimate: 'A quote to review',
  review_change: 'A change to review',
  send_estimate: 'A quote to send',
  confirm_milestones: 'Milestones to confirm',
  check_snags: 'Snags to check',
  accept_handover: 'A handover to accept',
  invite: 'A project invitation',
  plan_review: 'A plan to review',
  site_visit: 'A site visit to answer',
  plan_approval: 'A plan to approve',
};

type Data = {
  home: MeHome;
  enquiries: ConversationSummary[] | null;
  profile: ProfileCompleteness | null;
  last: LastOpened['last'];
};
type State = { kind: 'loading' } | { kind: 'failed' } | ({ kind: 'ready' } & Data);

/**
 * UX-08 FR-4: what needs the member today, from the reads the phone's Home uses (`GET /me/home`; for
 * a professional also the enquiries waiting on them and what the profile still needs). A block with
 * nothing is left out. Where the web has no page for a thing, its words say the app has it.
 */
export function HomeToday({
  role,
  boards,
  lastProject = false,
}: {
  role: MemberRole;
  boards: boolean;
  /** INT-08: "Continue" starts with the Project or Job the homeowner had open last. */
  lastProject?: boolean;
}) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    void Promise.all([
      memberFetch('/me/home', MeHome),
      role === 'professional'
        ? memberFetch('/conversations?limit=3&filter=needs_reply', ConversationList)
        : null,
      // 404 while the profile rules are off: the block is then absent.
      role === 'professional'
        ? memberFetch('/professionals/me/completeness', ProfileCompleteness)
        : null,
      lastProject && role === 'homeowner' ? memberFetch('/me/last-project', LastOpened) : null,
    ]).then(([home, enquiries, profile, last]) => {
      if (!live) return;
      if (!home.ok) {
        if (home.status === 401) return window.location.assign(signInFor('/home'));
        return setState({ kind: 'failed' });
      }
      setState({
        kind: 'ready',
        home: home.data,
        enquiries: enquiries?.ok ? enquiries.data.data : null,
        profile: profile?.ok ? profile.data : null,
        last: last?.ok ? last.data.last : null,
      });
    });
    return () => {
      live = false;
    };
  }, [role, lastProject, tick]);

  if (state.kind === 'loading') return <RowSkeleton label="Loading your day" />;
  if (state.kind === 'failed') return <ErrorPanel onRetry={() => setTick((n) => n + 1)} />;
  const { home, enquiries, profile, last } = state;
  const waiting = home.waiting.status === 'ok' ? home.waiting.items : [];
  const projects = home.projects.status === 'ok' ? home.projects.items : [];
  const resume = home.continue.status === 'ok' ? home.continue.items : [];
  const jobs = home.jobs.status === 'ok' ? home.jobs.items : [];
  const milestones = jobs.filter((j) => j.next);
  const some = [home.waiting, home.projects, home.continue, home.jobs].some(
    (b) => b.status === 'failed',
  );
  const resumeHref = (kind: string, id: string) =>
    kind === 'canvas' ? `/canvas/${id}` : kind === 'board' && boards ? `/boards/${id}` : null;

  return (
    <div className={styles.blocks}>
      {some ? (
        <p role="status" className={styles.muted}>
          Some of this page could not load.{' '}
          <button type="button" className={styles.retry} onClick={() => setTick((n) => n + 1)}>
            Try again
          </button>
        </p>
      ) : null}

      {role === 'professional' && !profile ? <FinishRegistration headingLevel={2} /> : null}

      {role === 'professional' && enquiries ? (
        <Block id="enquiries" title="Waiting for your reply">
          {enquiries.length === 0 ? (
            <p className={styles.muted}>No enquiry is waiting on you.</p>
          ) : (
            <ul className={styles.rows}>
              {enquiries.map((c) => (
                <li key={c.id}>
                  <Link href={`/inbox?filter=needs_reply&c=${c.id}`}>{nameOf(c)}</Link>
                  <span className={styles.muted}>{c.last_message?.snippet ?? 'New enquiry'}</span>
                </li>
              ))}
            </ul>
          )}
        </Block>
      ) : null}

      {role === 'professional' && profile ? (
        <Block id="profile-health" title="Your profile">
          {profile.missing.length === 0 ? (
            <p>{profile.visible ? 'Your profile is listed.' : profile.reason_if_hidden}</p>
          ) : (
            <>
              <ul className={styles.rows}>
                {profile.missing.map((m) => (
                  <li key={m.code}>
                    {m.label}
                    <span className={styles.muted}>{m.reason}</span>
                  </li>
                ))}
              </ul>
              <p>
                <Link href="/professionals/register">Complete your profile</Link>
              </p>
            </>
          )}
        </Block>
      ) : null}

      {role === 'professional' && milestones.length > 0 ? (
        <Block id="milestones" title="Next milestones">
          <ul className={styles.rows}>
            {milestones.map((j) => (
              <li key={j.id}>
                {j.next!.title}
                <span className={styles.muted}>
                  {j.title}
                  {j.next!.due_date ? `, due ${day(j.next!.due_date)}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </Block>
      ) : null}

      {waiting.length > 0 ? (
        <Block id="waiting" title="Waiting on you">
          <ul className={styles.rows}>
            {waiting.map((w) => {
              const words = WAITING_WORDS[w.kind];
              const href = w.home_project ? `/projects/${w.home_project.id}` : null;
              return (
                <li key={`${w.kind}-${w.id}`}>
                  {href ? <Link href={href}>{words}</Link> : words}
                  <span className={styles.muted}>
                    {[w.job_title ?? w.home_project?.name, href ? null : 'Open it in the Tatva app']
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </li>
              );
            })}
          </ul>
        </Block>
      ) : null}

      {projects.length > 0 ? (
        <Block id="projects" title="Your projects">
          <ul className={cards.grid} data-testid="home-projects">
            {projects.map((p) => (
              <li key={p.id}>
                <Link href={`/projects/${p.id}`} className={`${cards.link} ${cards.small}`}>
                  <ProjectCover
                    project={{ id: p.id, name: p.name, cover_file_id: p.has_cover ? p.id : null }}
                    sizes="(min-width: 768px) 33vw, 50vw"
                  />
                  <span className={cards.words}>
                    <span className={`t-title-3 ${cards.name}`}>{p.name}</span>
                    <span className={cards.muted}>
                      {activityLabel(p.last_activity_at)} · {p.asset_count}{' '}
                      {p.asset_count === 1 ? 'item' : 'items'}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Block>
      ) : null}

      {resume.length > 0 || last ? (
        <Block id="continue" title="Continue">
          <ul className={styles.rows}>
            {last ? (
              <li key="last">
                <Link
                  href={`/projects/${last.project_id}${last.job_id ? `/jobs/${last.job_id}` : ''}`}
                >
                  {last.name}
                </Link>
                <span className={styles.muted}>Where you left off</span>
              </li>
            ) : null}
            {resume.map((r) => {
              const href = resumeHref(r.kind, r.id);
              return (
                <li key={`${r.kind}-${r.id}`}>
                  {href ? <Link href={href}>{r.title}</Link> : r.title}
                  <span className={styles.muted}>Edited {day(r.updated_at)}</span>
                </li>
              );
            })}
          </ul>
        </Block>
      ) : null}
    </div>
  );
}

function Block({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className={styles.block} aria-labelledby={`today-${id}`}>
      <h2 id={`today-${id}`} className="t-title-2">
        {title}
      </h2>
      {children}
    </section>
  );
}
