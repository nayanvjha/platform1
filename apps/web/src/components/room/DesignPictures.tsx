'use client';

import {
  ROOM_PICTURE_LABEL,
  ROOM_VISUAL_SIZE,
  RoomPictureState,
  type RoomPicturedDesign,
} from '@tatva/contracts';
import { bedroom } from '@tatva/core';
import { HonestyLabel } from '@tatva/ui-web/states/HonestyLabel';
import { useCallback, useEffect, useRef, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import type { Version } from '../room-view/types';
import { AgreeToAi } from './LiveLine';
import styles from './room.module.css';

const P = bedroom.PICTURES;
const EVERY_MS = 4_000;

/**
 * The realistic pictures of this version of the room, each of one design the person chose. One is
 * made only on a press, and the server keeps the limits.
 */
export function useDesignPictures(
  { scene, options: { finish } }: Pick<Version, 'scene' | 'options'>,
  on: boolean,
  fetcher?: typeof fetch,
) {
  const [now, setNow] = useState<RoomPictureState | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  /** What was asked for and is not answered yet, or waits for a yes to Tatva AI. */
  const [wanted, setWanted] = useState<RoomPicturedDesign | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const here = useRef(true);
  const ask = useCallback(
    async (design?: RoomPicturedDesign) => {
      const body = { scene, finish, ...(design && { design }), make: Boolean(design) };
      const r = await memberFetch('/room/picture', RoomPictureState, { method: 'POST', body }, fetcher); // prettier-ignore
      if (!here.current) return null;
      if (r.ok) setNow(r.data);
      // A look at how far it is that got no answer is simply repeated.
      if (!design) return null;
      setAsking(null);
      setWhy(r.ok ? null : r.code);
      return r.ok ? null : r.code;
    },
    [scene, finish, fetcher],
  );
  useEffect(() => {
    here.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (on) void ask();
    return () => {
      here.current = false;
    };
  }, [on, ask]);
  const making = now?.designs.some((d) => d.state === 'making') ?? false;
  useEffect(() => {
    if (!making) return;
    const t = setInterval(() => void ask(), EVERY_MS);
    return () => clearInterval(t);
  }, [making, ask]);
  const make = (design: RoomPicturedDesign) => {
    setWanted(design);
    setWhy(null);
    setAsking(design.title);
    // Somebody took the last place meanwhile: the page then says so from what is left.
    void ask(design).then((code) => (code === 'AI_LIMIT_REACHED' ? ask() : null));
  };
  return {
    now,
    why,
    asking,
    make,
    open: now !== null && now.state !== 'closed',
    stopped: making || asking !== null || now?.left === 0 || (now?.full ?? false),
    agreed: () => wanted && make(wanted),
    notNow: () => setWhy(null),
  };
}

const WHY: Record<string, string> = { NETWORK: P.offline, AI_RUN_IN_PROGRESS: P.waiting };

/** The pictures made so far, the one being made, and what stands in the way of another. */
export function DesignPictures({
  of: { now, why, open, agreed, notNow },
  fetcher,
}: {
  of: ReturnType<typeof useDesignPictures>;
  fetcher?: typeof fetch | undefined;
}) {
  const shown = useRef<HTMLDivElement>(null);
  const making = now?.designs.find((d) => d.state === 'making')?.title;
  // The button is beside a design further down, so the answer is brought into view.
  useEffect(() => {
    if (why || making) shown.current?.scrollIntoView?.({ block: 'nearest' });
  }, [why, making]);
  if (!now || !open) return null;
  const limit = now.full ? P.full : now.left === 0 ? P.none : null;
  return (
    <div ref={shown} className={styles.pictures}>
      {why === 'AI_CONSENT_REQUIRED' ? (
        <AgreeToAi sent={P.sent} fetcher={fetcher} onAgreed={agreed} onNotNow={notNow} />
      ) : why && why !== 'AI_LIMIT_REACHED' ? (
        <p role="alert">{WHY[why] ?? P.away}</p>
      ) : null}
      {now.designs.length ? <h3>{P.title}</h3> : null}
      <div role="status">{making ? <p>{P.making(making)}</p> : null}</div>
      {now.designs.map((d, i) =>
        d.state === 'ready' && d.file_id ? (
          <figure key={d.file_id} className={styles.picture}>
            {/* A private file through the person's own session (no image optimiser). */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/api/v1/files/${encodeURIComponent(d.file_id)}?variant=display`}
              alt={P.alt(d.title)}
              width={ROOM_VISUAL_SIZE.width_px}
              height={ROOM_VISUAL_SIZE.height_px}
            />
            <figcaption>
              <strong>{d.title}</strong>
              <HonestyLabel kind="ai_concept" line={ROOM_PICTURE_LABEL} />
              {d.added.length ? (
                <p className={styles.quiet}>
                  {d.note} {d.added.join(', ')}.
                </p>
              ) : null}
            </figcaption>
          </figure>
        ) : d.state === 'failed' ? (
          <p key={`${d.title}-${i}`}>{P.failed(d.title)}</p>
        ) : null,
      )}
      <p className={styles.quiet}>
        {P.about} {limit ?? (now.left === null ? null : P.left(now.left))}
      </p>
    </div>
  );
}
