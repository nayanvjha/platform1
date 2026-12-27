'use client';

import {
  BrainPanel as Panel,
  EVIDENCE_LABEL,
  PANEL_SECTION_LABEL,
  PANEL_WORDS as W,
  Project,
  type PanelFact,
  type PanelSectionKey,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { ErrorPanel } from '@tatva/ui-web/states/ErrorPanel';
import { useOnline } from '@tatva/ui-web/ui/useOnline';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { WORKSPACE_PATH } from '@/components/ai-workspace/paths';
import { refWebHref } from '@/lib/job-hub';
import { memberFetch } from '@/lib/member-api';
import styles from './quote.module.css';

const SHOWN = 5;

/**
 * INT-07 FR-4 to FR-7 (switch `mvx_brain_panel`): what this project knows, each line with where it
 * comes from and how sure it is. Read only, apart from the owner settling two facts that disagree.
 */
export function BrainPanel({
  projectId,
  thread,
  onFollow,
  onClose,
}: {
  projectId: string;
  /** The conversation pages are on, so "Ask my professional" can open the thread. */
  thread: boolean;
  /** A source link was pressed. */
  onFollow: (href: string) => void;
  onClose: () => void;
}) {
  const base = `/home-projects/${encodeURIComponent(projectId)}/brain-panel`;
  const online = useOnline();
  const [p, setP] = useState<Panel | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [tick, setTick] = useState(0);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  useEffect(() => {
    let live = true;
    void memberFetch(base, Panel).then((r) => {
      if (!live) return;
      setFailed(!r.ok);
      if (r.ok) setP(r.data);
    });
    return () => {
      live = false;
    };
  }, [base, tick]);
  const resolve = async (key: string, keep: 'a' | 'b') => {
    setBusy(true);
    setError(false);
    const r = await memberFetch(`${base}/resolve`, Panel, { method: 'POST', body: { key, keep } });
    setBusy(false);
    if (r.ok) {
      setP(r.data);
      title.current?.focus();
    } else setError(true);
  };
  /** The conversation the job began in; the job's own page when it cannot be opened here. */
  const ask = async (jobId: string) => {
    const job = thread
      ? await memberFetch(`/projects/${encodeURIComponent(jobId)}`, Project)
      : null;
    window.location.assign(
      job?.ok
        ? `/messages/${encodeURIComponent(job.data.conversation_id)}`
        : `/projects/${encodeURIComponent(projectId)}/jobs/${encodeURIComponent(jobId)}`,
    );
  };
  const empty = p?.sections.every((s) => s.items.length === 0) === true;
  return (
    <aside className={styles.panel} aria-labelledby="brain-title" data-testid="brain-panel">
      <div className={styles.row}>
        <h2 id="brain-title" ref={title} tabIndex={-1} className="t-title-2">
          {W.title}
        </h2>
        <button type="button" className={buttonClass('tertiary')} onClick={onClose}>
          Close
        </button>
      </div>
      {!p ? (
        failed ? (
          <ErrorPanel onRetry={() => setTick((n) => n + 1)} />
        ) : (
          <p role="status" className={styles.muted}>
            Loading
          </p>
        )
      ) : (
        <>
          <p className={styles.small}>
            {W.asOf(
              new Date(p.generated_at).toLocaleTimeString('en-IN', {
                hour: 'numeric',
                minute: '2-digit',
                timeZone: 'Asia/Kolkata',
              }),
            )}
          </p>
          {p.audience === 'professional' ? (
            <p className={styles.muted}>{W.professionalNote}</p>
          ) : null}
          {p.conflicts.map((c) => (
            <section key={c.key} className={styles.conflict} data-testid="panel-conflict">
              <strong>{W.conflict}</strong>
              <h3 className="t-title-3">{c.title}</h3>
              <div className={styles.pair}>
                <Fact fact={c.a} projectId={projectId} onFollow={onFollow} link={false} />
                <Fact fact={c.b} projectId={projectId} onFollow={onFollow} />
              </div>
              {online ? null : <p className={styles.muted}>{W.offline}</p>}
              {p.can_resolve ? (
                <div className={styles.actions}>
                  {(['a', 'b'] as const).map((keep) => (
                    <button
                      key={keep}
                      type="button"
                      className={buttonClass('secondary')}
                      disabled={busy || !online}
                      onClick={() => void resolve(c.key, keep)}
                    >
                      {keep === 'a' ? W.keepA : W.keepB}
                    </button>
                  ))}
                  <button
                    type="button"
                    className={buttonClass('tertiary')}
                    onClick={() => void ask(c.job_id)}
                  >
                    {W.ask}
                  </button>
                </div>
              ) : null}
            </section>
          ))}
          {error ? <p role="alert">{W.failed}</p> : null}
          {empty ? (
            <p>{W.empty}</p>
          ) : (
            p.sections.map((s) => (
              <Section
                key={s.key}
                name={s.key}
                items={s.items}
                projectId={projectId}
                onFollow={onFollow}
              />
            ))
          )}
          {p.remembered && p.remembered.count > 0 ? (
            <p>
              {/* FR-4: opens the designs, where each line is read and removed. */}
              <Link
                href={WORKSPACE_PATH}
                className={styles.source}
                onClick={() => onFollow(WORKSPACE_PATH)}
              >
                {W.remembers(p.remembered.count)}
              </Link>
            </p>
          ) : null}
        </>
      )}
    </aside>
  );
}

function Section({
  name,
  items,
  projectId,
  onFollow,
}: {
  name: PanelSectionKey;
  items: readonly PanelFact[];
  projectId: string;
  onFollow: (href: string) => void;
}) {
  const [all, setAll] = useState(false);
  const word = all ? W.showLess : W.showAll(items.length);
  return (
    <section className={styles.tight} data-testid={`panel-${name}`}>
      <h3 className="t-title-3">{PANEL_SECTION_LABEL[name]}</h3>
      {items.length === 0 ? <p className={styles.muted}>{W.none}</p> : null}
      {(all ? items : items.slice(0, SHOWN)).map((f) => (
        <Fact key={f.key} fact={f} projectId={projectId} onFollow={onFollow} />
      ))}
      {items.length > SHOWN ? (
        <button
          type="button"
          className={buttonClass('tertiary')}
          aria-expanded={all}
          aria-label={`${word}: ${PANEL_SECTION_LABEL[name]}`}
          onClick={() => setAll(!all)}
        >
          {word}
        </button>
      ) : null}
    </section>
  );
}

function Fact({
  fact,
  projectId,
  onFollow,
  link = true,
}: {
  fact: PanelFact;
  projectId: string;
  onFollow: (href: string) => void;
  link?: boolean;
}) {
  const href = link && fact.source.ref ? refWebHref(fact.source.ref, projectId) : null;
  return (
    <div className={styles.fact}>
      <span>{fact.text}</span>
      {fact.detail ? <span className={styles.small}>{fact.detail}</span> : null}
      <span className={styles.marks}>
        {href ? (
          <Link
            href={href}
            className={styles.source}
            onClick={() => onFollow(href)}
            aria-label={W.openSource(fact.source.label, fact.text)}
          >
            {fact.source.label}
          </Link>
        ) : (
          <span className={styles.small}>{fact.source.label}</span>
        )}
        <span className={styles.evidence}>{EVIDENCE_LABEL[fact.evidence]}</span>
      </span>
    </div>
  );
}
