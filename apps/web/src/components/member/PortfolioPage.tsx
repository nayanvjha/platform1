'use client';

import {
  PortfolioConsentWaitingList,
  PortfolioProjectList,
  type PortfolioProjectOwn,
} from '@tatva/contracts';
import { ROOM_LABEL } from '@tatva/core';
import type { IconName } from '@tatva/icons/web';
import { buttonClass, ImageFrame } from '@tatva/ui-web';
import { EmptyState } from '@tatva/ui-web/states/EmptyState';
import { StatusPill, type Tone } from '@tatva/ui-web/ui/Status';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import { signInFor } from '@/lib/member-shell';
import { FinishRegistration } from './FinishRegistration';
import styles from './projects.module.css';

/** The phone's words for each state (P-13 cards), so one project never reads two ways. */
const PILL: Record<string, { tone: Tone; icon: IconName; label: string }> = {
  draft: { tone: 'neutral', icon: 'edit', label: 'Draft' },
  waiting: { tone: 'info', icon: 'status-pending', label: 'Waiting for client' },
  published: { tone: 'success', icon: 'status-success', label: 'Published' },
  not_public: { tone: 'success', icon: 'status-success', label: 'Published (not public yet)' },
  hidden: { tone: 'neutral', icon: 'hide', label: 'Hidden' },
  held_for_review: { tone: 'warning', icon: 'status-pending', label: 'Held for review' },
  removed: { tone: 'danger', icon: 'status-danger', label: 'Removed' },
};
const LINE: Record<string, string> = {
  held_for_review: "Our team is checking a photo in this project. We'll notify you.",
  removed: 'Removed by Tatva.',
  waiting: 'You can publish it once your client agrees.',
};

const stateOf = (p: PortfolioProjectOwn, waiting: boolean) =>
  p.moderation_hidden
    ? 'removed'
    : p.status === 'published' && !p.public
      ? 'not_public'
      : p.status === 'draft' && waiting
        ? 'waiting'
        : p.status;

const photos = (p: PortfolioProjectOwn) =>
  [
    p.image_count === 1 ? '1 photo' : `${p.image_count} photos`,
    p.held_image_count > 0 && `${p.held_image_count} held for review`,
    p.checking_image_count > 0 && `${p.checking_image_count} being checked`,
  ]
    .filter(Boolean)
    .join(' · ');

type State =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'none' }
  | { kind: 'ready'; projects: PortfolioProjectOwn[] };

/**
 * UX-08 FR-1: a professional's Portfolio on the web. Every project they have, in the state it is
 * in; one homeowners can see opens its public page. Reading only: adding and editing are in the
 * app, and the page says so. With `consent` (`portfolio_consent`), a draft whose client has been
 * asked says it waits for them (HZ-04 section 6).
 */
export function PortfolioPage({ consent = false }: { consent?: boolean }) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [waiting, setWaiting] = useState<ReadonlySet<string>>(new Set());
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    void memberFetch('/professionals/me/portfolio-projects', PortfolioProjectList).then((list) => {
      if (!live) return;
      if (list.ok) {
        setState({ kind: 'ready', projects: list.data.data });
        if (!consent || !list.data.data.some((p) => p.status === 'draft')) return;
        // When this cannot be read the draft simply says "Draft".
        void memberFetch('/professionals/me/portfolio-consents', PortfolioConsentWaitingList).then(
          (r) =>
            live && r.ok && setWaiting(new Set(r.data.data.map((w) => w.portfolio_project_id))),
        );
        return;
      }
      if (list.status === 401) return window.location.assign(signInFor('/portfolio'));
      setState({ kind: list.status === 403 || list.status === 404 ? 'none' : 'failed' });
    });
    return () => {
      live = false;
    };
  }, [tick, consent]);

  if (state.kind === 'failed')
    return (
      <EmptyState icon="gallery" title="We couldn't load your portfolio" headingLevel={1}>
        <button
          type="button"
          className={buttonClass('secondary')}
          onClick={() => {
            setState({ kind: 'loading' });
            setTick((t) => t + 1);
          }}
        >
          Try again
        </button>
      </EmptyState>
    );
  return (
    <section className={styles.page} aria-labelledby="portfolio-title">
      <h1 id="portfolio-title" className="t-title-1">
        Portfolio
      </h1>
      {state.kind === 'loading' ? (
        <p role="status" className={styles.muted}>
          Loading your portfolio.
        </p>
      ) : state.kind === 'none' ? (
        <FinishRegistration headingLevel={2}>
          <p className={styles.muted}>A portfolio is not available for this account.</p>
        </FinishRegistration>
      ) : state.projects.length === 0 ? (
        <EmptyState icon="gallery" title="Show your best work">
          Add your first project in the Tatva app. It will show here too.
        </EmptyState>
      ) : (
        <>
          <p className={styles.muted}>Add and edit projects in the Tatva app.</p>
          <ul className={styles.grid} data-testid="portfolio-projects">
            {state.projects.map((p) => (
              <Project key={p.id} project={p} waiting={waiting.has(p.id)} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Project({ project: p, waiting }: { project: PortfolioProjectOwn; waiting: boolean }) {
  const kind = stateOf(p, waiting);
  const meta = [p.room_type && ROOM_LABEL[p.room_type], p.locality?.name, p.year].filter(Boolean);
  const blank = (
    <span className={styles.letter}>{[...p.title.trim()][0]?.toLocaleUpperCase()}</span>
  );
  const body = (
    <>
      {p.cover_image_url ? (
        <ImageFrame
          className={styles.cover}
          src={p.cover_image_url}
          alt=""
          ratio="landscape"
          sizes="(min-width: 768px) 33vw, 50vw"
          missingIcon={blank}
        />
      ) : (
        <span className={styles.blank} aria-hidden="true">
          {blank}
        </span>
      )}
      <span className={styles.words}>
        <span className={`t-title-3 ${styles.name}`}>{p.title}</span>
        {meta.length > 0 ? <span className={styles.muted}>{meta.join(' · ')}</span> : null}
        <span className={styles.muted}>{photos(p)}</span>
        <span className={styles.status}>
          <StatusPill {...PILL[kind]!} />
        </span>
        {LINE[kind] ? <span className={styles.muted}>{LINE[kind]}</span> : null}
      </span>
    </>
  );
  return (
    <li>
      {kind === 'published' ? (
        <Link
          href={`/portfolio/${p.id}`}
          // Following it reads the project; a list must not do that for every card.
          prefetch={false}
          className={`${styles.link} ${styles.small}`}
        >
          {body}
        </Link>
      ) : (
        <div className={styles.small}>{body}</div>
      )}
    </li>
  );
}
