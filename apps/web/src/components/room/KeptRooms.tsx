'use client';

import { HomeRoomList } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import { money } from './room-model';
import styles from './room.module.css';

/** The rooms designed in this project, each opening where it was left. Nothing when none. */
export function KeptRooms({ projectId, fetcher }: { projectId: string; fetcher?: typeof fetch }) {
  const [rooms, setRooms] = useState<HomeRoomList['data']>([]);
  useEffect(() => {
    let live = true;
    void memberFetch(`/home-rooms?project_id=${projectId}`, HomeRoomList, {}, fetcher).then(
      (r) => live && setRooms(r.ok ? r.data.data : []),
    );
    return () => {
      live = false;
    };
  }, [projectId, fetcher]);
  if (!rooms.length) return null;
  return (
    <section className={styles.keptRooms} aria-labelledby="kept-rooms">
      <h2 id="kept-rooms" className="t-title-3">
        Rooms you designed
      </h2>
      <ul>
        {rooms.map((r) => (
          <li key={r.id}>
            <span>
              Bedroom, version {r.version}, {money(r.total_paise)} at example rates
            </span>
            <a className={styles.link} href={`/studio/room?room=${r.id}`}>
              Open the room
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
