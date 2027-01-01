'use client';

import { PlanDetail, PlanList } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { csrfToken, memberFetch } from '@/lib/member-api';
import { roomsIn, type FoundRoom } from './openings';
import styles from './room.module.css';

const SHOWN = 6;

/**
 * Start from a room this member measured or from a plan Tatva read. Both
 * are ordinary plans, so their list is asked for. Nothing for a guest, or when there are none.
 */
export function MyRooms({
  busy,
  onUse,
  fetcher,
}: {
  busy: boolean;
  onUse: (room: FoundRoom, plan: string) => void;
  fetcher?: typeof fetch;
}) {
  const [plans, setPlans] = useState<PlanList['items']>([]);
  const [open, setOpen] = useState<{ id: string; title: string; rooms: FoundRoom[] } | null>(null);
  const [getting, setGetting] = useState<string | null>(null);
  const [says, setSays] = useState('');
  useEffect(() => {
    // Set with the session cookie: without it nobody is signed in and there is nothing to ask.
    if (!csrfToken()) return;
    let live = true;
    void memberFetch('/plans', PlanList, {}, fetcher).then(
      (r) => live && setPlans(r.ok ? r.data.items : []),
    );
    return () => {
      live = false;
    };
  }, [fetcher]);
  if (!plans.length) return null;

  const get = async ({ id, title }: { id: string; title: string }) => {
    setGetting(id);
    setOpen(null);
    setSays('');
    const r = await memberFetch(`/plans/${id}`, PlanDetail, {}, fetcher);
    setGetting(null);
    if (!r.ok) return setSays('That plan could not be opened just now. Try again in a moment.');
    const rooms = roomsIn(r.data.scene);
    if (rooms.length === 1) return onUse(rooms[0]!, title);
    if (rooms.length) return setOpen({ id, title, rooms });
    setSays('That plan has no room with four straight walls, so it cannot be used here yet.');
  };
  return (
    <section>
      <h2 id="room-mine">Use my measured room or plan</h2>
      <div className={styles.chips} role="group" aria-labelledby="room-mine">
        {plans.slice(0, SHOWN).map((p) => (
          <button
            key={p.id}
            type="button"
            className={styles.chip}
            aria-expanded={open?.id === p.id}
            disabled={busy || getting !== null}
            onClick={() => void get(p)}
          >
            {p.title}
          </button>
        ))}
      </div>
      {plans.length > SHOWN ? (
        <p className={styles.quiet}>Your {SHOWN} newest plans are shown.</p>
      ) : null}
      {open ? (
        <div className={styles.chips} role="group" aria-label={`Rooms in ${open.title}`}>
          {open.rooms.map((x) => (
            <button
              key={x.id}
              type="button"
              className={styles.chip}
              onClick={() => onUse(x, open.title)}
            >
              {x.name}
            </button>
          ))}
        </div>
      ) : null}
      <p role="status" className={styles.quiet}>
        {getting ? 'Opening your plan' : says}
      </p>
    </section>
  );
}
