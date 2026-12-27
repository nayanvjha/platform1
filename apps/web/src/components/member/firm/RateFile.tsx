'use client';

import {
  formatInr,
  QUOTATION_UNIT_LABEL,
  QuotationUnit,
  RATE_FILE_COLUMN_TEXT,
  RATE_FILE_MAX_BYTES,
  RateFileColumn,
  RateRowQuestion,
  RateRowRefusal,
  type FirmRateBook,
  type RateFileCheck,
  type RateFileCheckBody,
  type RateFileDefaults,
  type RateFileRow,
  type RateRowDecision,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { CheckboxField, Field, SelectField } from '@tatva/ui-web/ui/Field';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import styles from '../quote.module.css';
import own from './firm-rates.module.css';
import { paiseOf, rateFileProblem, type RatesApi } from './rates-api';

const SHOWN = 40;
const QUESTIONS = new Set<string>(RateRowQuestion.options);
const REFUSED = new Set<string>(RateRowRefusal.options);
const YES: Record<RateRowQuestion, string> = {
  formula: 'Use the value the formula gave',
  hidden: 'Use this hidden row',
  struck_out: 'Use it although it is crossed out',
  comment: 'Use it, the comment does not change the rate',
  total_row: 'It is an item, not a total',
  gst_unusual: 'This GST rate is right',
  big_change: 'The new rate is right',
};
const today = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

const base64 = async (file: File) => {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};

type Asked = Omit<RateFileCheckBody, 'decisions'> & { decisions: RateRowDecision[] };

/**
 * Load a rate file, see every row it has, settle the doubtful ones and save the rest as a
 * version. Each answer sends the file to the server again, so what is shown is always the server's
 * own reading. Nothing is saved before the last button.
 */
export function RateFile({
  api,
  next,
  onSaved,
}: {
  api: RatesApi;
  next: number;
  onSaved: (book: FirmRateBook) => void;
}) {
  const id = useId();
  const [asked, setAsked] = useState<Asked | null>(null);
  const [seen, setSeen] = useState<RateFileCheck | null>(null);
  /** An answer on one row leaves the rest usable; a change to the whole file or a save does not. */
  const [pending, setPending] = useState<'row' | 'file' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const turn = useRef(0);
  /** The last answers the server took, to go back to when it does not take the next. */
  const taken = useRef<Asked | null>(null);
  const held = useRef<Element | null>(null);
  const busy = pending === 'file';
  /** How many ready rows are on the page, and which rows the person said they have read. */
  const [open, setOpen] = useState(SHOWN);
  const [read, setRead] = useState<string | null>(null);

  // A field that was switched off for a moment gives the keyboard back to the person in it.
  useEffect(() => {
    if (pending === 'file') return;
    const el = held.current;
    held.current = null;
    if (el instanceof HTMLElement && el.isConnected && document.activeElement === document.body)
      el.focus();
  }, [pending]);

  const ask = async (body: Asked, about: 'row' | 'file' = 'file') => {
    const mine = ++turn.current;
    if (about === 'file') held.current = document.activeElement;
    setPending(about);
    setError(null);
    // Each answer shows at once; the counts and the rows wait for the server.
    setAsked(body);
    const r = await api.check(body);
    // Only the newest question counts.
    if (turn.current !== mine) return;
    setPending(null);
    if (!r.ok) {
      setAsked(taken.current);
      return setError(rateFileProblem(r));
    }
    taken.current = body;
    setSeen(r.data);
  };
  const choose = async (file: File | undefined) => {
    turn.current += 1;
    taken.current = null;
    setPending(null);
    setSeen(null);
    setAsked(null);
    setError(null);
    setOpen(SHOWN);
    setRead(null);
    if (!file) return;
    if (file.size > RATE_FILE_MAX_BYTES)
      return setError('That file is over 1 MB. Save only the rates sheet and try again.');
    await ask({ file_name: file.name, file_base64: await base64(file), decisions: [] });
  };
  /** What was said of the whole file; the columns as found are kept beside it. */
  const change = (more: Partial<Asked>, about: 'row' | 'file' = 'file') =>
    void ask(
      {
        ...asked!,
        header_row: seen!.header_row,
        columns: seen!.columns,
        defaults: seen!.defaults,
        ...more,
      },
      about,
    );
  const decide = (d: RateRowDecision) =>
    change({ decisions: [...asked!.decisions.filter((x) => x.row !== d.row), d] }, 'row');

  return (
    <section className={styles.stack} aria-labelledby={`${id}-title`}>
      <div className={styles.tight}>
        <h2 id={`${id}-title`} className="t-title-2">
          Load a rate file
        </h2>
        <p className={styles.muted}>
          A CSV or Excel file with one item in each row. You see every row before anything is saved.
          Tatva does not keep the file.
        </p>
      </div>
      <div className={own.pick}>
        <label htmlFor={`${id}-file`}>Rate file</label>
        <input
          id={`${id}-file`}
          type="file"
          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(e) => void choose(e.target.files?.[0])}
        />
      </div>
      {error ? <p role="alert">{error}</p> : null}
      <p role="status" className={styles.muted}>
        {pending ? 'Reading the file' : ''}
      </p>
      {seen && asked ? (
        <>
          <Columns seen={seen} busy={busy} onChange={change} />
          <Rows
            seen={seen}
            decisions={asked.decisions}
            busy={busy}
            onDecide={decide}
            open={open}
            onOpen={() => setOpen(open + 200)}
          />
          <Confirm
            key={seen.sha256}
            seen={seen}
            next={next}
            busy={pending !== null}
            open={open}
            onOpen={() => setOpen(Infinity)}
            read={read === readyText(seen)}
            onRead={(yes) => setRead(yes ? readyText(seen) : null)}
            save={async (named) => {
              setPending('file');
              setError(null);
              const r = await api.create({
                ...asked,
                header_row: seen.header_row,
                columns: seen.columns,
                defaults: seen.defaults,
                ...named,
                expect: {
                  sha256: seen.sha256,
                  latest_version: seen.latest_version,
                  ready: seen.counts.ready,
                  out: outOf(seen),
                },
              });
              setPending(null);
              if (r.ok) return onSaved(r.data);
              if (r.details.reason === 'check_again') await ask(asked);
              setError(rateFileProblem(r));
            }}
          />
        </>
      ) : null}
    </section>
  );
}

