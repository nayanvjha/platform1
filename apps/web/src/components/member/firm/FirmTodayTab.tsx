'use client';

import {
  firmRoleCan,
  type Firm,
  type FirmToday,
  type FirmTodayItem,
  type FirmTodayKind,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import Link from 'next/link';
import { useCallback } from 'react';
import { dayText } from '@/lib/job-estimate';
import type { MemberResult } from '@/lib/member-api';
import styles from '../quote.module.css';
import { FIRM_PATHS, firmClient } from './firm-client';
import { useFirmRead } from './use-firm-read';

/** What waits, and the one thing to do about it. `tab` is the part of the room it opens on. */
const WORDS: Record<
  FirmTodayKind,
  { says: (client: string) => string; go: string; tab: 'brief' | 'design' | 'proposal' }
> = {
  change_asked: {
    says: (c) => `${c} asked for a change`,
    go: 'Make the change',
    tab: 'design',
  },
  proposal_expired: {
    says: (c) => `The proposal for ${c} has passed its last day`,
    go: 'Look at the proposal',
    tab: 'proposal',
  },
  design_moved_on: {
    says: (c) => `The design for ${c} is not the one you proposed`,
    go: 'Make a new version',
    tab: 'proposal',
  },
  quote_wrong: {
    says: (c) => `Something in the quote for ${c} is wrong`,
    go: 'Correct it',
    tab: 'proposal',
  },
  check_quote: {
    says: (c) => `The quote for ${c} needs your firm’s check`,
    go: 'Check the quote',
    tab: 'proposal',
  },
  check_brief: {
    says: (c) => `Check what ${c} asked for`,
    go: 'Check the brief',
    tab: 'brief',
  },
  make_proposal: {
    says: (c) => `The room for ${c} is designed and not proposed`,
    go: 'Prepare the proposal',
    tab: 'proposal',
  },
};
const things = (n: number) =>
  n === 0 ? 'Nothing needs you' : n === 1 ? 'One thing needs you' : `${n} things need you`;

/** What waits on this person, each with one action. `read` is swapped by the tests. */
export function FirmTodayTab({
  firm,
  onJobs,
  onClients,
  read = firmClient.today,
}: {
  firm: Firm;
  onJobs: () => void;
  onClients: () => void;
  read?: (firmId: string) => Promise<MemberResult<FirmToday>>;
}) {
  const { data, wait } = useFirmRead(useCallback(() => read(firm.id), [read, firm.id]));
  if (!data) return wait;
  const { items, with_clients: away } = data;
  if (!data.has_jobs && firmRoleCan(firm.role, 'price.write'))
    return (
      <section className={styles.tight} aria-labelledby="today-title">
        <h2 id="today-title" className="t-title-2">
          Begin with a client
        </h2>
        <p>
          Add them, start their job and paste what they wrote. You get a design, its cost and a
          proposal. Nothing is sent to them.
        </p>
        <div>
          <button type="button" className={buttonClass('primary')} onClick={onClients}>
            Add your first client
          </button>
        </div>
      </section>
    );
  return (
    <section className={styles.tight} aria-labelledby="today-title">
      <h2 id="today-title" className="t-title-2">
        {things(items.length)}
      </h2>
      {away ? (
        <p className={styles.muted}>
          {away === 1 ? 'One proposal is' : `${away} proposals are`} waiting for a client’s answer.
        </p>
      ) : null}
      {items.length ? (
        <ul className={styles.rows} data-testid="firm-today">
          {items.map((i, n) => (
            <Row key={i.room_id} firmId={firm.id} item={i} first={n === 0} />
          ))}
        </ul>
      ) : (
        <div>
          <button type="button" className={buttonClass('secondary')} onClick={onJobs}>
            Go to jobs
          </button>
        </div>
      )}
    </section>
  );
}

function Row({ firmId, item: i, first }: { firmId: string; item: FirmTodayItem; first: boolean }) {
  const w = WORDS[i.kind];
  return (
    <li className={styles.row}>
      <span className={styles.tight}>
        <span>{w.says(i.client)}</span>
        {i.note ? <q>{i.note}</q> : null}
        <span className={styles.small}>
          {i.job}, since {dayText(i.since)}
        </span>
      </span>
      <Link
        href={`${FIRM_PATHS.room(firmId, i.job_id, i.room_id)}?tab=${w.tab}`}
        className={buttonClass(first ? 'primary' : 'secondary')}
        aria-label={`${w.go}: ${i.job}, ${i.client}`}
      >
        {w.go}
      </Link>
    </li>
  );
}
