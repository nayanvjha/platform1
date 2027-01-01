'use client';

import { CONSULTATION_DAYS_AHEAD, consultationDays } from '@tatva/contracts';
import { useState } from 'react';
import styles from '../plan-studio/studio.module.css';
import { CONSULT_COPY, todayInIndia } from './consultation-copy';

const lastDay = (today: string) =>
  new Date(Date.parse(`${today}T00:00:00Z`) + CONSULTATION_DAYS_AHEAD * 86_400_000)
    .toISOString()
    .slice(0, 10);

/**
 * HZ-09 section 6 on the web: the day of a time window as chips: Today, Tomorrow, Weekend (with its
 * day), and "Another date", which opens a date field. An empty value is a window with no day yet.
 */
export function DayChoice({ value, onChange }: { value: string; onChange: (day: string) => void }) {
  const today = todayInIndia();
  const days = consultationDays(today);
  const [asked, setAsked] = useState(false);
  // A day kept from before that is not one of the quick ones was typed.
  const other = asked || (value !== '' && !days.some((d) => d.date === value));
  const chip = (label: string, on: boolean, press: () => void) => (
    <button
      key={label}
      type="button"
      className={`${styles.chip} ${on ? styles.chipOn : ''}`}
      aria-pressed={on}
      onClick={press}
    >
      {label}
    </button>
  );
  return (
    <div className={styles.field}>
      <span>{CONSULT_COPY.day}</span>
      <div className={styles.chips} role="group" aria-label={CONSULT_COPY.day}>
        {days.map((d) =>
          chip(d.label, !other && value === d.date, () => {
            setAsked(false);
            onChange(d.date);
          }),
        )}
        {chip(CONSULT_COPY.anotherDay, other, () => {
          if (other) return;
          setAsked(true);
          onChange('');
        })}
      </div>
      {other ? (
        <input
          type="date"
          aria-label={CONSULT_COPY.anotherDay}
          min={today}
          max={lastDay(today)}
          className={styles.input}
          value={value}
          onChange={(e) => {
            // Typing a quick day by hand keeps the field open.
            setAsked(true);
            onChange(e.target.value);
          }}
        />
      ) : null}
    </div>
  );
}
