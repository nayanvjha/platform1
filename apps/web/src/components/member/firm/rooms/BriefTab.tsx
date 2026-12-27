'use client';

import type { BriefRow, ClientBrief, Correction, FactValues, Side } from '../../../room-view/types';
import { Button } from '@tatva/ui-web/ui/Button';
import { SelectField, TextAreaField } from '@tatva/ui-web/ui/Field';
import { useRef, useState, type ReactNode } from 'react';
import { said, side as wallSize } from '../../../room/room-model';
import { BEDS, feet, FROM, HOLDS, PIECES, ROW, WALLS, word } from './brief-words';
import styles from './rooms.module.css';

type Walls = Record<'door' | 'window', Side | null>;
type Fix = (c: Correction, walls?: Walls) => void;

/** What the client needs: every line with their own words beside it, each one open to correction. */
export function BriefTab({
  brief,
  version,
  busy,
  readOnly,
  onFix,
  onMessage,
  onDesign,
}: {
  brief: ClientBrief;
  /** The version in front, or null before the first design. */
  version: number | null;
  busy: boolean;
  readOnly: boolean;
  /** Settles when the correction is in the brief, or did not go through. */
  onFix: (c: Correction, walls?: Walls) => Promise<void>;
  onMessage: (text: string) => void;
  onDesign: () => void;
}) {
  const [more, setMore] = useState('');
  // What was just put right shows at once, while the engine works it into the brief.
  const [mine, setMine] = useState<{ change: Correction; walls?: Walls | undefined }>({
    change: {},
  });
  const under = useRef(0);
  const fix: Fix = (change, walls) => {
    setMine((m) => ({ change: { ...m.change, ...change }, walls: walls ?? m.walls }));
    under.current += 1;
    void onFix(change, walls).finally(() => {
      under.current -= 1;
      if (under.current === 0) setMine({ change: {} });
    });
  };
  const values = Object.fromEntries(
    Object.entries({ ...brief.values, ...mine.change }).filter(([, x]) => x !== null),
  ) as Partial<FactValues>;
  const sized = brief.values.room_width !== undefined && brief.values.room_depth !== undefined;
  const ready = sized && !brief.stops.length;
  return (
    <div className={styles.brief}>
      <section className={styles.said} aria-label="What the client wrote">
        <h2>What the client wrote</h2>
        {brief.messages.length ? (
          brief.messages.map((m, i) => <blockquote key={i}>{m}</blockquote>)
        ) : (
          <p className={styles.quiet}>The client’s words are no longer kept.</p>
        )}
        {readOnly ? null : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!more.trim()) return;
              onMessage(more.trim());
              setMore('');
            }}
          >
            <TextAreaField
              label="Add their next message, or what they told you"
              rows={2}
              maxLength={4_000}
              value={more}
              onChange={(e) => setMore(e.target.value)}
            />
            <Button type="submit" variant="secondary" size="sm" disabled={busy || !more.trim()}>
              Add it to the brief
            </Button>
          </form>
        )}
      </section>

      <section className={styles.needs} aria-label="What Tatva understood">
        <h2>What Tatva understood</h2>
        <p className={styles.quiet}>
          Read by fixed rules, which can miss things. Check each line before you design.
        </p>
        {brief.stops.map((c) => (
          <div key={c.id} className={styles.stop} role="alert">
            <p>{said(c.text)}</p>
            {(readOnly ? [] : c.answers).map((a) => (
              <Button
                key={a.say}
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => onMessage(a.say)}
              >
                {said(a.label)}
              </Button>
            ))}
          </div>
        ))}
        <fieldset className={styles.rows} disabled={readOnly}>
          <legend className="visually-hidden">The brief, line by line</legend>
          {brief.rows.map((r) => (
            <div key={r.id} className={styles.row} data-from={r.from} data-testid={`brief-${r.id}`}>
              <h3>{ROW[r.id]}</h3>
              <div>
                <Edit row={r} values={values} walls={mine.walls} onFix={fix} />
              </div>
              <p className={styles.source}>
                <span>{FROM[r.from]}</span>
                {r.words ? <q>{r.words}</q> : null}
              </p>
            </div>
          ))}
        </fieldset>
        {brief.not_used.length ? (
          <div className={styles.unread}>
            <h3>Not used. Read these yourself</h3>
            <ul>
              {brief.not_used.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {brief.ask.length ? <Ask brief={brief} /> : null}
        {brief.assumed.length && sized ? (
          <div className={styles.unread}>
            <h3>Until you know better, the design assumes</h3>
            <ul>
              {brief.assumed.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {readOnly ? null : (
          <div className={styles.go}>
            {version !== null ? (
              <p className={styles.quiet}>
                {brief.changed
                  ? `The brief has changed since version ${version} was designed.`
                  : `Version ${version} was designed from this brief.`}{' '}
                Every version stays as it is.
              </p>
            ) : ready ? null : (
              <p className={styles.quiet}>
                {sized ? 'Settle the point above first.' : 'Add the room size first.'}
              </p>
            )}
            <Button
              variant={version !== null && !brief.changed ? 'secondary' : 'primary'}
              disabled={!ready}
              loading={busy}
              loadingLabel="Designing"
              onClick={onDesign}
            >
              {version === null ? 'Design this room' : 'Design again from this brief'}
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}

/** Every open question at once, ready to paste into a message. Nothing is sent from here. */
function Ask({ brief }: { brief: ClientBrief }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const text = brief.ask.map((q, i) => `${i + 1}. ${q.text}`).join('\n');
  return (
    <div className={styles.ask} data-testid="ask-client">
      <h3>
        {brief.ask.length === 1 ? 'One question' : `${brief.ask.length} questions`} for the client
      </h3>
      <ol>
        {brief.ask.map((q) => (
          <li key={q.id}>
            {q.text} <span>{q.why}</span>
          </li>
        ))}
      </ol>
      <Button
        variant="secondary"
        size="sm"
        onClick={() =>
          void navigator.clipboard.writeText(text).then(
            () => setCopied(true),
            () => setCopied(false),
          )
        }
      >
        Copy as one message
      </Button>
      {copied === null ? null : (
        <p role="status">
          {copied ? 'Copied. Paste it into your message to the client.' : 'This browser did not allow copying. Select the words instead.'}
        </p>
      )}
    </div>
  ); // prettier-ignore
}

const without = <T extends string>(list: readonly T[], x: T) => list.filter((y) => y !== x);

function Edit({
  row,
  values: v,
  walls,
  onFix,
}: {
  row: BriefRow;
  values: Partial<FactValues>;
  walls: Walls | undefined;
  onFix: Fix;
}) {
  switch (row.id) {
    case 'size':
      return (
        <div className={styles.pair}>
          <Length
            key={`w${v.room_width}`}
            label="Width"
            mm={v.room_width}
            onSet={(room_width) => onFix({ room_width })}
          />
          <Length
            key={`d${v.room_depth}`}
            label="Length"
            mm={v.room_depth}
            onSet={(room_depth) => onFix({ room_depth })}
          />
        </div>
      );
    case 'height':
      return (
        <Length
          key={v.room_height}
          label="Height"
          mm={v.room_height}
          onSet={(room_height) => onFix({ room_height })}
        />
      );
    case 'openings': {
      const at = (kind: 'door' | 'window') =>
        walls ? walls[kind] : (v.openings?.find((o) => o.kind === kind)?.side ?? null);
      const set = (kind: 'door' | 'window', to: string) =>
        onFix({}, { door: at('door'), window: at('window'), [kind]: (to || null) as Side | null });
      return (
        <div className={styles.pair}>
          {(['door', 'window'] as const).map((k) => (
            <SelectField key={k} label={word(k)} value={at(k) ?? ''} onChange={(e) => set(k, e.target.value)}>
              <option value="">Not known</option>
              {WALLS.map(([s, w]) => (
                <option key={s} value={s}>
                  {w}
                </option>
              ))}
            </SelectField>
          ))}
        </div>
      ); // prettier-ignore
    }
    case 'bed':
      return (
        <div className={styles.pair}>
          <Pick
            label="Size"
            value={v.bed ?? ''}
            options={BEDS}
            onSet={(bed) => onFix(bed ? { bed } : { bed: null, bed_keep: null })}
          />
          {v.bed && v.bed !== 'none' ? (
            <label className={styles.tick}>
              <input
                type="checkbox"
                checked={v.bed_keep ?? false}
                onChange={(e) => onFix({ bed_keep: e.target.checked })}
              />
              The client’s own bed, not in the price
            </label>
          ) : null}
        </div>
      );
    case 'pieces':
      return (
        <Chips
          label="To be made"
          all={PIECES}
          on={v.pieces ?? []}
          // Something has to be made, or there is nothing to design.
          onSet={(pieces) => pieces.length && onFix({ pieces })}
        />
      );
    case 'holds':
      return (
        <Chips
          label="Wardrobe must hold"
          all={HOLDS.map((h) => [h, word(h)] as const)}
          on={v.holds ?? []}
          onSet={(holds) => onFix({ holds: holds.length ? holds : null })}
        />
      );
    case 'doors':
      return (
        <div className={styles.pair}>
          <Pick
            label="Kind"
            value={v.doors ?? ''}
            options={[
              ['hinged', 'Hinged'],
              ['sliding', 'Sliding'],
            ]}
            onSet={(doors) => onFix({ doors })}
          />
        </div>
      );
    case 'vastu':
      return (
        <div className={styles.pair}>
          <Pick
            label="Follow it"
            value={v.vastu ?? ''}
            options={[
              ['follow', 'Yes'],
              ['practical', 'Where it is practical'],
              ['off', 'No'],
            ]}
            onSet={(vastu) => onFix({ vastu })}
          />
        </div>
      );
    case 'budget':
      return (
        <Amount key={v.budget} label="Rupees" value={v.budget} min={1_000} max={100_000_000} onSet={(budget) => onFix({ budget })} />
      ); // prettier-ignore
    case 'wardrobe_width':
      return (
        <Amount key={v.wardrobe_width} label="Millimetres" value={v.wardrobe_width || undefined} min={450} max={8_000} onSet={(wardrobe_width) => onFix({ wardrobe_width })} />
      ); // prettier-ignore
    case 'drawers':
      return (
        <Amount key={v.drawers} label="How many" value={v.drawers} min={0} max={30} onSet={(drawers) => onFix({ drawers })} />
      ); // prettier-ignore
    default: {
      const field = row.id;
      const list = v[field] ?? [];
      return list.length ? (
        <Chips
          label={ROW[field]}
          all={list.map((x) => [x, word(x)] as const)}
          on={list}
          onSet={(next) => onFix({ [field]: next })}
        />
      ) : (
        <p className={styles.quiet}>Nothing, as you set it.</p>
      );
    }
  }
}

function Pick<T extends string>({
  label,
  value,
  options,
  onSet,
}: {
  label: string;
  value: string;
  options: readonly (readonly [T, string])[];
  onSet: (v: T | null) => void;
}) {
  return (
    <SelectField label={label} value={value} onChange={(e) => onSet((e.target.value || null) as T | null)}>
      <option value="">Not said</option>
      {options.map(([k, w]) => (
        <option key={k} value={k}>
          {w}
        </option>
      ))}
    </SelectField>
  ); // prettier-ignore
}

function Chips<T extends string>({
  label,
  all,
  on,
  onSet,
}: {
  label: string;
  all: readonly (readonly [T, string])[];
  on: readonly T[];
  onSet: (next: T[]) => void;
}) {
  return (
    <div className={styles.chips} role="group" aria-label={label}>
      {all.map(([k, w]) => (
        <button
          key={k}
          type="button"
          aria-pressed={on.includes(k)}
          onClick={() => onSet(on.includes(k) ? without(on, k) : [...on, k])}
        >
          {w}
        </button>
      ))}
    </div>
  );
}

/** A box that is taken over when the person leaves it or presses Enter. */
function Box({
  label,
  value,
  error,
  unit,
  onChange,
  onDone,
}: {
  label: string;
  value: string;
  error?: boolean;
  unit?: ReactNode;
  onChange: (v: string) => void;
  onDone: () => void;
}) {
  return (
    <label className={styles.box}>
      <span className="visually-hidden">{label}</span>
      <input
        inputMode="decimal"
        value={value}
        aria-invalid={error || undefined}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onDone}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onDone();
          }
        }}
      />
      {unit ? <span aria-hidden>{unit}</span> : null}
    </label>
  );
}

function Length({
  label,
  mm,
  onSet,
}: {
  label: string;
  mm: number | undefined;
  onSet: (mm: number) => void;
}) {
  const start = feet(mm);
  const [at, setAt] = useState(start);
  const [error, setError] = useState<string | null>(null);
  const done = () => {
    if (at.ft === start.ft && at.in === start.in) return setError(null);
    const r = wallSize(at);
    if ('error' in r) return setError(r.error);
    setError(null);
    onSet(r.mm);
  };
  return (
    <div className={styles.length}>
      <span>{label}</span>
      <div>
        <Box label={`${label}, feet`} value={at.ft} unit="ft" error={error !== null} onChange={(ft) => setAt({ ...at, ft })} onDone={done} />
        <Box label={`${label}, inches`} value={at.in} unit="in" error={error !== null} onChange={(i) => setAt({ ...at, in: i })} onDone={done} />
      </div>
      {error ? <p role="alert">{error}</p> : null}
    </div>
  ); // prettier-ignore
}

function Amount({
  label,
  value,
  min,
  max,
  onSet,
}: {
  label: string;
  value: number | undefined;
  min: number;
  max: number;
  onSet: (n: number | null) => void;
}) {
  const start = value === undefined ? '' : value.toLocaleString('en-IN');
  const [text, setText] = useState(start);
  const [error, setError] = useState<string | null>(null);
  const done = () => {
    if (text.trim() === start) return setError(null);
    const plain = text.replace(/[,\s₹]/g, '');
    if (!plain) return onSet(null);
    const n = Number(plain);
    if (!/^\d+$/.test(plain) || n < min || n > max)
      return setError(`Use a number from ${min.toLocaleString('en-IN')} to ${max.toLocaleString('en-IN')}`); // prettier-ignore
    setError(null);
    onSet(n);
  };
  return (
    <div className={styles.length}>
      <span>{label}</span>
      <Box label={label} value={text} error={error !== null} onChange={setText} onDone={done} />
      {error ? <p role="alert">{error}</p> : null}
    </div>
  );
}
