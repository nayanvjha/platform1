'use client';

import { buttonClass } from '@tatva/ui-web';
import Link from 'next/link';
import { useCallback, useMemo } from 'react';
import { dayText } from '@/lib/job-estimate';
import { money } from '../../../room/room-model';
import styles from '../../quote.module.css';
import { FIRM_PATHS } from '../firm-client';
import { useFirmRead } from '../use-firm-read';
import { roomsApi } from './rooms-api';

/** The rooms of a job, on the job's page. */
export function JobRooms({
  firmId,
  jobId,
  writes,
}: {
  firmId: string;
  jobId: string;
  writes: boolean;
}) {
  const api = useMemo(() => roomsApi(firmId, jobId), [firmId, jobId]);
  const { data, wait } = useFirmRead(useCallback(() => api.list(), [api]));
  return (
    <section className={styles.tight} aria-labelledby="rooms-title">
      <h2 id="rooms-title" className="t-title-2">
        Rooms
      </h2>
      {data === null ? (
        wait
      ) : data.data.length === 0 ? (
        <p className={styles.muted}>No rooms yet.</p>
      ) : null}
      <ul className={styles.rows} data-testid="job-rooms">
        {data?.data.map((r) => (
          <li key={r.id} className={styles.row}>
            <span className={styles.tight}>
              <Link href={FIRM_PATHS.room(firmId, jobId, r.id)} className={styles.source}>
                {r.title}
              </Link>
              <span className={styles.small}>
                {r.versions === 0
                  ? 'Brief only'
                  : r.versions === 1
                    ? '1 version'
                    : `${r.versions} versions`}
                , {dayText(r.saved_at)}
              </span>
            </span>
            {r.total_paise === null ? null : (
              <span>
                {money(r.total_paise)}
                {r.rates ? '' : ' at example rates'}
              </span>
            )}
          </li>
        ))}
      </ul>
      {writes ? (
        <div>
          <Link
            href={FIRM_PATHS.newRoom(firmId, jobId)}
            className={buttonClass(data?.data.length === 0 ? 'primary' : 'secondary')}
          >
            Start a room from their message
          </Link>
        </div>
      ) : null}
    </section>
  );
}
