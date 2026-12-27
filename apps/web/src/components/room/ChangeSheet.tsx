'use client';

import type { PlanScene, room as kept } from '@tatva/contracts';
import type { Project } from '../room-view/types';
import { Sheet } from '@tatva/ui-web/kit/Sheet';
import { Button } from '@tatva/ui-web/ui/Button';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import { RoomPlan } from '../room-view/RoomPlan';
import {
  inFeet,
  LOOK_STAYS,
  makingOf,
  money,
  onlyColours,
  rateWords,
  said,
  signed,
  stays,
  wayOf,
} from './room-model';
import styles from './room.module.css';

const Room3D = dynamic(() => import('./Room3D'), {
  ssr: false,
  loading: () => <p role="status">Drawing the room in 3D</p>,
});

/** A change before it happens: the room now and after, the rupees, what moves and what stays. */
export function ChangeSheet({
  project,
  now,
  busy,
  onAccept,
  onDrop,
  cost: priced,
  colours = false,
  whose = 'mine',
}: {
  project: Project;
  now: PlanScene;
  busy: boolean;
  onAccept: (way: string | null) => void;
  onDrop: () => void;
  /**
   * At the firm's own rates, when it prices item by item. Null while it is worked out. Without it no
   * price is shown, and never the design's own estimate in its place.
   */
  cost?: kept.ItemisedChange | 'failed' | null | undefined;
  /** A change of colours alone is shown in 3D, for two plans would look the same. */
  colours?: boolean;
  /** A homeowner reads feet and plain words; a professional reads the maker's own. */
  whose?: 'mine' | 'client';
}) {
  const mine = whose === 'mine';
  const words = mine ? inFeet : said;
  const units = mine ? 'ft' : 'mm';
  const cost = priced === 'failed' ? null : priced;
  const unpriced = cost
    ? ['A rate is missing', 'Put it in on the cost sheet to see the price']
    : priced === 'failed'
      ? ['Price not known', 'It could not be worked out just now']
      : ['Pricing', 'At your cost sheet'];
  const p = project.proposal!;
  const [way, setWay] = useState<string | null>(null);
  const shown = wayOf(p, way);
  const priceOf = (id: string | null) =>
    cost === undefined
      ? { total: wayOf(p, id).total, difference: wayOf(p, id).difference }
      : {
          total: cost?.ways.find((w) => w.way === id)?.total_paise ?? null,
          difference: cost?.ways.find((w) => w.way === id)?.difference_paise ?? null,
        };
  const price = priceOf(way);
  const limit = p.budget.limit_paise;
  const examples = cost?.ways.find((w) => w.way === way)?.example_lines ?? 0;
  const rates =
    cost === undefined
      ? rateWords(p.estimate)
      : examples
        ? `${examples} lines stand on example rates`
        : 'At the firm’s own rates';
  const other = p.alternatives.find((a) => a.id === way);
  const look3d = colours && onlyColours(now, shown.scene);
  const o = project.proposal_options;
  const finish = (other ? o?.other[p.alternatives.indexOf(other)] : o?.main)?.finish;
  const making = mine
    ? makingOf({ scene: shown.scene, making: p.making }, now)
    : { say: p.making.map((m) => m.text), maker: [] };
  const look = [...(other ? other.checks : p.new_problems).map((c) => c.text), ...making.say];
  const moves = other
    ? other.steps
    : [...p.understood.map((u) => `${u.label}: ${u.from} to ${u.to}`), ...p.moves, ...p.assumed];
  const notDone = other ? other.gives_up : p.not_done;
  return (
    <Sheet
      open
      wide
      title={words(p.title ?? p.words)}
      onClose={onDrop}
      closeLabel="Close, change nothing"
    >
      <div className={styles.change}>
        <p className={styles.quiet}>Tatva AI suggests this. Nothing has changed yet.</p>
        {look3d && finish ? (
          <figure className={styles.seen}>
            <Room3D plan={shown.scene} finish={finish} label="Your measured room with this look" />
            <figcaption>Your measured room with this look</figcaption>
          </figure>
        ) : (
          <div className={styles.pair}>
            <figure>
              <RoomPlan
                before={now}
                after={now}
                selected=""
                small
                units={units}
                label="Your room now, from above"
              />
              <figcaption>Now</figcaption>
            </figure>
            <figure data-after>
              <RoomPlan
                before={shown.scene}
                after={shown.scene}
                selected=""
                small
                units={units}
                label="Your room with this change, from above"
              />
              <figcaption>With this change</figcaption>
            </figure>
          </div>
        )}
        <div className={styles.price}>
          <p>
            <strong>
              {price.difference !== null
                ? signed(price.difference)
                : price.total === null
                  ? unpriced[0]
                  : money(price.total)}
            </strong>
            <span>{price.total === null ? unpriced[1] : `New total ${money(price.total)}`}</span>
          </p>
          <p className={styles.quiet}>
            {price.total === null
              ? 'You can still see what moves and what stays.'
              : limit === null
                ? `${rates}, GST included.`
                : price.total <= limit
                  ? `${money(limit - price.total)} left of ${money(limit)}. ${rates}.`
                  : `${money(price.total - limit)} over your ${money(limit)}. ${rates}.`}
          </p>
        </div>
        <h3>Changes</h3>
        <ul>
          {moves.map((m) => (
            <li key={m}>{words(m)}</li>
          ))}
        </ul>
        {notDone.length ? (
          <>
            <h3>Not done</h3>
            <ul>
              {notDone.map((m) => (
                <li key={m}>{words(m)}</li>
              ))}
            </ul>
          </>
        ) : null}
        {other ? null : (
          <>
            <h3>Stays the same</h3>
            <p>{look3d ? LOOK_STAYS : stays(p)}</p>
          </>
        )}
        {look.length ? (
          <div className={styles.look} role="note" aria-label="Look at this first">
            <ul>
              {look.map((l) => (
                <li key={l}>{words(l)}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {p.alternatives.length ? (
          <fieldset className={styles.ways}>
            <legend>Another way to do it</legend>
            {[
              { id: null, words: 'As asked', total: priceOf(null).total },
              ...p.alternatives.map((a) => ({
                id: a.id,
                words: words([...a.steps, ...a.gives_up.map((g) => `Without: ${g}`)].join('. ')),
                total: priceOf(a.id).total,
              })),
            ].map((o) => (
              <label key={o.id ?? 'asked'}>
                <input
                  type="radio"
                  name="way"
                  checked={way === o.id}
                  onChange={() => setWay(o.id)}
                />
                <span>{o.words}</span>
                <span>{o.total === null ? '' : money(o.total)}</span>
              </label>
            ))}
          </fieldset>
        ) : null}
        {making.maker.length ? (
          <details className={styles.made}>
            <summary>Notes for your maker</summary>
            <ul>
              {making.maker.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </details>
        ) : null}
        <div className={styles.decide}>
          <Button variant="secondary" onClick={onDrop}>
            Not now
          </Button>
          <Button loading={busy} loadingLabel="Changing" onClick={() => onAccept(way)}>
            Make this change
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