const outOf = (c: RateFileCheck) => c.counts.choice + c.counts.refused + c.counts.left_out;
/** The ready rows as the person reads them: when one changes, it has not been read yet. */
const readyText = (c: RateFileCheck) =>
  JSON.stringify(
    c.rows
      .filter((r) => r.state === 'ready')
      .map((r) => [r.row, r.name, r.spec, r.unit, r.stated_paise, r.rate_paise, gstText(r)]),
  );
const UNSAID: RateFileDefaults = { unit: null, gst_percent: null, gst_included: null };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Columns({
  seen,
  busy,
  onChange,
}: {
  seen: RateFileCheck;
  busy: boolean;
  onChange: (more: Partial<Asked>) => void;
}) {
  const { columns, headings, defaults, heading_says: says } = seen;
  const has = (code: string) => seen.rows.some((r) => r.issues.some((i) => i.code === code));
  const needs = {
    unit: has('unit_missing') || defaults.unit !== null,
    gst: has('gst_missing') || defaults.gst_percent !== null,
    included: has('gst_included_missing') || defaults.gst_included !== null,
  };
  const setDefault = (d: Partial<RateFileDefaults>) =>
    onChange({ defaults: { ...defaults, ...d } });
  return (
    <section className={styles.summary} aria-labelledby="columns-title">
      <h3 id="columns-title" className="t-title-3">
        What each column holds
      </h3>
      <p className={styles.muted}>
        {seen.header_row === null
          ? 'No row with column names was found. Say what each column holds.'
          : `The column names are in row ${seen.header_row}. Change any that is wrong.`}
      </p>
      {seen.rate_columns.length > 1 ? (
        <p>
          <strong>{plural(seen.rate_columns.length, 'column')} could be the rate.</strong> Check
          that the right one is chosen.
        </p>
      ) : null}
      <div className={own.fields}>
        {seen.sheets.length > 1 ? (
          <SelectField
            label="Sheet"
            disabled={busy}
            value={seen.sheet}
            onChange={(e) =>
              onChange({
                sheet: Number(e.target.value),
                header_row: undefined,
                columns: undefined,
                defaults: UNSAID,
                decisions: [],
              })
            }
          >
            {seen.sheets.map((s, i) => (
              <option key={i} value={i}>
                {s.name}
                {s.hidden ? ' (hidden)' : ''}
              </option>
            ))}
          </SelectField>
        ) : null}
        {RateFileColumn.options.map((c) => (
          <SelectField
            key={c}
            label={RATE_FILE_COLUMN_TEXT[c]}
            disabled={busy}
            value={columns[c] ?? ''}
            onChange={(e) => {
              const { [c]: _old, ...rest } = columns;
              onChange({
                // Another column has another heading, so what was said of the old one is gone.
                defaults: {
                  ...defaults,
                  rupees_each: c === 'rate' ? undefined : defaults.rupees_each,
                },
                columns: e.target.value === '' ? rest : { ...rest, [c]: Number(e.target.value) },
                decisions: [],
              });
            }}
          >
            <option value="">{c === 'name' || c === 'rate' ? 'Choose the column' : 'None'}</option>
            {headings.map((h) => (
              <option key={h.column} value={h.column}>
                {h.text || `Column ${h.column + 1}`}
                {h.example ? `: ${h.example.slice(0, 30)}` : ''}
                {h.hidden ? ' (hidden)' : ''}
              </option>
            ))}
          </SelectField>
        ))}
      </div>
      {seen.notes.length && (has('rate_heading') || defaults.rupees_each) ? (
        <div data-testid="rate-notes">
          <p>
            <strong>Read what else the file says.</strong> Tatva does not judge what these lines do
            to the rates.
          </p>
          <ul className={own.why}>
            {seen.notes.map((n) => (
              <li key={n.row}>
                Row {n.row}: {n.text}
              </li>
            ))}
          </ul>
          {seen.note_count > seen.notes.length ? (
            <p>{plural(seen.note_count - seen.notes.length, 'more line')} in the file itself.</p>
          ) : null}
        </div>
      ) : null}
      {has('rate_heading') || defaults.rupees_each ? (
        <CheckboxField
          label={`The numbers under "${headings.find((h) => h.column === columns.rate)?.text ?? 'the rate'}" are today's rates in rupees for one unit, and no note in the file changes them`}
          checked={defaults.rupees_each === true}
          disabled={busy}
          onChange={(e) => setDefault({ rupees_each: e.target.checked ? true : undefined })}
        />
      ) : null}
      {needs.unit || needs.gst || needs.included ? (
        <>
          <h4 className="t-title-3">For rows that do not say it</h4>
          <div className={own.fields}>
            {needs.unit ? (
              <SelectField
                label="Unit"
                disabled={busy}
                value={defaults.unit ?? ''}
                {...(says.unit
                  ? { helper: `The rate column says ${QUOTATION_UNIT_LABEL[says.unit]}.` }
                  : {})}
                onChange={(e) => setDefault({ unit: (e.target.value || null) as never })}
              >
                <UnitOptions none="Not said" />
              </SelectField>
            ) : null}
            {needs.gst ? (
              <Typed
                label="GST percent"
                value={defaults.gst_percent === null ? '' : String(defaults.gst_percent)}
                disabled={busy}
                helper={says.gst_percent === null ? '' : `The heading says ${says.gst_percent}%.`}
                read={percentOf}
                bad="Type a percent from 0 to 40."
                clear={() => setDefault({ gst_percent: null })}
                onValue={(gst_percent) => setDefault({ gst_percent })}
              />
            ) : null}
            {needs.included ? (
              <SelectField
                label="Is GST in these rates?"
                disabled={busy}
                value={defaults.gst_included === null ? '' : String(defaults.gst_included)}
                {...(says.gst_included === null
                  ? {}
                  : { helper: `The heading says ${says.gst_included ? 'with' : 'without'} GST.` })}
                onChange={(e) =>
                  setDefault({
                    gst_included: e.target.value === '' ? null : e.target.value === 'true',
                  })
                }
              >
                <IncludedOptions />
              </SelectField>
            ) : null}
          </div>
        </>
      ) : null}
    </section>
  );
}

