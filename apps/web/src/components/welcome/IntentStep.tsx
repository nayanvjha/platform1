'use client';

import {
  ONBOARDING_CITY_MAX,
  ONBOARDING_PINCODE,
  OnboardingHomeownerResult,
  OnboardingIntent,
  OnboardingRoom,
  ProBudgetBand,
  type OnboardingHomeownerRequest,
  READING_ROOM_LABELS,
  TASTE_MAX_PICKS,
  TASTE_MIN_PICKS,
  TasteView,
  type PutTaste,
  type TasteRoom,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { useEffect, useRef, useState } from 'react';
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

const sentence = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** What the two screens hold, kept by the caller so Back loses nothing. */
export interface IntentDraft {
  intent: OnboardingIntent | null;
  city: string;
  pincode: string;
  room: string;
  budget: string;
  rooms: TasteRoom[];
  styles: string[];
}
export const EMPTY_DRAFT: IntentDraft = {
  intent: null,
  city: '',
  pincode: '',
  room: '',
  budget: '',
  rooms: [],
  styles: [],
};

/**
 * The web twin of the phone's intent and interests steps. One choice; room, city, pincode and
 * budget are optional. Nothing is sent until the last screen, so Back changes nothing on the
 * server. Interests are PT-01's taste (`/studio/preferences/taste`), asked on one screen with Skip
 * always there; while taste is off (404) the screen is left out. A failure or a lost connection
 * keeps the answers on the page, and sending again keeps one project.
 */
export function IntentStep({
  doneHref,
  initial = EMPTY_DRAFT,
  onDraft,
  onBack,
  onScreen,
}: {
  doneHref: string;
  initial?: IntentDraft;
  onDraft?: (d: IntentDraft) => void;
  onBack?: () => void;
  onScreen?: (s: 'intent' | 'interests') => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [screen, setScreenState] = useState<'intent' | 'interests'>('intent');
  const [view, setView] = useState<TasteView | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // A new screen starts at its heading, not where Continue was pressed.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (screen !== 'interests') return;
    window.scrollTo(0, 0);
    heading.current?.focus();
  }, [screen]);

  const change = (patch: Partial<IntentDraft>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    onDraft?.(next);
  };
  const setScreen = (s: 'intent' | 'interests') => {
    setError(null);
    setScreenState(s);
    onScreen?.(s);
  };

  async function finish() {
    const pin = draft.pincode.trim();
    const city = draft.city.trim();
    const body: OnboardingHomeownerRequest = {
      intent: draft.intent!,
      ...(city ? { city } : {}),
      ...(pin ? { pincode: pin } : {}),
      ...(draft.room ? { room: OnboardingRoom.parse(draft.room) } : {}),
      ...(draft.budget ? { budget_band: ProBudgetBand.parse(draft.budget) } : {}),
    };
    const r = await memberFetch('/me/onboarding/homeowner', OnboardingHomeownerResult, {
      method: 'POST',
      body,
    });
    if (r.ok)
      return window.location.assign(landingHref(r.data.landing, r.data.project_id, doneHref));
    setError(r.status === 0 ? C.offline : C.failed);
    setBusy(false);
  }

  const putTaste = (body: PutTaste) =>
    memberFetch('/studio/preferences/taste', TasteView, { method: 'PUT', body });

  async function loadInterests() {
    setBusy(true);
    setLoadFailed(false);
    const r = await memberFetch('/studio/preferences/taste', TasteView);
    // Off: there is no interests screen, so this was the last one.
    if (!r.ok && r.status === 404) return finish();
    if (r.ok) {
      setView(r.data);
      if (draft.rooms.length + draft.styles.length === 0)
        change({ rooms: r.data.taste.rooms, styles: r.data.taste.styles });
    } else setLoadFailed(true);
    setScreen('interests');
    setBusy(false);
  }

  function next() {
    if (busy || !draft.intent) return;
    const pin = draft.pincode.trim();
    if (pin && !ONBOARDING_PINCODE.test(pin)) return setError(C.pincodeBad);
    setError(null);
    void loadInterests();
  }

  async function save() {
    if (busy) return;
    setBusy(true);
    setError(null);
    // City and budget were asked on the screen before; taste keeps them when they match.
    const city = view?.options.cities.find(
      (c) => c.name.toLowerCase() === draft.city.trim().toLowerCase(),
    );
    const r = await putTaste({
      ...(city ? { city_slug: city.slug } : {}),
      ...(draft.budget ? { budget_band: ProBudgetBand.parse(draft.budget) } : {}),
      rooms: draft.rooms,
      styles: draft.styles,
      role: 'homeowner',
      onboarding: 'done',
    });
    if (r.ok) return finish();
    setError(C.interests.saveFailed);
    setBusy(false);
  }

  /** Skip moves on whether or not the skip could be noted. */
  async function skip() {
    if (busy) return;
    setBusy(true);
    setError(null);
    await putTaste({ onboarding: 'skipped' });
    return finish();
  }

  const alert = error ? (
    <p role="alert" className={styles.notice}>
      {error}
    </p>
  ) : null;
  const status = busy ? <p role="status">{C.setting}</p> : null;
  const back = (to: () => void) => (
    <button type="button" className={buttonClass('tertiary', 'lg')} onClick={to} disabled={busy}>
      {C.back}
    </button>
  );

  if (screen === 'interests') {
    const picks = draft.rooms.length + draft.styles.length;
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
      <div className={styles.hero} data-screen="interests">
        <h1 ref={heading} tabIndex={-1} className={styles.headline}>
          {C.interests.title}
        </h1>
        <p className={styles.lede}>{C.interests.lede}</p>
        {loadFailed ? (
          <>
            <p role="alert" className={styles.notice}>
              {C.interests.loadFailed}
            </p>
            <button
              type="button"
              className={buttonClass('secondary', 'lg')}
              onClick={() => void loadInterests()}
              disabled={busy}
            >
              {C.retry}
            </button>
          </>
        ) : null}
        {view ? (
          <>
            <fieldset className={`${styles.hero} ${styles.group}`}>
              <legend className="t-title-2">{C.interests.rooms}</legend>
              {view.options.rooms.map((r) =>
                row(r, sentence(READING_ROOM_LABELS[r]), draft.rooms.includes(r), () =>
                  change({ rooms: toggle(draft.rooms, r) }),
                ),
              )}
            </fieldset>
            {view.options.styles.length > 0 ? (
              <fieldset className={`${styles.hero} ${styles.group}`}>
                <legend className="t-title-2">{C.interests.styles}</legend>
                {view.options.styles.map((s) =>
                  row(s.slug, s.name, draft.styles.includes(s.slug), () =>
                    change({ styles: toggle(draft.styles, s.slug) }),
                  ),
                )}
              </fieldset>
            ) : null}
            <p aria-live="polite">{C.interests.count(picks, TASTE_MIN_PICKS)}</p>
          </>
        ) : null}
        {alert}
        {status}
        <div className={styles.actions}>
          {view ? (
            <button
              type="button"
              className={buttonClass('primary', 'lg')}
              onClick={() => void save()}
              disabled={busy || picks < TASTE_MIN_PICKS}
            >
              {C.interests.finish}
            </button>
          ) : null}
          <button
            type="button"
            className={buttonClass('tertiary', 'lg')}
            onClick={() => void skip()}
            disabled={busy}
          >
            {C.interests.skip}
          </button>
          {back(() => setScreen('intent'))}
        </div>
      </div>
    );
  }

  return (
    <form
      className={styles.hero}
      data-screen="intent"
      onSubmit={(e) => {
        e.preventDefault();
        next();
      }}
    >
      <fieldset className={`${styles.hero} ${styles.group}`}>
        <legend className={styles.headline}>{C.title}</legend>
        {OnboardingIntent.options.map((i) => (
          <label key={i} className={styles.pickRow}>
            <input
              type="radio"
              name="intent"
              value={i}
              checked={draft.intent === i}
              onChange={() => change({ intent: i })}
            />
            <span className="t-title-3">{C.choices[i]}</span>
          </label>
        ))}
      </fieldset>
      <details className={styles.pickMore}>
        <summary>{C.details}</summary>
        <div className={styles.hero}>
          <label htmlFor="welcome-room">{C.room}</label>
          <select
            id="welcome-room"
            className={`${styles.searchInput} ${styles.stacked}`}
            value={draft.room}
            onChange={(e) => change({ room: e.target.value })}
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
            className={`${styles.searchInput} ${styles.stacked}`}
            value={draft.city}
            maxLength={ONBOARDING_CITY_MAX}
            autoComplete="address-level2"
            onChange={(e) => change({ city: e.target.value })}
          />
          <label htmlFor="welcome-pincode">{C.pincode}</label>
          <input
            id="welcome-pincode"
            className={`${styles.searchInput} ${styles.stacked}`}
            value={draft.pincode}
            maxLength={6}
            inputMode="numeric"
            autoComplete="postal-code"
            onChange={(e) => change({ pincode: e.target.value })}
          />
          <label htmlFor="welcome-budget">{C.budget}</label>
          <select
            id="welcome-budget"
            className={`${styles.searchInput} ${styles.stacked}`}
            value={draft.budget}
            onChange={(e) => change({ budget: e.target.value })}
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
      {alert}
      {status}
      <div className={styles.actions}>
        <button
          type="submit"
          className={buttonClass('primary', 'lg')}
          disabled={busy || !draft.intent}
        >
          {error && !busy ? C.retry : WELCOME_COPY.continue}
        </button>
        {onBack ? back(onBack) : null}
      </div>
    </form>
  );
}
