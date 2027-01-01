'use client';

import {
  AI_PICTURE_LEVEL,
  CLIENT_FEATURE,
  HEADER,
  ReceivedRedesign,
  RedesignFromPerson,
  SEND_TO_PEOPLE_COPY,
  SENT_DESIGN_COPY,
  SharedRedesign,
  aiConceptLabelLine,
} from '@tatva/contracts';
import { OutputLevelBadge } from '@tatva/ui-web';
import { HonestyLabel } from '@tatva/ui-web/states/HonestyLabel';
import { useEffect, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import studio from '../plan-studio/studio.module.css';
import { signInHref } from './return-path';
import { ROOM_SHARE_COPY as C } from './share-copy';
import styles from './sharing.module.css';

export type RoomShareSource =
  | { kind: 'token'; token: string }
  | { kind: 'conversation'; conversationId: string; shareId: string }
  /** AI-12 FR-5: sent by someone on the home project. */
  | { kind: 'person'; shareId: string };

type State =
  | { kind: 'loading' }
  | { kind: 'gone' }
  | { kind: 'sign_in' }
  | { kind: 'failed' }
  | { kind: 'ready'; design: SharedRedesign; from: string | null; note: string | null };

/** Read the design again this long before its image links end, so the page never shows a broken image. */
const REFRESH_EARLY_MS = 30_000;

/** AI-12 FR-4: this page shows the style's name. */
const READS_STYLE = { headers: { [HEADER.clientFeatures]: CLIENT_FEATURE.conceptStyle } };

/** One read of the shared design, as a screen state. Every refusal but sign-in is "gone". */
export async function readShare(source: RoomShareSource): Promise<State> {
  const gone = (status: number): State => ({
    kind: status === 0 || status >= 500 ? 'failed' : 'gone',
  });
  if (source.kind === 'token') {
    const r = await memberFetch(
      `/rooms/shared/${encodeURIComponent(source.token)}`,
      SharedRedesign,
      READS_STYLE,
    );
    return r.ok ? { kind: 'ready', design: r.data, from: null, note: null } : gone(r.status);
  }
  if (source.kind === 'person') {
    const r = await memberFetch(
      `/rooms/sent-to-me/${source.shareId}`,
      RedesignFromPerson,
      READS_STYLE,
    );
    if (r.ok) {
      const from = r.data.from_first_name ?? SENT_DESIGN_COPY.someone;
      return { kind: 'ready', design: r.data, from, note: r.data.note };
    }
    return r.status === 401 ? { kind: 'sign_in' } : gone(r.status);
  }
  const r = await memberFetch(
    `/rooms/received/${source.conversationId}/${source.shareId}`,
    ReceivedRedesign,
    READS_STYLE,
  );
  if (r.ok) return { kind: 'ready', design: r.data, from: r.data.homeowner_first_name, note: null };
  return r.status === 401 ? { kind: 'sign_in' } : gone(r.status);
}

/**
 * EC-018 (spec EC-R-11, EC-J-04, 6.11; D-EC-1802, D-EC-1804): one room redesign version someone
 * shared. A link holder needs no sign-in; a professional reading a design sent into their
 * conversation signs in on the web and comes back here. One version, with its "before" photo and
 * the "Made with Tatva AI" label kept. View only: no tools, no prices, no note, no owner name for a link
 * holder. Every failure to open says "This link is private or has expired".
 */
export function RoomShareView({ source }: { source: RoomShareSource }) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  // Bumped to read the design again (a retry, or new image links before the old ones end).
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    void readShare(source).then((next) => {
      if (live) setState(next);
    });
    return () => {
      live = false;
    };
  }, [source, tick]);

  // The image links last ten minutes: read them again shortly before they end.
  const expires = state.kind === 'ready' ? state.design.urls_expire_at : null;
  useEffect(() => {
    if (!expires) return;
    const wait = Math.max(Date.parse(expires) - Date.now() - REFRESH_EARLY_MS, 5_000);
    const t = setTimeout(() => setTick((n) => n + 1), wait);
    return () => clearTimeout(t);
  }, [expires]);

  if (state.kind === 'loading')
    return (
      <p className={studio.muted} role="status">
        {C.loading}
      </p>
    );
  if (state.kind === 'sign_in')
    return (
      <div className={studio.sharedStopped} data-testid="room-share-sign-in">
        <p>{C.sign_in_needed}</p>
        <a
          className={`${studio.btn} ${studio.btnPrimary}`}
          href={signInHref(typeof window === 'undefined' ? '/' : window.location.pathname)}
        >
          {C.sign_in}
        </a>
      </div>
    );
  if (state.kind === 'failed')
    return (
      <div className={studio.sharedStopped}>
        <p role="alert">{C.failed}</p>
        <button type="button" className={studio.btn} onClick={() => setTick((n) => n + 1)}>
          {C.try_again}
        </button>
      </div>
    );
  if (state.kind === 'gone')
    return (
      <div className={studio.sharedStopped} data-testid="room-share-gone">
        <h1 className={studio.h2}>{C.gone}</h1>
        <p className={studio.muted}>{C.gone_help}</p>
      </div>
    );

  const d = state.design;
  return (
    <div className={studio.sharedView} data-testid="room-share-view">
      <p className={studio.sharedBanner} role="note">
        {state.from ? SENT_DESIGN_COPY.from(state.from, d.made_with_ai) : C.banner}
      </p>
      <header className={studio.sharedHead}>
        <h1 className={studio.h2}>{d.project_title}</h1>
        <span className={studio.muted}>{C.version(d.version_number)}</span>
      </header>
      {d.style ? <p data-testid="room-share-style">{C.style(d.style)}</p> : null}
      {state.from && state.note ? (
        <div data-testid="room-share-note">
          <strong>{SEND_TO_PEOPLE_COPY.noteFrom(state.from)}</strong>
          <p style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{state.note}</p>
        </div>
      ) : null}
      <div className={styles.tags}>
        {d.made_with_ai ? <span className={studio.badge}>{C.made_with_ai}</span> : null}
        {d.approved ? <span className={studio.badge}>{C.chosen}</span> : null}
      </div>
      <div className={styles.pair}>
        {d.before_url ? (
          <figure className={styles.figure}>
            {/* Short-lived signed links from Tatva's own storage; next/image cannot cache them. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className={styles.image} src={d.before_url} alt={C.before} />
            <figcaption className={studio.caption}>{C.before}</figcaption>
          </figure>
        ) : null}
        <figure className={styles.figure}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className={styles.image}
            src={d.image_url}
            alt={`${d.project_title}, ${C.version(d.version_number)}${d.made_with_ai ? `, ${C.made_with_ai}` : ''}`}
          />
          <figcaption className={studio.caption}>
            {d.kind === 'original'
              ? C.photo
              : `${C.after}${d.made_with_ai ? `, ${C.made_with_ai}` : ''}`}
          </figcaption>
        </figure>
      </div>
      {d.made_with_ai ? (
        // W1.01: the server's level; a Tatva AI picture is always level 1, so the fallback is 1.
        <OutputLevelBadge
          level={d.output_level ?? 1}
          reason={d.output_level_reason ?? AI_PICTURE_LEVEL.output_level_reason}
        />
      ) : null}
      {d.made_with_ai ? (
        // AI-12: the one label as real text, with the picture's own date.
        <p className={studio.caption} data-testid="room-share-label">
          <HonestyLabel kind="ai_concept" line={aiConceptLabelLine(d.created_at)} />
        </p>
      ) : null}
      {d.made_with_ai ? <p className={studio.caption}>{C.ai_note}</p> : null}
    </div>
  );
}