const UnitOptions = ({ none }: { none: string }) => (
  <>
    <option value="">{none}</option>
    {QuotationUnit.options.map((u) => (
      <option key={u} value={u}>
        {QUOTATION_UNIT_LABEL[u]}
      </option>
    ))}
  </>
);
const IncludedOptions = () => (
  <>
    <option value="">Not said</option>
    <option value="false">No, GST is added on top</option>
    <option value="true">Yes, GST is in the rate</option>
  </>
);
const percentOf = (t: string) => {
  const n = Number(t.replace('%', '').trim());
  return t.trim() && /^\d{1,2}(\.\d{1,2})?%?$/.test(t.trim()) && n <= 40 ? n : null;
};

/** A typed answer is sent when the person leaves the box or presses Enter, not at each letter. */
function Typed<T>({
  label,
  value,
  helper,
  bad,
  read,
  disabled,
  clear,
  onValue,
}: {
  label: string;
  value: string;
  helper?: string;
  bad: string;
  read: (text: string) => T | null;
  disabled: boolean;
  clear?: () => void;
  onValue: (v: T) => void;
}) {
  const [text, setText] = useState(value);
  const [wrong, setWrong] = useState(false);
  const send = () => {
    // "4,500" and "4500" are one answer: leaving the box does not send it a second time.
    if (text.trim() === value.trim() || (value && read(text) === read(value))) return;
    if (!text.trim() && clear) return clear();
    const v = read(text);
    setWrong(v === null);
    if (v !== null) onValue(v);
  };
  return (
    <Field
      label={label}
      value={text}
      readOnly={disabled}
      {...(helper ? { helper } : {})}
      error={wrong ? bad : null}
      onChange={(e) => {
        setText(e.target.value);
        setWrong(false);
      }}
      onBlur={send}
      onKeyDown={(e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        send();
      }}
    />
  );
}

