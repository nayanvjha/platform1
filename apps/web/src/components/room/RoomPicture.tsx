'use client';

import { ROOM_PICTURE_LABEL, ROOM_VISUAL_SIZE, RoomPictureState } from '@tatva/contracts';
import { bedroom } from '@tatva/core';
import { HonestyLabel } from '@tatva/ui-web/states/HonestyLabel';
import { Button } from '@tatva/ui-web/ui/Button';
import { useCallback, useEffect, useRef, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import type { Version } from '../room-view/types';
import { AgreeToAi } from './LiveLine';
import styles from './room.module.css';

const EVERY_MS = 4_000;
const WHY: Record<string, string> = {
  AI_LIMIT_REACHED: 'You have used your Tatva AI pictures for now.',
  AI_RUN_IN_PROGRESS: 'Tatva AI is still making another picture for you. Wait for that one first.',
  NETWORK: 'You seem to be offline.',
  UNAUTHENTICATED: 'Sign in again to see pictures of your room.',
};

/**
 * One realistic picture of this version of the room, made only when the person asks. It is for the
 * look: what it shows that is in neither the plan nor the price is named under it.
 */
export function RoomPicture({
  version,
  fetcher,
}: {
  version: Pick<Version, 'n' | 'scene' | 'options'>;
  fetcher?: typeof fetch | undefined;
}) {
  const [now, setNow] = useState<RoomPictureState | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const here = useRef(true);
  const { scene } = version;
  const { finish } = version.options;
  const ask = useCallback(
    async (make: boolean) => {
      const r = await memberFetch(
        '/room/picture',
        RoomPictureState,
        { method: 'POST', body: { scene, finish, make } },
        fetcher,
      );
      if (!here.current) return;
      setAsking(false);
      setWhy(r.ok ? null : r.code);
      if (r.ok) setNow(r.data);
    },
    [scene, finish, fetcher],
  );
  useEffect(() => {
    here.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void ask(false);
    return () => {
      here.current = false;
    };
  }, [ask]);
  const make = () => {
    setAsking(true);
    void ask(true);
  };
  const making = now?.state === 'making';
  useEffect(() => {
    if (!making) return;
    const t = setInterval(() => void ask(false), EVERY_MS);
    return () => clearInterval(t);
  }, [making, ask]);

  if (why === 'AI_CONSENT_REQUIRED')
    return (
      <AgreeToAi
        sent="a drawing of this room and its furniture, without your name."
        fetcher={fetcher}
        onAgreed={make}
        onNotNow={() => setWhy(null)}
      />
    );
  // While one is being made, a question that got no answer is simply asked again.
  if (why && !making)
    return (
      <div className={styles.look} role="alert">
        <p>{WHY[why] ?? 'Tatva AI could not do this just now.'}</p>
        <Button variant="tertiary" size="sm" onClick={() => void ask(false)}>
          Try again
        </Button>
      </div>
    );
  if (!now)
    return (
      <p className={styles.quiet} role="status">
        Looking for your picture
      </p>
    );
  if (now.state === 'closed')
    return (
      <p>Pictures of your own room are open to a few people first. The 3D view shows it now.</p>
    );
  if (making)
    return (
      <p role="status">
        Tatva AI is making the picture. It takes about a minute, and you can go on with your room.
      </p>
    );
  if (now.state === 'ready' && now.file_id)
    return (
      <figure className={styles.picture}>
        {/* A private file through the person's own session (no image optimiser). */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`/api/v1/files/${encodeURIComponent(now.file_id)}?variant=display`}
          alt={`Tatva AI picture of your room, version ${version.n}`}
          width={ROOM_VISUAL_SIZE.width_px}
          height={ROOM_VISUAL_SIZE.height_px}
        />
        <figcaption>
          <HonestyLabel kind="ai_concept" line={ROOM_PICTURE_LABEL} />
          {now.added.length ? (
            <p className={styles.quiet}>
              {now.note} {now.added.join(', ')}.
            </p>
          ) : null}
        </figcaption>
      </figure>
    );
  return (
    <div className={styles.make}>
      {now.state === 'failed' ? <p role="alert">The picture could not be made.</p> : null}
      <p>
        See this room furnished, in a realistic picture. It is for the look only: your plan keeps
        the sizes and the price.
      </p>
      <Button
        variant="secondary"
        disabled={now.left === 0 || now.full}
        loading={asking}
        loadingLabel="Asking"
        onClick={make}
      >
        {now.state === 'failed' ? 'Try again' : 'Make the picture'}
      </Button>
      {now.left !== null ? (
        <p className={styles.quiet}>
          {now.full
            ? bedroom.PICTURES.full
            : now.left === 0
              ? WHY.AI_LIMIT_REACHED
              : `${now.left} ${now.left === 1 ? 'picture' : 'pictures'} left for now.`}
        </p>
      ) : null}
    </div>
  );
}
