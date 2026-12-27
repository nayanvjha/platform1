'use client';

import { SharedRooms } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import styles from './room.module.css';

/** In the thread, that a room was sent and is still shared. Nothing when none was sent. */
export function SentRoom({
  conversationId,
  fetcher,
}: {
  conversationId: string;
  fetcher?: typeof fetch;
}) {
  const [rooms, setRooms] = useState<SharedRooms['data']>([]);
  useEffect(() => {
    let live = true;
    void memberFetch(`/conversations/${conversationId}/rooms`, SharedRooms, {}, fetcher).then(
      (r) => live && setRooms(r.ok ? r.data.data : []),
    );
    return () => {
      live = false;
    };
  }, [conversationId, fetcher]);
  if (!rooms.length) return null;
  const now = rooms.find((r) => r.content);
  return (
    <p>
      {now ? (
        <a className={styles.link} href={`/messages/${conversationId}/room`}>
          Open the designed room, version {now.content!.version}
        </a>
      ) : (
        'The room sent here was taken back.'
      )}
    </p>
  );
}
