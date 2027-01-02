'use client';

import { Button } from '@tatva/ui-web/ui/Button';
import { Field } from '@tatva/ui-web/ui/Field';
import { useState } from 'react';
import { MyRooms } from './MyRooms';
import {
  clash,
  draftError,
  feet,
  kept,
  openingWords,
  type Draft,
  type FoundRoom,
  type Placed,
} from './openings';
import { PlaceOpenings } from './PlaceOpenings';
import { BUDGETS, FIRST, lakh, NEEDS, side, startWords, toggle, type Start } from './room-model';
import styles from './room.module.css';

/** Two sizes, what the room is for and what it may cost. Everything else can be said later. */
export function StartRoom({
  busy,
  onStart,
  fetcher,
}: {
  busy: boolean;
  onStart: (words: string) => void;
  fetcher?: typeof fetch;
}) {
  const [s, set] = useState<Start>(FIRST);
  const [tried, setTried] = useState(false);
  const [placed, setPlaced] = useState<Placed[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  /** The room of a plan it was started from: its ceiling height, and what to say about it. */
  const [from, setFrom] = useState<{ room: FoundRoom; plan: string } | null>(null);
  const [w, l] = [side(s.width), side(s.length)];
  const room = 'mm' in w && 'mm' in l ? { width_mm: w.mm, length_mm: l.mm } : null;
  const openings = room ? placed.map((o) => kept(room, o)) : [];
  const wrong = clash(openings);
  const typing = room !== null && draftError(room, openings, draft) !== null;
  const wall = (k: 'width' | 'length', label: string) => {
    const found = side(s[k]);
    // Too many inches can be said at once; a box that is still empty only after a try.
    const wrong = 'error' in found && (tried || found.at === 'in') ? found : null;
    return (
      <fieldset className={styles.wall}>
        <legend className="visually-hidden">{label}</legend>
        <Field
          label={`${label}, feet`}
          inputMode="numeric"
          maxLength={2}
          value={s[k].ft}
          error={wrong?.at === 'ft' ? wrong.error : null}
          onChange={(e) => set({ ...s, [k]: { ft: e.target.value, in: s[k].in } })}
        />
        <Field
          label={`${label}, inches`}
          inputMode="decimal"
          maxLength={4}
          placeholder="0"
          value={s[k].in}
          error={wrong?.at === 'in' ? wrong.error : null}
          onChange={(e) => set({ ...s, [k]: { ft: s[k].ft, in: e.target.value } })}
        />
      </fieldset>
    );
  };
  return (
    <form
      className={styles.start}
      aria-label="New room"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (busy || !room || typing || wrong) return;
        const ceiling = from ? `The ceiling is ${from.room.height_mm} mm high.` : '';
        onStart([startWords(s), ceiling, openingWords(openings)].filter(Boolean).join(' '));
      }}
    >
      <header>
        <h1>Plan your bedroom</h1>
        <p>Two sizes are enough to see what fits and what it could cost.</p>
      </header>
      <MyRooms
        busy={busy}
        fetcher={fetcher}
        onUse={(r, plan) => {
          set({
            ...s,
            width: { ...feet(r.width_mm), mm: r.width_mm },
            length: { ...feet(r.length_mm), mm: r.length_mm },
          });
          setPlaced(r.openings);
          setDraft(null);
          setFrom({ room: r, plan });
        }}
      />
      <section>
        <h2>How big is it?</h2>
        <div className={styles.walls}>
          {wall('width', 'Width')}
          {wall('length', 'Length')}
        </div>
        {from && s.width.mm && s.length.mm ? (
          <p role="status" className={styles.quiet}>
            {from.room.name}, from your plan {from.plan}.{' '}
            {from.room.measured
              ? 'Its walls were measured in the room.'
              : 'Nobody has measured it in the room, so check its sizes before you order anything.'}
            {from.room.left_out
              ? ` ${from.room.left_out} of its doors and windows could not be brought here.`
              : ''}
          </p>
        ) : null}
      </section>
      <section>
        <h2>Where are the door and the window?</h2>
        <p>
          {room
            ? 'Tap a wall, then slide. Tatva assumes what you leave out.'
            : 'Add both sizes and the room is drawn here. You can also leave this to Tatva.'}
        </p>
        {room ? (
          <PlaceOpenings
            key={from ? `${from.plan}:${from.room.id}` : 'new'}
            room={room}
            value={openings}
            onChange={setPlaced}
            draft={draft}
            onDraft={setDraft}
          />
        ) : null}
        {wrong ? (
          <p role="alert" className={styles.look}>
            {wrong}
          </p>
        ) : null}
      </section>
      <section>
        <h2 id="room-needs">What should it have?</h2>
        <div className={styles.chips} role="group" aria-labelledby="room-needs">
          {NEEDS.map((n) => (
            <button
              key={n.id}
              type="button"
              className={styles.chip}
              aria-pressed={s.needs.includes(n.id)}
              onClick={() => set({ ...s, needs: toggle(s.needs, n.id) })}
            >
              {n.label}
            </button>
          ))}
        </div>
      </section>
      <section>
        <h2 id="room-budget">What would you like to spend?</h2>
        <div className={styles.chips} role="group" aria-labelledby="room-budget">
          {[...BUDGETS, null].map((b) => (
            <button
              key={b ?? 'none'}
              type="button"
              className={styles.chip}
              aria-pressed={s.budget === b}
              onClick={() => set({ ...s, budget: b })}
            >
              {b ? lakh(b) : 'I am not sure yet'}
            </button>
          ))}
        </div>
      </section>
      <div className={styles.go}>
        <Button type="submit" size="lg" loading={busy} loadingLabel="Making your plan">
          Make my plan
        </Button>
      </div>
    </form>
  );
}
