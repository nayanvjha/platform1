'use client';

import type { RoomShareContent } from '@tatva/contracts';
import { HonestyLabel } from '@tatva/ui-web/states/HonestyLabel';
import { SegmentedControl } from '@tatva/ui-web/kit/SegmentedControl';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import { RoomPlan } from '../room-view/RoomPlan';
import { money } from './room-model';
import room from './room.module.css';
import styles from './send.module.css';

/** three.js is loaded only when a person asks for 3D. */
const Room3D = dynamic(() => import('./Room3D'), {
  ssr: false,
  loading: () => <p role="status">Drawing the room in 3D</p>,
});

/**
 * All of a shared room, and nothing else of it. The homeowner reads this before the yes and
 * the professional reads the same after it, so both always see one thing.
 */
export function SharedRoomView({ content: c }: { content: RoomShareContent }) {
  const [view, setView] = useState<'plan' | '3d'>('plan');
  const label = `The room ${view === 'plan' ? 'from above' : 'in 3D'}, version ${c.version}`;
  return (
    <div className={styles.shared}>
      <div className={room.stage}>
        <div className={room.head}>
          <p className={styles.strong}>
            {c.title}, version {c.version}
          </p>
          <SegmentedControl
            label="Ways to see this room"
            value={view}
            onChange={setView}
            options={[
              { value: 'plan', label: 'Plan' },
              { value: '3d', label: '3D' },
            ]}
          />
        </div>
        <div className={room.view}>
          {view === 'plan' ? (
            <RoomPlan before={c.plan} after={c.plan} selected="" label={label} plain />
          ) : (
            <Room3D plan={c.plan} finish={c.finish} label={label} />
          )}
        </div>
      </div>
      <div className={styles.facts}>
        {c.total_paise === null && c.pieces.every((p) => p.amount_paise === null) ? null : (
          <div>
            <HonestyLabel kind="estimate" />
          </div>
        )}
        <dl className={styles.pieces}>
          {c.pieces.map((p, i) => (
            <div key={`${p.piece}-${i}`}>
              <dt>{p.piece}</dt>
              <dd>
                {p.facts.map((f) => (
                  <span key={f}>{f}</span>
                ))}
                {p.amount_paise === null ? null : (
                  <span>
                    <span className={styles.strong}>{money(p.amount_paise)}</span> before GST
                  </span>
                )}
              </dd>
            </div>
          ))}
        </dl>
        {c.total_paise === null ? null : (
          <p>
            <span className={styles.strong}>{money(c.total_paise)} with GST</span>, at Tatva’s
            example rates. This is not a quotation.
          </p>
        )}
        {c.budget_paise === null ? null : (
          <p>
            Budget for this room: <span className={styles.strong}>{money(c.budget_paise)}</span>
          </p>
        )}
        {c.not_included.length ? (
          <p className={room.quiet}>Not in this plan: {c.not_included.join(', ')}.</p>
        ) : null}
      </div>
    </div>
  );
}
