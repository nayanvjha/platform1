'use client';

import {
  type PortfolioConsentDetail,
  type PortfolioConsentSummary,
  portfolioJobFactsLine,
} from '@tatva/contracts';
import { ROOM_LABEL } from '@tatva/core';
import { useCallback, useEffect, useState } from 'react';
import styles from '../plan-studio/studio.module.css';
import mine from './portfolio-import.module.css';
import { requestsApi } from './portfolio-import-client';
import { REQUESTS_COPY, shortDay } from './portfolio-import-copy';

/**
 * HZ-04 (web): the homeowner's "Portfolio requests": a professional asks to show a project made from
 * the homeowner's job. They read exactly the photos and words, then agree, decline, or later withdraw
 * (which hides it). The agreement text and its version come from the server; nothing legal is written
 * here. Behind `portfolio_consent` (counsel's wording is pending, so it stays off for customers).
 * TODO(UX-03): replace the plain states with the shared states kit.
 */
export function RequestsPage() {
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <main className={styles.accountPage} data-testid="portfolio-requests">
      <h1 className={styles.display}>{REQUESTS_COPY.title}</h1>
      <p className={styles.muted}>{REQUESTS_COPY.intro}</p>
      {openId ? <Detail id={openId} onBack={() => setOpenId(null)} /> : <List onOpen={setOpenId} />}
    </main>
  );
}

function List({ onOpen }: { onOpen: (id: string) => void }) {
  const [state, setState] = useState<
    'loading' | 'failed' | 'off' | 'signedout' | PortfolioConsentSummary[]
  >('loading');
  const load = useCallback(async () => {
    setState('loading');
    const r = await requestsApi.list();
    if (r.ok) setState(r.data.data);
    else if (r.status === 404) setState('off');
    else if (r.status === 401) setState('signedout');
    else setState('failed');
  }, []);
  useEffect(() => {
    // load() changes state only after its first await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (state === 'loading') return <p className={styles.muted}>Loading</p>;
  if (state === 'off')
    return <p data-testid="requests-unavailable">{REQUESTS_COPY.notAvailable}</p>;
  if (state === 'signedout')
    return (
      <p>
        {REQUESTS_COPY.signIn} <a href="/sign-in?next=/account/portfolio-requests">Sign in</a>
      </p>
    );
  if (state === 'failed')
    return (
      <div role="alert">
        <p className={styles.error}>{REQUESTS_COPY.failed}</p>
        <button type="button" className={styles.btn} onClick={() => void load()}>
          Try again
        </button>
      </div>
    );
  if (state.length === 0)
    return (
      <div data-testid="requests-empty">
        <h2>{REQUESTS_COPY.empty}</h2>
        <p className={styles.muted}>{REQUESTS_COPY.emptyBody}</p>
      </div>
    );
  return (
    <ul className={styles.list} aria-label="Portfolio requests">
      {state.map((r) => (
        <li key={r.id}>
          <button
            type="button"
            className={mine.jobBtn}
            data-testid={`request-${r.id}`}
            onClick={() => onOpen(r.id)}
          >
            <strong>{r.title ?? 'A project that was removed'}</strong>
            <span className={styles.muted}>
              {[r.professional_name, REQUESTS_COPY.status[r.status], shortDay(r.requested_at)]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Detail({ id, onBack }: { id: string; onBack: () => void }) {
  const [d, setD] = useState<PortfolioConsentDetail | null | 'failed'>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void requestsApi.get(id).then((r) => {
      if (live) setD(r.ok ? r.data : 'failed');
    });
    return () => {
      live = false;
    };
  }, [id]);

  if (d === null) return <p className={styles.muted}>Loading</p>;
  if (d === 'failed')
    return (
      <div role="alert">
        <p className={styles.error}>{REQUESTS_COPY.failed}</p>
        <button type="button" className={styles.btn} onClick={onBack}>
          Back
        </button>
      </div>
    );

  async function decide(decision: 'grant' | 'decline' | 'withdraw') {
    if (d === null || d === 'failed') return;
    setBusy(true);
    setError(null);
    const r = await requestsApi.decide(id, { decision, wording_version: d.agreement.version });
    setBusy(false);
    if (r.ok) {
      setD(r.data);
      return;
    }
    const rule = r.details.rule;
    setError(
      (typeof rule === 'string' ? REQUESTS_COPY.refused[rule] : undefined) ??
        "That didn't work. Try again.",
    );
    const fresh = await requestsApi.get(id);
    if (fresh.ok) setD(fresh.data);
  }

  const c = d.content;
  // Everything the agreement covers is read here: room, place, year, job facts, words, captions.
  const place = c
    ? [c.room_type ? ROOM_LABEL[c.room_type] : null, c.locality, c.year].filter((x) => x != null)
    : [];
  return (
    <section aria-labelledby="request-h" data-testid="request-detail">
      <button type="button" className={styles.btnGhost} onClick={onBack}>
        Back
      </button>
      <h2 id="request-h">{c?.title ?? 'This project changed'}</h2>
      <p className={styles.muted}>
        {d.professional_name} · {REQUESTS_COPY.status[d.status]}
      </p>
      {c ? (
        <>
          {place.length > 0 ? <p>{place.join(', ')}</p> : null}
          {portfolioJobFactsLine(c) ? <p>{portfolioJobFactsLine(c)}</p> : null}
          {c.description ? <p>{c.description}</p> : null}
          {c.ai_edited ? <p className={styles.muted}>{REQUESTS_COPY.digital}</p> : null}
          <ul className={mine.grid} aria-label="Photos of this project">
            {c.images.map((im, i) => (
              <li key={im.id}>
                {im.thumb_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={im.thumb_url}
                    alt={im.caption ?? REQUESTS_COPY.photoLabel(i + 1, c.images.length)}
                    width={240}
                    height={240}
                    style={{ width: '100%', height: 'auto', display: 'block' }}
                  />
                ) : null}
                {im.caption ? <span className={styles.caption}>{im.caption}</span> : null}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p>{REQUESTS_COPY.cannotAnswer}</p>
      )}
      <h3>{REQUESTS_COPY.agreementTitle}</h3>
      <p className={mine.agreement} data-testid="request-agreement">
        {d.agreement.text}
      </p>
      <div className={styles.row}>
        {d.can.grant ? (
          <button
            type="button"
            className={styles.btnPrimary}
            disabled={busy}
            onClick={() => void decide('grant')}
            data-testid="request-grant"
          >
            {REQUESTS_COPY.agree}
          </button>
        ) : null}
        {d.can.decline ? (
          <button
            type="button"
            className={styles.btn}
            disabled={busy}
            onClick={() => void decide('decline')}
            data-testid="request-decline"
          >
            {REQUESTS_COPY.decline}
          </button>
        ) : null}
        {d.can.withdraw ? (
          <button
            type="button"
            className={styles.btn}
            disabled={busy}
            onClick={() => void decide('withdraw')}
            data-testid="request-withdraw"
          >
            {REQUESTS_COPY.withdraw}
          </button>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
    </section>
  );
}
