'use client';

import { ROOM_IDEAS_LINE, RoomIdeas as Ideas, type RoomIdea } from '@tatva/contracts';
import { bedroom } from '@tatva/core';
import { HonestyLabel } from '@tatva/ui-web/states/HonestyLabel';
import { Button } from '@tatva/ui-web/ui/Button';
import { useCallback, useEffect, useRef, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import type { Project, Version } from '../room-view/types';
import type { useDesignPictures } from './DesignPictures';
import { AgreeToAi } from './LiveLine';
import styles from './designs.module.css';
import room from './room.module.css';

const I = bedroom.IDEAS;
type Asked = ReturnType<typeof bedroom.ideasAsk<Version['scene']>>;
interface Seen {
  asked: Asked;
  got: Ideas;
}
/** What was last written for a room: another tab and back does not pay for it again. */
const seen = new Map<string, Seen>();

/** The ideas of this version of the room. They are written only on a press. */
export function useRoomIdeas(
  key: string,
  facts: Project['facts'],
  v: Pick<Version, 'scene' | 'options' | 'estimate'>,
  fetcher?: typeof fetch,
) {
  const [now, setNow] = useState<Seen | null>(seen.get(key) ?? null);
  const [busy, setBusy] = useState(false);
  /** The words of an ask that got no ideas, and why. */
  const [problem, setProblem] = useState<{ typed: string; why: string } | null>(null);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const ask = useCallback(
    async (typed: string) => {
      setBusy(true);
      setProblem(null);
      const asked = bedroom.ideasAsk(facts, v, typed);
      const r = await memberFetch('/room/ideas', Ideas, { method: 'POST', body: asked }, fetcher);
      if (r.ok && r.data.state === 'ready') seen.set(key, { asked, got: r.data });
      if (!here.current) return;
      setBusy(false);
      if (r.ok && r.data.state === 'ready') return setNow({ asked, got: r.data });
      setProblem({ typed, why: r.ok ? r.data.state : r.code });
    },
    [key, facts, v, fetcher],
  );
  return { now, busy, problem, ask, notNow: () => setProblem(null) };
}

const WHY: Record<string, string> = {
  limit: I.limit,
  closed: I.closed,
  NETWORK: bedroom.DESIGNS.offline,
  RATE_LIMITED: bedroom.DESIGNS.busy,
};
const PARTS = ['why', 'colours', 'things', 'care'] as const;

/** Three ideas that Tatva AI wrote, each with a way to a realistic picture of it. */
export function RoomIdeas({
  of: { now, busy, problem, ask, notNow },
  pictures,
  fetcher,
}: {
  of: ReturnType<typeof useRoomIdeas>;
  pictures: ReturnType<typeof useDesignPictures>;
  fetcher?: typeof fetch | undefined;
}) {
  const id = now?.got.id;
  const makeIt = (idea: RoomIdea) =>
    now && id && pictures.make(bedroom.picturedIdea(now.asked, id, idea));
  return (
    <>
      {problem?.why === 'consent' ? (
        <AgreeToAi
          sent={I.sent}
          fetcher={fetcher}
          onAgreed={() => void ask(problem.typed)}
          onNotNow={notNow}
        />
      ) : problem ? (
        <div role="alert" className={room.look}>
          <p>{WHY[problem.why] ?? I.away}</p>
          {problem.why === 'closed' ? null : (
            <Button variant="tertiary" size="sm" onClick={() => void ask(problem.typed)}>
              {bedroom.DESIGNS.again}
            </Button>
          )}
        </div>
      ) : null}
      {now ? (
        <>
          <HonestyLabel kind="ai_concept" line={ROOM_IDEAS_LINE} />
          <ul className={styles.cards} aria-busy={busy}>
            {now.got.ideas.map((d) => (
              <li key={d.title} className={styles.idea}>
                <div className={styles.words}>
                  <h3>{d.title}</h3>
                  <dl>
                    <div>
                      <dt>{I.leads}</dt>
                      <dd>{bedroom.sentence(d.leads)}</dd>
                    </div>
                    {PARTS.map((part) =>
                      d[part].length ? (
                        <div key={part}>
                          <dt>{I[part]}</dt>
                          <dd>{d[part].map(bedroom.sentence).join(' ')}</dd>
                        </div>
                      ) : null,
                    )}
                  </dl>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy || pictures.stopped}
                    loading={pictures.asking === d.title}
                    loadingLabel={bedroom.PICTURES.asking}
                    aria-label={`${bedroom.PICTURES.make}: ${d.title}`}
                    onClick={() => makeIt(d)}
                  >
                    {bedroom.PICTURES.make}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : busy || problem ? null : (
        <p>{I.start}</p>
      )}
    </>
  );
}