function Rows({
  seen,
  decisions,
  busy,
  onDecide,
  open,
  onOpen,
}: {
  seen: RateFileCheck;
  decisions: RateRowDecision[];
  busy: boolean;
  onDecide: (d: RateRowDecision) => void;
  open: number;
  onOpen: () => void;
}) {
  const [asks, setAsks] = useState(SHOWN);
  const said = new Map(decisions.map((d) => [d.row, d]));
  // A row that was answered stays in its place, so the answer can be taken back.
  const doubtful = seen.rows.filter((r) => r.state !== 'ready' || said.has(r.row));
  const ready = seen.rows.filter((r) => r.state === 'ready');
  const c = seen.counts;
  return (
    <>
      <section className={styles.stack} aria-labelledby="doubts-title">
        <dl className={own.counts} data-testid="rate-counts">
          <div>
            <dt>{c.ready === 1 ? 'row is ready' : 'rows are ready'}</dt>
            <dd>{c.ready}</dd>
          </div>
          <div>
            <dt>{c.choice === 1 ? 'row needs an answer' : 'rows need an answer'}</dt>
            <dd>{c.choice}</dd>
          </div>
          <div>
            <dt>{c.refused === 1 ? 'row has no usable rate' : 'rows have no usable rate'}</dt>
            <dd>{c.refused}</dd>
          </div>
          <div>
            <dt>left out by you</dt>
            <dd>{c.left_out}</dd>
          </div>
        </dl>
        {doubtful.length > 0 ? (
          <div className={styles.tight}>
            <h3 id="doubts-title" className="t-title-3">
              Rows to look at
            </h3>
            <p className={styles.muted}>
              Tatva does not guess. A row you do not answer stays out of the version.
            </p>
            <ul className={own.asks} data-testid="rate-doubts">
              {doubtful.slice(0, asks).map((r) => (
                <Doubt
                  key={r.row}
                  row={r}
                  said={said.get(r.row) ?? { row: r.row }}
                  busy={busy}
                  onDecide={onDecide}
                />
              ))}
            </ul>
            <More left={doubtful.length - asks} onMore={() => setAsks(asks + 100)} />
          </div>
        ) : (
          <p id="doubts-title">Every row is clear.</p>
        )}
      </section>
      {ready.length > 0 ? (
        <section className={styles.tight} aria-labelledby="ready-title">
          <h3 id="ready-title" className="t-title-3">
            Rows that are ready
          </h3>
          <div className={own.scroll}>
            <table className={own.table} data-testid="rate-ready">
              <thead>
                <tr>
                  <th scope="col">Row</th>
                  <th scope="col">Item</th>
                  <th scope="col" className={own.num}>
                    In the file
                  </th>
                  <th scope="col" className={own.num}>
                    Before GST
                  </th>
                  <th scope="col">GST</th>
                  <th scope="col" className={own.num}>
                    Rate now
                  </th>
                </tr>
              </thead>
              <tbody>
                {ready.slice(0, open).map((r) => (
                  <tr key={r.row}>
                    <td data-label="Row">{r.row}</td>
                    <td>
                      {r.name}
                      {r.spec ? <span className={styles.small}> {r.spec}</span> : null}
                    </td>
                    <td className={own.num} data-label="In the file">
                      {formatInr(r.stated_paise!)} per {QUOTATION_UNIT_LABEL[r.unit!]}
                    </td>
                    <td className={own.num} data-label="Before GST">
                      {formatInr(r.rate_paise!)}
                    </td>
                    <td data-label="GST">{gstText(r)}</td>
                    <td className={own.num} data-label="Rate now">
                      {r.was_paise === null
                        ? 'New'
                        : r.was_paise === r.rate_paise
                          ? 'Same'
                          : formatInr(r.was_paise)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <More left={ready.length - open} onMore={onOpen} />
        </section>
      ) : null}
    </>
  );
}

const More = ({ left, onMore }: { left: number; onMore: () => void }) =>
  left > 0 ? (
    <div>
      <button type="button" className={buttonClass('secondary')} onClick={onMore}>
        Show more ({left} left)
      </button>
    </div>
  ) : null;

export const gstText = (r: Pick<RateFileRow, 'tax_treatment' | 'tax_rate_percent'>) =>
  r.tax_treatment === 'taxable'
    ? `${r.tax_rate_percent}%`
    : r.tax_treatment === 'exempt'
      ? 'Exempt'
      : 'No GST';

function Doubt({
  row: r,
  said,
  busy,
  onDecide,
}: {
  row: RateFileRow;
  said: RateRowDecision;
  busy: boolean;
  onDecide: (d: RateRowDecision) => void;
}) {
  const codes = new Set<string>(r.issues.map((i) => i.code));
  const any = (...c: string[]) => c.some((x) => codes.has(x));
  const w = r.written;
  const cells = [w.rate && `rate ${w.rate}`, w.unit && `unit ${w.unit}`, w.gst && `GST ${w.gst}`]
    .filter(Boolean)
    .join(', ');
  const uses = [
    ...r.issues.map((i) => i.code).filter((c): c is RateRowQuestion => QUESTIONS.has(c)),
    ...(said.use ?? []),
  ];
  const name = r.name || 'No name';
  const label = (what: string) => `${what} for row ${r.row}`;
  return (
    <li className={own.ask}>
      <div>
        <p>
          <span className={styles.small}>Row {r.row}. </span>
          <strong>{name}</strong>
        </p>
        <p className={styles.small}>{cells ? `In the file: ${cells}` : 'No other cells'}</p>
        {r.state === 'left_out' ? (
          <p>You left this row out.</p>
        ) : r.state === 'ready' ? (
          <p>
            Ready: {formatInr(r.rate_paise!)} before GST, per {QUOTATION_UNIT_LABEL[r.unit!]}
          </p>
        ) : (
          <ul className={own.why}>
            {r.issues.map((i) => (
              <li key={i.code}>
                {i.text}
                {i.other_row !== null ? ` See row ${i.other_row}.` : ''}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className={own.answer}>
        {r.state === 'left_out' ? null : (
          <>
            {[...new Set(uses)].map((q) => (
              <CheckboxField
                key={q}
                label={`${YES[q]} (row ${r.row})`}
                checked={said.use?.includes(q) ?? false}
                disabled={busy}
                onChange={(e) =>
                  onDecide({
                    ...said,
                    use: e.target.checked
                      ? [...(said.use ?? []), q]
                      : (said.use ?? []).filter((x) => x !== q),
                  })
                }
              />
            ))}
            {any(
              'name_missing',
              'name_merged',
              'name_formula',
              'name_long',
              'name_contact',
              'name_unclear',
              'same_item',
            ) || said.name !== undefined ? (
              <Typed
                label={label('Name')}
                value={said.name ?? ''}
                disabled={busy}
                bad="Type a name of up to 120 letters."
                read={(t) => (t.trim().length <= 120 ? t.trim() || null : null)}
                onValue={(v) => onDecide({ ...said, name: v })}
              />
            ) : null}
            {any('unit_missing', 'unit_unknown', 'unit_differs') || said.unit !== undefined ? (
              <SelectField
                label={label('Unit')}
                disabled={busy}
                value={said.unit ?? ''}
                onChange={(e) => {
                  const { unit: _old, ...rest } = said;
                  onDecide(
                    e.target.value ? { ...rest, unit: e.target.value as QuotationUnit } : rest,
                  );
                }}
              >
                <UnitOptions none="Choose the unit" />
              </SelectField>
            ) : null}
            {any('rate_unclear', 'rate_heading', 'rate_shown') ||
            r.issues.some((i) => REFUSED.has(i.code) && i.code !== 'same_row') ||
            said.rate_paise !== undefined ? (
              <Typed
                label={label('Rate in rupees')}
                value={said.rate_paise === undefined ? '' : String(said.rate_paise / 100)}
                disabled={busy}
                bad="Type an amount in rupees, more than 0."
                read={paiseOf}
                onValue={(rate_paise) => onDecide({ ...said, rate_paise })}
              />
            ) : null}
            {any('gst_missing', 'gst_unclear') || said.gst_percent !== undefined ? (
              <Typed
                label={label('GST percent')}
                value={said.gst_percent === undefined ? '' : String(said.gst_percent)}
                disabled={busy}
                bad="Type a percent from 0 to 40."
                read={percentOf}
                onValue={(gst_percent) => onDecide({ ...said, gst_percent })}
              />
            ) : null}
            {any('gst_included_missing', 'gst_included_unclear') ||
            said.gst_included !== undefined ? (
              <SelectField
                label={`Is GST in the rate of row ${r.row}?`}
                disabled={busy}
                value={said.gst_included === undefined ? '' : String(said.gst_included)}
                onChange={(e) => {
                  const { gst_included: _old, ...rest } = said;
                  onDecide(
                    e.target.value ? { ...rest, gst_included: e.target.value === 'true' } : rest,
                  );
                }}
              >
                <IncludedOptions />
              </SelectField>
            ) : null}
          </>
        )}
        <CheckboxField
          label={`Leave row ${r.row} out`}
          checked={said.leave_out === true}
          disabled={busy}
          onChange={(e) => {
            const { leave_out: _old, ...rest } = said;
            onDecide(e.target.checked ? { ...rest, leave_out: true } : rest);
          }}
        />
      </div>
    </li>
  );
}

type Named = { name: string; city: string | null; starts_on: string; ends_on: string };

function Confirm({
  seen,
  next,
  busy,
  open,
  onOpen,
  read,
  onRead,
  save,
}: {
  seen: RateFileCheck;
  next: number;
  busy: boolean;
  open: number;
  onOpen: () => void;
  read: boolean;
  onRead: (yes: boolean) => void;
  save: (named: Named) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState('');
  const [wrong, setWrong] = useState<string | null>(null);
  const out = outOf(seen);
  const ready = seen.counts.ready;
  const unseen = Math.max(0, seen.rows.filter((r) => r.state === 'ready').length - open);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const bad = !name.trim()
      ? 'Name these rates.'
      : !from || !to
        ? 'Choose the first and the last day of these rates.'
        : to < from
          ? 'The last day is before the first day.'
          : to < today()
            ? 'The last day has already passed.'
            : !read
              ? 'Read the rows that are ready, then tick the box.'
              : null;
    setWrong(bad);
    if (!bad)
      void save({ name: name.trim(), city: city.trim() || null, starts_on: from, ends_on: to });
  };
  return (
    <form className={styles.summary} aria-labelledby="save-title" noValidate onSubmit={submit}>
      <h3 id="save-title" className="t-title-3">
        Save as version {next}
      </h3>
      {seen.same_file_version !== null ? (
        <p>
          <strong>
            You have loaded this very file before, as version {seen.same_file_version}.
          </strong>
        </p>
      ) : null}
      <p>
        {plural(ready, 'rate')} will be saved
        {out > 0 ? `, and ${plural(out, 'row')} will stay out` : ''}. Quotes you have already made
        keep the rates they have.
      </p>
      <div className={own.fields}>
        <Field
          label="Name"
          placeholder="Gurugram rates"
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
        />
        <Field
          label="City (optional)"
          value={city}
          maxLength={60}
          onChange={(e) => setCity(e.target.value)}
        />
        <Field
          label="First day"
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <Field
          label="Last day"
          type="date"
          value={to}
          min={from || undefined}
          helper="After this day a new quote says “Rate needed”."
          onChange={(e) => setTo(e.target.value)}
        />
      </div>
      {unseen > 0 ? (
        <div className={styles.tight}>
          <p>{plural(unseen, 'ready row')} above cannot be seen yet.</p>
          <div>
            <button type="button" className={buttonClass('secondary')} onClick={onOpen}>
              Show every ready row
            </button>
          </div>
        </div>
      ) : ready > 0 ? (
        <CheckboxField
          label={`I have read the ${plural(ready, 'row')} that will be saved. Each name says which item it is, and each rate is right`}
          checked={read}
          disabled={busy}
          onChange={(e) => onRead(e.target.checked)}
        />
      ) : null}
      {wrong ? <p role="alert">{wrong}</p> : null}
      <div>
        <button
          type="submit"
          className={buttonClass('primary')}
          disabled={busy || ready === 0}
          data-testid="save-rates"
        >
          {ready === 0 ? 'No row is ready yet' : `Save ${plural(ready, 'rate')}`}
        </button>
      </div>
    </form>
  );
}
