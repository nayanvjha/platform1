'use client';

import {
  ONBOARDING_CITY_MAX,
  ONBOARDING_PINCODE,
  OnboardingHomeownerResult,
  OnboardingIntent,
  OnboardingRoom,
  ProBudgetBand,
  type OnboardingHomeownerRequest,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { useState } from 'react';
import styles from '@/components/site/site.module.css';
import { WELCOME_COPY } from '@/content/site/welcome';
import { memberFetch } from '@/lib/member-api';

const C = WELCOME_COPY.intent;

/**
 * UX-05: the screen each intent opens. Boards and projects are member pages, there only while the
 * member Home is (`doneHref` is then `/home`); without it those end where web onboarding ends.
 */
export function landingHref(
  landing: OnboardingIntent,
  projectId: string,
  doneHref: string,
): string {
  const shell = doneHref === '/home';
  switch (landing) {
    case 'redesign':
      return '/studio';
    case 'plan':
      return '/studio/plan';
    case 'professional':
      return '/professionals';
    case 'inspiration':
    case 'just_looking':
      return '/ideas';
    case 'moodboard':
      return shell ? '/boards' : doneHref;
    case 'start_project':
      return shell ? `/projects/${projectId}` : doneHref;
  }
}

/**
 * The web twin of the phone's intent step. One choice; room, city, pincode and budget are optional.
 * A failure or a lost connection keeps the answers on the page, and sending again keeps one project.
 * The interests step is the app's: the web has no taste picker.
 */
export function IntentStep({ doneHref }: { doneHref: string }) {
  const [intent, setIntent] = useState<OnboardingIntent | null>(null);
  const [city, setCity] = useState('');
  const [pincode, setPincode] = useState('');
  const [room, setRoom] = useState('');
  const [budget, setBudget] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function send() {
    if (busy || !intent) return;
    const pin = pincode.trim();
    if (pin && !ONBOARDING_PINCODE.test(pin)) return setError(C.pincodeBad);
    const body: OnboardingHomeownerRequest = {
      intent,
      ...(city.trim() ? { city: city.trim() } : {}),
      ...(pin ? { pincode: pin } : {}),
      ...(room ? { room: OnboardingRoom.parse(room) } : {}),
      ...(budget ? { budget_band: ProBudgetBand.parse(budget) } : {}),
    };
    setBusy(true);
    setError(null);
    const r = await memberFetch('/me/onboarding/homeowner', OnboardingHomeownerResult, {
      method: 'POST',
      body,
    });
    if (r.ok)
      return window.location.assign(landingHref(r.data.landing, r.data.project_id, doneHref));
    setError(r.status === 0 ? C.offline : C.failed);
    setBusy(false);
  }

  return (
    <form
      className={styles.hero}
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <fieldset className={styles.hero}>
        <legend className={styles.headline}>{C.title}</legend>
        {OnboardingIntent.options.map((i) => (
          <label key={i} className={styles.choice}>
            <span>
              <input
                type="radio"
                name="intent"
                value={i}
                checked={intent === i}
                onChange={() => setIntent(i)}
              />{' '}
              <span className="t-title-3">{C.choices[i]}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <details>
        <summary>{C.details}</summary>
        <div className={styles.hero}>
          <label htmlFor="welcome-room">{C.room}</label>
          <select
            id="welcome-room"
            className={styles.searchInput}
            value={room}
            onChange={(e) => setRoom(e.target.value)}
          >
            <option value="">{C.notSure}</option>
            {OnboardingRoom.options.map((r) => (
              <option key={r} value={r}>
                {C.rooms[r]}
              </option>
            ))}
          </select>
          <label htmlFor="welcome-city">{C.city}</label>
          <input
            id="welcome-city"
            className={styles.searchInput}
            value={city}
            maxLength={ONBOARDING_CITY_MAX}
            autoComplete="address-level2"
            onChange={(e) => setCity(e.target.value)}
          />
          <label htmlFor="welcome-pincode">{C.pincode}</label>
          <input
            id="welcome-pincode"
            className={styles.searchInput}
            value={pincode}
            maxLength={6}
            inputMode="numeric"
            autoComplete="postal-code"
            onChange={(e) => setPincode(e.target.value)}
          />
          <label htmlFor="welcome-budget">{C.budget}</label>
          <select
            id="welcome-budget"
            className={styles.searchInput}
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
          >
            <option value="">{C.notSure}</option>
            {ProBudgetBand.options.map((b) => (
              <option key={b} value={b}>
                {C.budgets[b]}
              </option>
            ))}
          </select>
        </div>
      </details>
      {error ? (
        <p role="alert" className={styles.notice}>
          {error}
        </p>
      ) : null}
      {busy ? <p role="status">{C.setting}</p> : null}
      <button type="submit" className={buttonClass('primary', 'lg')} disabled={busy || !intent}>
        {error && !busy ? C.retry : WELCOME_COPY.continue}
      </button>
    </form>
  );
}
