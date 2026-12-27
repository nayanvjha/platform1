'use client';

import {
  READING_ROOM_LABELS,
  TASTE_MAX_PICKS,
  TASTE_MIN_PICKS,
  type TasteOptions,
  type TasteRoom,
} from '@tatva/contracts';
import styles from '@/components/site/site.module.css';
import { WELCOME_COPY } from '@/content/site/welcome';

const C = WELCOME_COPY.intent.interests;

export const sentence = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);
export const roomName = (room: TasteRoom) => sentence(READING_ROOM_LABELS[room]);

/** PT-01 FR-1: rooms and styles together, 3 to 8 of them. The welcome and Your taste both draw it. */
export function InterestPicker({
  options,
  rooms,
  styles: picked,
  onChange,
}: {
  options: Pick<TasteOptions, 'rooms' | 'styles'>;
  rooms: TasteRoom[];
  styles: string[];
  onChange: (next: { rooms?: TasteRoom[]; styles?: string[] }) => void;
}) {
  const picks = rooms.length + picked.length;
  const full = picks >= TASTE_MAX_PICKS;
  const toggle = <T extends string>(list: T[], v: T) =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
  const row = (value: string, label: string, on: boolean, flip: () => void) => (
    <label key={value} className={styles.pickRow}>
      <input type="checkbox" name={value} checked={on} disabled={!on && full} onChange={flip} />
      <span className="t-title-3">{label}</span>
    </label>
  );
  return (
    <>
      <fieldset className={`${styles.hero} ${styles.group}`}>
        <legend className="t-title-2">{C.rooms}</legend>
        {options.rooms.map((r) =>
          row(r, roomName(r), rooms.includes(r), () => onChange({ rooms: toggle(rooms, r) })),
        )}
      </fieldset>
      {options.styles.length > 0 ? (
        <fieldset className={`${styles.hero} ${styles.group}`}>
          <legend className="t-title-2">{C.styles}</legend>
          {options.styles.map((s) =>
            row(s.slug, s.name, picked.includes(s.slug), () =>
              onChange({ styles: toggle(picked, s.slug) }),
            ),
          )}
        </fieldset>
      ) : null}
      <p aria-live="polite">{C.count(picks, TASTE_MIN_PICKS)}</p>
    </>
  );
}
