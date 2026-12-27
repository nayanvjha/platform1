'use client';

import {
  journeySteps,
  ProjectProgress,
  type JourneyCountKey,
  type JourneyStepKey,
  type ProjectAssetKind,
} from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import styles from './journey.module.css';

/** SMC-26 words (PROPOSED). Each first step opens a tool that already exists. */
export const JOURNEY_WEB = {
  title: 'Your home journey',
  none: 'Nothing yet',
  start: {
    discover: 'Start with ideas',
    create: 'Make a moodboard',
    design: 'Draw a plan',
    specify: 'Find a professional',
    execute: null,
  } satisfies Record<JourneyStepKey, string | null>,
} as const;

const enc = encodeURIComponent;

/** Where a step with nothing in it begins, or null when there is nothing to open. */
function startHref(step: JourneyStepKey, id: string, tools: JourneyTools): string | null {
  switch (step) {
    case 'discover':
      return tools.collections ? '/collections' : tools.ideas ? `/ideas?project=${enc(id)}` : null;
    case 'create':
      return tools.canvas ? `/canvas?project=${enc(id)}` : null;
    case 'design':
      return tools.plan ? '/studio/plan/projects' : null;
    case 'specify':
      return `/professionals?project=${enc(id)}`;
    case 'execute':
      return null;
  }
}

/** The tools this site has on; a first step that needs a missing one is not shown. */
export interface JourneyTools {
  ideas: boolean;
  collections: boolean;
  canvas: boolean;
  plan: boolean;
}

/**
 * SMC-26 (S-17, switch `smc_journey`): the home's five steps with what each one holds, counted by
 * the server from the records. Every count is a link to its list: the assets, jobs and approvals on
 * this page, or the plan. A step with nothing in it offers one way to begin to someone who can edit.
 * No percentage, no "current step" and no price. One read; if it fails the card stays away and the
 * page below, which holds every list, is as it was.
 */
export function JourneyCard({
  id,
  owner,
  canEdit,
  tools,
  onShow,
}: {
  id: string;
  owner: boolean;
  canEdit: boolean;
  tools: JourneyTools;
  /** Filters "Everything in this project" below to one kind, or shows it all. */
  onShow: (kind: ProjectAssetKind | undefined) => void;
}) {
  const [p, setP] = useState<ProjectProgress | null>(null);
  useEffect(() => {
    let live = true;
    void memberFetch(`/home-projects/${id}/progress`, ProjectProgress).then(
      (r) => live && setP(r.ok ? r.data : null),
    );
    return () => {
      live = false;
    };
  }, [id]);
  if (!p) return null;

  const link = (key: JourneyCountKey): { href: string; kind?: ProjectAssetKind | null } => {
    switch (key) {
      case 'designs':
        return { href: '#assets-title', kind: null };
      case 'boards':
        return { href: '#assets-title', kind: 'board' };
      case 'canvases':
        return { href: '#assets-title', kind: 'canvas_document' };
      case 'plans':
        // The plans page lists the owner's own plans; anyone else opens the current one.
        return {
          href:
            p.plan_id && (p.plans === 1 || !owner)
              ? `/studio/plan?plan=${enc(p.plan_id)}`
              : '/studio/plan/projects',
        };
      case 'estimates':
        return { href: p.job_id ? `/projects/${enc(id)}/jobs/${enc(p.job_id)}` : '#jobs-title' };
      case 'quotations':
        return { href: '#jobs-title' };
      case 'approvals':
        return { href: '#approvals-title' };
    }
  };

  return (
    <section className={styles.card} aria-labelledby="journey-title" data-testid="journey">
      <h2 id="journey-title" className="t-title-2">
        {JOURNEY_WEB.title}
      </h2>
      <ol className={styles.steps}>
        {journeySteps(p).map((s) => {
          const start = canEdit ? startHref(s.key, id, tools) : null;
          return (
            <li key={s.key} className={styles.step} data-testid={`journey-${s.key}`}>
              <h3 className={styles.name}>{s.title}</h3>
              {s.counts.map((c) => {
                const to = link(c.key);
                return (
                  <a
                    key={c.key}
                    href={to.href}
                    className={styles.link}
                    onClick={to.kind === undefined ? undefined : () => onShow(to.kind ?? undefined)}
                  >
                    {c.label}
                  </a>
                );
              })}
              {s.counts.length > 0 ? null : start ? (
                <a href={start} className={styles.link}>
                  {JOURNEY_WEB.start[s.key]}
                </a>
              ) : (
                <p className={styles.none}>{JOURNEY_WEB.none}</p>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
