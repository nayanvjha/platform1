'use client';

import {
  TASTE_MAX_PICKS,
  TASTE_MIN_PICKS,
  TasteRoom,
  TasteView,
  type PutTaste,
  type TasteBudgetBand,
} from '@tatva/contracts';
import { Icon } from '@tatva/icons/web';
import { buttonClass, Dialog } from '@tatva/ui-web';
import { ErrorPanel } from '@tatva/ui-web/states/ErrorPanel';
import { useOnline } from '@tatva/ui-web/ui/useOnline';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import site from '@/components/site/site.module.css';
import { InterestPicker, roomName } from '@/components/welcome/InterestPicker';
import { WELCOME_COPY } from '@/content/site/welcome';
import { memberFetch } from '@/lib/member-api';
import { signInFor } from '@/lib/member-shell';
import { RowSkeleton } from './NotificationsList';
import account from './account.module.css';
import styles from './taste.module.css';

const PATH = '/studio/preferences/taste';
/** The phone's words for the same screen (PT-01 FR-4). */
const C = {
  title: 'Your taste',
  privacy: 'Used only to order your Ideas. Never shown to anyone else.',
  none: 'Nothing yet',
  change: 'Change my picks',
  reset: 'Reset my taste',
  resetTitle: 'Reset your taste?',
  resetBody: 'Every pick, your city, budget feel and See fewer answers are deleted.',
  resetDone: 'Your taste was reset',
  keepThree: `Keep at least ${TASTE_MIN_PICKS} picks, or reset your taste`,
  saved: 'Your taste is saved',
  saveFailed: 'Could not save. Your picks are kept.',
  offline: "You're offline. Connect to change your taste.",
  loadFailed: 'Could not load the choices',
} as const;
const BUDGETS: Record<TasteBudgetBand, string> = {
  ...WELCOME_COPY.intent.budgets,
  not_sure: WELCOME_COPY.intent.notSure,
};

function Group({ title, children }: { title: string; children: ReactNode[] }) {
  return (
    <section className={styles.group}>
      <h2 className="t-title-2">{title}</h2>
      {children.length > 0 ? (
        <ul className={styles.chips}>{children}</ul>
      ) : (
        <p className={account.muted}>{C.none}</p>
      )}
    </section>
  );
}

/**
 * PT-01 FR-4 on the web: every stored pick by group, each removable; the city and the budget feel;
 * what the member sees fewer of in Ideas, each undoable; "Change my picks" and "Reset my taste".
 * A pick that would leave one or two is not sent: the line says why. Offline turns changes off.
 */
export function YourTaste({ editing = false }: { editing?: boolean }) {
  const [view, setView] = useState<TasteView | null>(null);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(editing);
  const [confirm, setConfirm] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [said, setSaid] = useState<{ text: string; bad?: true } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const online = useOnline();
  const off = busy || !online;

  useEffect(() => {
    let live = true;
    void memberFetch(PATH, TasteView).then((r) => {
      if (!live) return;
      if (r.ok) setView(r.data);
      else if (r.status === 401) window.location.assign(signInFor('/account/taste'));
      else setFailed(true);
    });
    return () => {
      live = false;
    };
  }, [tick]);

  /** One write; the page shows the server's answer, never a guess. */
  const run = async (body: PutTaste | null, done: string = C.saved): Promise<boolean> => {
    setBusy(true);
    setSaid(null);
    const r = await memberFetch(
      PATH,
      TasteView,
      body ? { method: 'PUT', body } : { method: 'DELETE' },
    );
    setBusy(false);
    if (r.ok) setView(r.data);
    setSaid(r.ok ? { text: done } : { text: C.saveFailed, bad: true });
    return r.ok;
  };
  const leaveEdit = () => {
    setEdit(false);
    heading.current?.focus();
  };

  const head = (
    <>
      <h1 ref={heading} tabIndex={-1} className="t-title-1">
        {C.title}
      </h1>
      <p className={account.muted}>{C.privacy}</p>
    </>
  );
  if (!view)
    return (
      <div className={account.page}>
        {head}
        {failed ? (
          <ErrorPanel
            title={C.loadFailed}
            onRetry={() => {
              setFailed(false);
              setTick((t) => t + 1);
            }}
          />
        ) : (
          <RowSkeleton label="Loading your taste" />
        )}
      </div>
    );

  const t = view.taste;
  const styleName = (slug: string) =>
    view.options.styles.find((s) => s.slug === slug)?.name ?? slug;
  const seenRoom = (room: string) => {
    const known = TasteRoom.safeParse(room);
    return known.success ? roomName(known.data) : room;
  };
  const chip = (key: string, label: string, name: string, onRemove: () => void) => (
    <li key={key}>
      <button
        type="button"
        className={styles.chip}
        aria-label={name}
        disabled={off}
        onClick={onRemove}
      >
        <span>{label}</span>
        <Icon name="close" size={16} />
      </button>
    </li>
  );
  const pick = (key: string, label: string, body: PutTaste) =>
    chip(key, label, `Remove ${label}`, () => {
      const left = (body.rooms ?? t.rooms).length + (body.styles ?? t.styles).length;
      if ((body.rooms || body.styles) && left > 0 && left < TASTE_MIN_PICKS)
        return setSaid({ text: C.keepThree, bad: true });
      void run(body);
    });
  const again = (key: string, label: string, undo: NonNullable<PutTaste['undo_see_fewer']>) =>
    chip(key, label, `See ${label} again`, () => void run({ undo_see_fewer: undo }));
  const professional = t.role === 'professional';
  const line = (
    <p role={said?.bad ? 'alert' : 'status'} className={said ? undefined : 'visually-hidden'}>
      {said?.text}
    </p>
  );

  return (
    <div className={account.page} data-testid="your-taste">
      {head}
      {edit ? (
        <TasteForm
          view={view}
          off={off}
          onCancel={() => {
            setSaid(null);
            leaveEdit();
          }}
          onSave={(body) => void run(body).then((ok) => ok && leaveEdit())}
        />
      ) : (
        <>
          <Group title="Rooms">
            {t.rooms.map((r) => pick(r, roomName(r), { rooms: t.rooms.filter((x) => x !== r) }))}
          </Group>
          <Group title="Styles">
            {t.styles.map((s) =>
              pick(s, styleName(s), { styles: t.styles.filter((x) => x !== s) }),
            )}
          </Group>
          {professional ? (
            <Group title="What you do">
              {t.trades.map((s) =>
                pick(s, view.options.trades.find((o) => o.slug === s)?.name ?? s, {
                  trades: t.trades.filter((x) => x !== s),
                }),
              )}
            </Group>
          ) : null}
          <Group title="City">
            {t.city_name ? [pick('city', t.city_name, { city_slug: null })] : []}
          </Group>
          {professional ? null : (
            <Group title="Budget feel">
              {t.budget_band ? [pick('budget', BUDGETS[t.budget_band], { budget_band: null })] : []}
            </Group>
          )}
          {t.see_fewer.styles.length + t.see_fewer.rooms.length > 0 ? (
            <Group title="You see fewer of">
              {[
                ...t.see_fewer.styles.map((s) => again(`s-${s}`, styleName(s), { styles: [s] })),
                ...t.see_fewer.rooms.map((r) =>
                  again(`r-${r}`, seenRoom(r), { rooms: [r as TasteRoom] }),
                ),
              ]}
            </Group>
          ) : null}
        </>
      )}
      {line}
      {online ? null : <p className={account.muted}>{C.offline}</p>}
      {edit ? null : (
        <div className={account.actions}>
          <button
            type="button"
            className={buttonClass('primary')}
            disabled={off}
            onClick={() => {
              setSaid(null);
              setEdit(true);
            }}
          >
            {C.change}
          </button>
          <button
            type="button"
            className={buttonClass('tertiary')}
            disabled={off}
            onClick={() => {
              setResetError(null);
              setConfirm(true);
            }}
          >
            {C.reset}
          </button>
        </div>
      )}
      <Dialog
        open={confirm}
        destructive
        title={C.resetTitle}
        body={C.resetBody}
        confirmLabel="Reset"
        confirmLoadingLabel="Resetting"
        submitting={busy && confirm}
        error={resetError}
        onClose={() => setConfirm(false)}
        onConfirm={() => {
          setResetError(null);
          void run(null, C.resetDone).then((ok) =>
            ok ? setConfirm(false) : setResetError(C.saveFailed),
          );
        }}
      />
    </div>
  );
}

