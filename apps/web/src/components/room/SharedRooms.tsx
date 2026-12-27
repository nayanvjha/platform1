'use client';

import { SharedRooms as Rooms } from '@tatva/contracts';
import { Button } from '@tatva/ui-web/ui/Button';
import { useCallback, useEffect, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import { SharedRoomView } from './SharedRoomView';
import room from './room.module.css';
import styles from './send.module.css';

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });

/** The rooms sent in one conversation, for either side. A room taken back shows no content. */
export function SharedRooms({
  conversationId,
  fetcher,
}: {
  conversationId: string;
  fetcher?: typeof fetch;
}) {
  const [rooms, setRooms] = useState<Rooms['data'] | 'reading' | 'gone' | 'failed'>('reading');
  const [stuck, setStuck] = useState(false);
  const read = useCallback(async () => {
    const r = await memberFetch(`/conversations/${conversationId}/rooms`, Rooms, {}, fetcher);
    setRooms(r.ok ? r.data.data : r.status === 404 ? 'gone' : 'failed');
  }, [conversationId, fetcher]);
  // Read from the server when the page opens; the answer sets the state.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => void read(), [read]);

  const takeBack = async (id: string) => {
    const r = await memberFetch(`/room-shares/${id}/withdraw`, null, { method: 'POST' }, fetcher);
    setStuck(!r.ok);
    if (r.ok) await read();
  };
  const back = (
    <a className={room.link} href={`/messages/${conversationId}`}>
      Back to the conversation
    </a>
  );
  return (
    <div className={styles.page}>
      <header>
        <h1>The room in this conversation</h1>
        {back}
      </header>
      {rooms === 'reading' ? <p role="status">Opening the room</p> : null}
      {rooms === 'gone' ? <p>This conversation is not available.</p> : null}
      {rooms === 'failed' ? (
        <p role="alert">
          The room could not be opened.{' '}
          <button type="button" className={room.link} onClick={() => void read()}>
            Try again
          </button>
        </p>
      ) : null}
      {Array.isArray(rooms) && !rooms.length ? <p>No room was sent here.</p> : null}
      {Array.isArray(rooms)
        ? rooms.map((s) =>
            s.content ? (
              <section key={s.id} aria-label={`Room sent on ${day(s.shared_at)}`}>
                <p className={room.quiet}>
                  Sent on {day(s.shared_at)}. A designed plan, not a measured site: check every size
                  before you make anything.
                </p>
                <SharedRoomView content={s.content} />
                {s.mine ? (
                  <div className={styles.row}>
                    <Button variant="secondary" onClick={() => void takeBack(s.id)}>
                      Take it back
                    </Button>
                  </div>
                ) : null}
              </section>
            ) : (
              <p key={s.id} className={styles.taken}>
                A room sent on {day(s.shared_at)} was taken back on {day(s.withdrawn_at!)}. It can
                no longer be seen here.
              </p>
            ),
          )
        : null}
      {stuck ? (
        <p className={room.look} role="alert">
          It could not be taken back just now, so they can still see it. Try again.
        </p>
      ) : null}
    </div>
  );
}
