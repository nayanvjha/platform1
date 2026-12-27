'use client';

import {
  ProjectCardList,
  ProjectMember,
  SpineProjectList,
  type ProjectCard,
  type SpineProject,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { EmptyState } from '@tatva/ui-web/states/EmptyState';
import { ErrorPanel } from '@tatva/ui-web/states/ErrorPanel';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import { signInFor } from '@/lib/member-shell';
import { activityLabel, ROLE_LABEL } from '@/lib/project-spine';
import { ProjectCover } from './ProjectCover';
import { ProjectSkeleton } from './ProjectSkeleton';
import { StartProject } from './StartProject';
import styles from './projects.module.css';

type State = { kind: 'loading' } | { kind: 'ready'; data: SpineProject[] } | { kind: 'failed' };

/** "Active today · 3 rooms · 6 items", and the person's part in a project that is not theirs. */
const line = (p: SpineProject, card: ProjectCard | undefined) =>
  [
    activityLabel(p.last_activity_at),
    card?.rooms ? `${card.rooms} ${card.rooms === 1 ? 'room' : 'rooms'}` : null,
    `${p.asset_count} ${p.asset_count === 1 ? 'item' : 'items'}`,
    p.role === 'owner' ? null : ROLE_LABEL[p.role],
  ]
    .filter(Boolean)
    .join(' · ');

/** What a card says under the name; the next step (UX-07 section 6) only while there is one. */
function CardLines({ project, card }: { project: SpineProject; card: ProjectCard | undefined }) {
  return (
    <>
      <span className={styles.muted}>{line(project, card)}</span>
      {card?.next ? <span data-testid="card-next">Next: {card.next.title}</span> : null}
    </>
  );
}

/**
 * G-10, prototype 10: `/projects` with the project spine on. Open invitations first (Accept and
 * Decline, and no project name until accepted), then the project with the newest activity led by
 * its photo, then the others in the server's order.
 */
export function SpineProjects({
  start = { collections: false, plan: false },
}: {
  /** The tools this site has on, for the one way to begin when there is no project yet. */
  start?: { collections: boolean; plan: boolean };
}) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [cards, setCards] = useState<ReadonlyMap<string, ProjectCard>>(new Map());
  const [tick, setTick] = useState(0);
  const title = useRef<HTMLHeadingElement>(null);
  /** The pressed button goes away with what it answered, so focus moves to the page heading. */
  const again = () => {
    title.current?.focus();
    setTick((n) => n + 1);
  };
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void memberFetch('/me/projects', SpineProjectList).then((r) => {
      if (!live) return;
      if (r.ok) {
        setState({ kind: 'ready', data: r.data.data });
        // The rooms and next steps join the cards when they come; without them the cards still work.
        if (r.data.data.some((p) => !p.invite_id))
          void memberFetch('/me/project-cards', ProjectCardList).then(
            (c) => live && c.ok && setCards(new Map(c.data.data.map((x) => [x.id, x]))),
          );
        return;
      }
      if (r.status === 401) return window.location.assign(signInFor('/projects'));
      setState({ kind: 'failed' });
    });
    return () => {
      live = false;
    };
  }, [tick]);

  const answer = async (inviteId: string, accept: boolean) => {
    const r = await memberFetch(
      `/me/project-invites/${inviteId}/${accept ? 'accept' : 'decline'}`,
      ProjectMember,
      {
        method: 'POST',
        body: {},
      },
    );
    setNotice(r.ok ? null : 'That did not go through. Try again.');
    if (r.ok) again();
  };

  const [first, ...more] = state.kind === 'ready' ? state.data.filter((p) => !p.invite_id) : [];
  const invites = state.kind === 'ready' ? state.data.filter((p) => p.invite_id) : [];
  return (
    <section className={styles.page} aria-labelledby="projects-title">
      <h1 id="projects-title" ref={title} tabIndex={-1} className="t-title-1">
        Projects
      </h1>
      <p className={styles.nextActions}>
        <StartProject fromAddress />
      </p>
      {state.kind === 'loading' ? <ProjectSkeleton label="Loading your projects" /> : null}
      {state.kind === 'failed' ? <ErrorPanel onRetry={again} /> : null}
      {notice ? <p role="alert">{notice}</p> : null}
      {invites.length ? (
        <ul className={styles.invites} aria-label="Invitations">
          {invites.map((p, i) => (
            <li key={p.id} className={styles.invite} data-testid="project-invite">
              <div className={styles.words}>
                <span>{p.owner_first_name ?? 'Someone'} invited you to a home project</span>
                <span className={styles.muted}>{ROLE_LABEL[p.role]}</span>
              </div>
              <div className={styles.answers}>
                <button
                  type="button"
                  className={buttonClass(i === 0 ? 'primary' : 'secondary', 'md')}
                  onClick={() => void answer(p.invite_id!, true)}
                >
                  Accept
                </button>
                <button
                  type="button"
                  className={buttonClass('secondary', 'md')}
                  onClick={() => void answer(p.invite_id!, false)}
                >
                  Decline
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {state.kind === 'ready' && state.data.length === 0 ? (
        <EmptyState
          icon="project"
          title="No projects yet"
          headingLevel={2}
          action={
            start.collections ? (
              <Link href="/collections" className={buttonClass('primary', 'md')}>
                Browse Collections
              </Link>
            ) : start.plan ? (
              <Link href="/studio/plan" className={buttonClass('primary', 'md')}>
                Start a plan
              </Link>
            ) : undefined
          }
        >
          Save a design from Collections or start a plan, and it will have a home here.
        </EmptyState>
      ) : null}
      {first ? (
        <article data-testid="project-lead">
          <Link href={`/projects/${first.id}`} className={`${styles.link} ${styles.lead}`}>
            <ProjectCover project={first} sizes="(min-width: 768px) 60vw, 100vw" priority />
            <span className={styles.words}>
              <span className={`t-title-1 ${styles.name}`}>{first.name}</span>
              <CardLines project={first} card={cards.get(first.id)} />
            </span>
          </Link>
        </article>
      ) : null}
      {more.length ? (
        <section className={styles.section} aria-labelledby="more-title">
          <h2 id="more-title" className="t-title-2">
            More projects
          </h2>
          <ul className={styles.grid} data-testid="project-list">
            {more.map((p) => (
              <li key={p.id} data-testid="project-card">
                <Link href={`/projects/${p.id}`} className={`${styles.link} ${styles.small}`}>
                  <ProjectCover project={p} sizes="(min-width: 768px) 33vw, 50vw" />
                  <span className={styles.words}>
                    <span className={`t-title-3 ${styles.name}`}>{p.name}</span>
                    <CardLines project={p} card={cards.get(p.id)} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </section>
  );
}