/** "Change my picks": rooms and styles, then the city, then the budget feel or the trades. */
function TasteForm({
  view,
  off,
  onSave,
  onCancel,
}: {
  view: TasteView;
  off: boolean;
  onSave: (body: PutTaste) => void;
  onCancel: () => void;
}) {
  const { taste: t, options } = view;
  const professional = t.role === 'professional';
  const [rooms, setRooms] = useState(t.rooms);
  const [picked, setPicked] = useState(t.styles);
  const [trades, setTrades] = useState(t.trades);
  const [city, setCity] = useState(t.city_slug ?? '');
  const [budget, setBudget] = useState<TasteBudgetBand | ''>(t.budget_band ?? '');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSave({
      rooms,
      styles: picked,
      city_slug: city || null,
      ...(professional ? { trades } : { budget_band: budget || null }),
      onboarding: 'done',
    });
  };
  return (
    <form className={styles.form} onSubmit={submit}>
      <InterestPicker
        options={options}
        rooms={rooms}
        styles={picked}
        onChange={(next) => {
          if (next.rooms) setRooms(next.rooms);
          if (next.styles) setPicked(next.styles);
        }}
      />
      {professional && options.trades.length > 0 ? (
        <fieldset className={`${site.hero} ${site.group}`}>
          <legend className="t-title-2">What you do</legend>
          {options.trades.map((o) => (
            <label key={o.slug} className={site.pickRow}>
              <input
                type="checkbox"
                checked={trades.includes(o.slug)}
                disabled={!trades.includes(o.slug) && trades.length >= TASTE_MAX_PICKS}
                onChange={(e) =>
                  setTrades((l) =>
                    e.target.checked ? [...l, o.slug] : l.filter((x) => x !== o.slug),
                  )
                }
              />
              <span className="t-title-3">{o.name}</span>
            </label>
          ))}
        </fieldset>
      ) : null}
      <div className={styles.field}>
        <label htmlFor="taste-city">City</label>
        <select
          id="taste-city"
          className={`${site.searchInput} ${site.stacked}`}
          value={city}
          onChange={(e) => setCity(e.target.value)}
        >
          <option value="">Not set</option>
          {options.cities.map((c) => (
            <option key={c.slug} value={c.slug}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      {professional ? null : (
        <div className={styles.field}>
          <label htmlFor="taste-budget">Budget feel</label>
          <select
            id="taste-budget"
            className={`${site.searchInput} ${site.stacked}`}
            value={budget}
            onChange={(e) => setBudget(e.target.value as TasteBudgetBand | '')}
          >
            <option value="">Not set</option>
            {(Object.keys(BUDGETS) as TasteBudgetBand[]).map((b) => (
              <option key={b} value={b}>
                {BUDGETS[b]}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className={account.actions}>
        <button
          type="submit"
          className={buttonClass('primary')}
          disabled={off || rooms.length + picked.length < TASTE_MIN_PICKS}
        >
          {WELCOME_COPY.intent.save}
        </button>
        <button type="button" className={buttonClass('tertiary')} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
