'use client';

import {
  COST_LOT,
  firmRoleCan,
  formatInr,
  unitWords,
  type CostRateFrom,
  type CostRatePut,
  type CostSheet,
  type CostSheetLine,
  type CostSheetRead,
  type CostSwapChoice,
  type CostTry,
  type CostTrySide,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { EmptyState } from '@tatva/ui-web/states/EmptyState';
import { Field, SelectField } from '@tatva/ui-web/ui/Field';
import { Banner } from '@tatva/ui-web/ui/Status';
import Link from 'next/link';
import { Fragment, useCallback, useMemo, useState, type FormEvent } from 'react';
import { dayText } from '@/lib/job-estimate';
import styles from '../quote.module.css';
import spine from '../spine.module.css';
import { costApi, costProblem, firmDesigns, type CostApi } from './cost-api';
import own from './cost.module.css';
import { FIRM_PATHS, firmClient } from './firm-client';
import { paiseOf } from './rates-api';
import { useFirmRead } from './use-firm-read';

/** The designs of a firm, each with the way to its cost. */
export function FirmDesignsPage({ firmId }: { firmId: string }) {
  const { data, wait } = useFirmRead(useCallback(() => firmDesigns(firmId), [firmId]));
  if (!data) return wait;
  const priced = data.data.filter((p) => p.versions > 0);
  return (
    <article className={spine.page} aria-labelledby="designs-title">
      <Link href={FIRM_PATHS.firm(firmId)}>Your firm</Link>
      <h1 id="designs-title" className="t-title-1">
        Designs and their cost
      </h1>
      {priced.length === 0 ? (
        <EmptyState icon="project" title="No design to price yet" headingLevel={2}>
          Choose a design for a client first. Its cost then appears here.
        </EmptyState>
      ) : (
        <ul className={styles.rows}>
          {priced.map((p) => (
            <li key={p.id} className={styles.row}>
              <Link href={FIRM_PATHS.cost(firmId, p.id)} className={styles.source}>
                {p.title}
              </Link>
              <span className={styles.small}>
                {p.versions === 1 ? '1 version' : `${p.versions} versions`}, saved{' '}
                {dayText(p.saved_at)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

export function CostPage({
  firmId,
  projectId,
  proposal,
}: {
  firmId: string;
  projectId: string;
  proposal?: true | undefined;
}) {
  const api = useMemo(() => costApi(firmId, projectId), [firmId, projectId]);
  const { data: firm, wait: firmWait } = useFirmRead(
    useCallback(() => firmClient.get(firmId), [firmId]),
  );
  const { data, wait } = useFirmRead(useCallback(() => api.read(), [api]));
  if (!firm) return firmWait;
  if (!data) return wait;
  return (
    <article className={spine.page} aria-labelledby="cost-title">
      <Link href={FIRM_PATHS.designs(firmId)}>Designs and their cost</Link>
      <CostView
        api={api}
        first={data}
        write={firmRoleCan(firm.role, 'price.write')}
        proposalHref={proposal ? FIRM_PATHS.proposal(firmId, projectId) : undefined}
      />
    </article>
  );
}

const each = (u: string) =>
  u === COST_LOT ? 'for this job' : u === 'nos' ? 'each' : `per ${unitWords(u)}`;
const amount = (l: { quantity: number | null; unit: string }) =>
  l.quantity === null
    ? 'Not counted'
    : l.unit === COST_LOT
      ? 'One amount'
      : `${l.quantity.toLocaleString('en-IN', { maximumFractionDigits: 2 })} ${unitWords(l.unit)}`;
const FROM: Record<CostRateFrom, string> = {
  project: 'Your rate for this project',
  firm: 'Your firm’s rate',
  book: 'Your firm’s rate by front area',
  example: 'Example rate',
  needed: 'Rate needed',
  unknown: 'The plan does not count it',
};
const lines = (n: number) => `${n} ${n === 1 ? 'line' : 'lines'}`;

/** One version's cost. `api` is swapped by the tests and the private preview. */
export function CostView({
  api,
  first,
  write,
  inside = false,
  proposalHref,
}: {
  api: CostApi;
  first: CostSheetRead;
  write: boolean;
  /** On a page that has its own first heading, such as a client's room. */
  inside?: boolean;
  /** Where the newest version becomes a proposal. */
  proposalHref?: string | undefined;
}) {
  const Heading = inside ? 'h2' : 'h1';
  const [{ sheet, swaps }, setData] = useState(first);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const edit = write && sheet.newest;

  const show = async (version: number) => {
    setBusy(true);
    setError(null);
    const r = await api.read(version);
    setBusy(false);
    if (!r.ok) return setError(costProblem(r));
    setOpen(null);
    setSaid('');
    setData(r.data);
  };
  const setRate = async (body: CostRatePut, item: string) => {
    setBusy(true);
    setError(null);
    const r = await api.setRate(body);
    if (r.ok) {
      const what = body.rate_key.endsWith(`|${COST_LOT}`) ? 'amount' : 'rate';
      setData(r.data);
      setOpen(null);
      setSaid(
        `${item}: ${body.rate_paise === null ? `your ${what} is taken away` : `your ${what} is saved`}. The total is now ${formatInr(r.data.sheet.total_paise)}.`,
      );
    } else {
      setError(costProblem(r));
      const now = await api.read(sheet.version);
      if (now.ok) setData(now.data);
    }
    setBusy(false);
  };
  // What the plan does not count shows as a line only where the firm can give one amount for it.
  const counted = sheet.lines.filter((l) => l.from !== 'unknown' || (edit && l.unit === COST_LOT));
  const pieces = [...new Set(counted.map((l) => l.piece))];
  const needed = sheet.lines.filter((l) => l.from === 'needed').length;
  return (
    <>
      <header className={own.head}>
        <div className={styles.tight}>
          <p className={styles.muted}>
            Version {sheet.version}
            {sheet.title ? `: ${sheet.title}` : ''}
          </p>
          <Heading id="cost-title" className="t-title-1" data-testid="cost-total">
            <span className="visually-hidden">Cost of this design: </span>
            {formatInr(sheet.total_paise, { decimals: false })}
          </Heading>
          <p>
            {left(sheet)} {sheet.gst_percent}% GST is included.
          </p>
          {proposalHref && sheet.newest ? (
            <p>
              <Link href={proposalHref} className={buttonClass('primary')}>
                Put this in the proposal
              </Link>
            </p>
          ) : null}
        </div>
        {sheet.versions > 1 ? (
          <SelectField
            label="Version"
            value={String(sheet.version)}
            disabled={busy}
            onChange={(e) => void show(Number(e.target.value))}
          >
            {Array.from({ length: sheet.versions }, (_, i) => (
              <option key={i} value={i + 1}>
                Version {i + 1}
                {i + 1 === sheet.versions ? ', newest' : ''}
              </option>
            ))}
          </SelectField>
        ) : null}
      </header>
      {!sheet.newest ? (
        <Banner
          tone="info"
          title="An earlier version"
          message="It keeps the rates it had. Rates can be changed on the newest version."
        />
      ) : null}
      {sheet.example_lines > 0 ? (
        <Banner
          tone="warning"
          title={`${lines(sheet.example_lines)} on example rates`}
          message={`${formatInr(sheet.example_paise)} before GST stands on rates Tatva made up. They are not market prices.${write ? ' Put in your own before you give a client this price.' : ''}`}
        />
      ) : null}
      {needed > 0 ? (
        <Banner
          tone="warning"
          title={`${lines(needed)} without a rate`}
          message="They are not in the total."
        />
      ) : null}
      <p role="status" className={said ? undefined : 'visually-hidden'}>
        {said}
      </p>
      {error ? <p role="alert">{error}</p> : null}

      {swaps.length > 0 && sheet.newest ? (
        <Material
          // Closed again when the design or a rate changes: what it showed is no longer so.
          key={`${sheet.version} ${sheet.total_paise}`}
          api={api}
          version={sheet.version}
          swaps={swaps}
          write={write}
          ink={!proposalHref}
          onMade={(d) => {
            setData(d);
            setOpen(null);
            setSaid(`Made as version ${d.sheet.version}. Version ${sheet.version} is kept.`);
            window.scrollTo?.({ top: 0 });
          }}
        />
      ) : null}

      <table className={`${own.table} ${own.lines}`} data-testid="cost-lines">
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col" className={own.num}>
              Quantity
            </th>
            <th scope="col" className={own.num}>
              Your rate, before GST
            </th>
            <th scope="col" className={own.num}>
              Amount
            </th>
            {edit ? (
              <th scope="col">
                <span className="visually-hidden">Change the rate</span>
              </th>
            ) : null}
          </tr>
        </thead>
        {pieces.map((piece) => (
          <tbody key={piece}>
            <tr className={own.piece}>
              <th scope="rowgroup" colSpan={3}>
                {piece}
              </th>
              <td className={own.num}>
                {formatInr(sheet.by_piece.find((p) => p.piece === piece)?.amount_paise ?? 0)}
              </td>
              {edit ? <td /> : null}
            </tr>
            {counted
              .filter((l) => l.piece === piece)
              .map((l) => (
                <Fragment key={l.id}>
                  <Line
                    line={l}
                    open={open === l.id}
                    onOpen={
                      edit
                        ? () => {
                            setError(null);
                            setOpen(open === l.id ? null : l.id);
                          }
                        : null
                    }
                  />
                  {open === l.id ? (
                    <tr className={own.edit}>
                      <td colSpan={5}>
                        <RateForm
                          line={l}
                          uses={sheet.lines.filter((x) => x.rate_key === l.rate_key).length}
                          busy={busy}
                          onClose={() => setOpen(null)}
                          onSave={(scope, rate_paise) =>
                            void setRate(
                              {
                                version: sheet.version,
                                rate_key: l.rate_key,
                                scope,
                                rate_paise,
                                was_paise: l.rate_paise,
                              },
                              l.item,
                            )
                          }
                        />
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              ))}
          </tbody>
        ))}
        <tfoot>
          <tr>
            <th scope="row" colSpan={3}>
              Before GST
            </th>
            <td className={own.num}>{formatInr(sheet.subtotal_paise)}</td>
            {edit ? <td /> : null}
          </tr>
          <tr>
            <th scope="row" colSpan={3}>
              GST {sheet.gst_percent}%, with the total rounded to the rupee
            </th>
            <td className={own.num}>{formatInr(sheet.gst_paise)}</td>
            {edit ? <td /> : null}
          </tr>
          <tr>
            <th scope="row" colSpan={3}>
              Total
            </th>
            <td className={own.num}>
              <strong>{formatInr(sheet.total_paise)}</strong>
            </td>
            {edit ? <td /> : null}
          </tr>
        </tfoot>
      </table>

      {sheet.left_out.length + sheet.not_included.length > 0 ? (
        <section className={styles.tight} aria-labelledby="left-out">
          <h2 id="left-out" className="t-title-2">
            Not in this price
          </h2>
          <ul>
            {[...sheet.left_out, ...sheet.not_included].map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function left(s: CostSheet): string {
  if (s.budget_paise === null) return 'The client gave no budget.';
  const by = s.budget_paise - s.total_paise;
  const budget = formatInr(s.budget_paise, { decimals: false });
  return by >= 0
    ? `${formatInr(by, { decimals: false })} left of the client’s ${budget}.`
    : `${formatInr(-by, { decimals: false })} over the client’s ${budget}.`;
}

function Line({
  line: l,
  open,
  onOpen,
}: {
  line: CostSheetLine;
  open: boolean;
  onOpen: (() => void) | null;
}) {
  const mine = l.from === 'project' || l.from === 'firm';
  return (
    <tr>
      <th scope="row">
        {l.item}
        <span className={styles.small}>{l.basis}</span>
      </th>
      <td className={own.num}>{amount(l)}</td>
      <td className={own.num}>
        {l.rate_paise === null ? '' : `${formatInr(l.rate_paise)} ${each(l.unit)}`}
        <span className={l.from === 'example' || l.from === 'needed' ? own.warn : styles.small}>
          {FROM[l.from]}
          {mine && l.set_at ? `, ${l.set_by ? `${l.set_by}, ` : ''}${dayText(l.set_at)}` : ''}
        </span>
      </td>
      <td className={own.num}>
        {l.amount_paise === null ? 'Not in the total' : formatInr(l.amount_paise)}
      </td>
      {onOpen ? (
        <td className={own.act}>
          <button
            type="button"
            className={buttonClass('tertiary', 'sm')}
            aria-expanded={open}
            aria-label={`${l.rate_paise === null ? 'Add' : 'Change'} the ${l.unit === COST_LOT ? 'amount' : 'rate'} of ${l.item}, ${l.piece}`}
            onClick={onOpen}
          >
            {l.rate_paise !== null
              ? 'Change'
              : l.unit === COST_LOT
                ? 'Add an amount'
                : 'Add a rate'}
          </button>
        </td>
      ) : null}
    </tr>
  );
}

function RateForm({
  line,
  uses,
  busy,
  onSave,
  onClose,
}: {
  line: CostSheetLine;
  uses: number;
  busy: boolean;
  onSave: (scope: CostRatePut['scope'], rate_paise: number | null) => void;
  onClose: () => void;
}) {
  const own_scope = line.from === 'project' || line.from === 'firm' ? line.from : null;
  const [text, setText] = useState(
    own_scope && line.rate_paise !== null ? String(line.rate_paise / 100) : '',
  );
  const lump = line.unit === COST_LOT;
  const [scope, setScope] = useState<CostRatePut['scope']>(own_scope ?? 'project');
  const [wrong, setWrong] = useState<string | null>(null);
  const save = (e: FormEvent) => {
    e.preventDefault();
    const paise = paiseOf(text);
    if (paise === null) return setWrong('Type the rate in rupees, such as 145 or 145.50.');
    onSave(scope, paise);
  };
  return (
    <form className={own.form} noValidate onSubmit={save} aria-label={`Rate of ${line.item}`}>
      <Field
        label={
          lump
            ? 'Your price for them on this job in rupees, before GST'
            : `Your rate in rupees ${each(line.unit)}, before GST`
        }
        inputMode="decimal"
        autoFocus
        value={text}
        error={wrong}
        helper={
          lump
            ? 'It covers everything named on this line, and your client no longer reads it as left out.'
            : uses > 1
              ? `It is used on ${lines(uses)} of this design.`
              : undefined
        }
        onChange={(e) => {
          setText(e.target.value);
          setWrong(null);
        }}
      />
      {lump ? null : (
        <fieldset className={styles.options}>
          <legend>Use it for</legend>
          {(
            [
              ['project', 'This project only'],
              ['firm', 'All work of the firm'],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className={styles.option}>
              <input
                type="radio"
                name={`scope-${line.id}`}
                checked={scope === value}
                onChange={() => setScope(value)}
              />
              {label}
            </label>
          ))}
        </fieldset>
      )}
      <div className={styles.actions}>
        <button type="submit" className={buttonClass('secondary')} disabled={busy}>
          {lump ? 'Save the amount' : 'Save the rate'}
        </button>
        {own_scope ? (
          <button
            type="button"
            className={buttonClass('tertiary')}
            disabled={busy}
            onClick={() => onSave(own_scope, null)}
          >
            {lump ? 'Take it away' : 'Take my rate away'}
          </button>
        ) : null}
        <button type="button" className={buttonClass('tertiary')} disabled={busy} onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function Material({
  api,
  version,
  swaps,
  write,
  ink,
  onMade,
}: {
  api: CostApi;
  version: number;
  swaps: CostSwapChoice[];
  write: boolean;
  /** The page has no other main button. */
  ink: boolean;
  onMade: (d: CostSheetRead) => void;
}) {
  const [pick, setPick] = useState('');
  const [tried, setTried] = useState<CostTry | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const now = swaps.filter((s) => s.now).map((s) => s.name);
  const run = async <T,>(work: Promise<{ ok: true; data: T } | Parameters<typeof costProblem>[0]>, done: (d: T) => void) => {
    setBusy(true);
    setError(null);
    const r = await work;
    setBusy(false);
    if (r.ok) done(r.data);
    else setError(costProblem(r));
  }; // prettier-ignore
  return (
    <section className={styles.summary} aria-labelledby="material-title">
      <h2 id="material-title" className="t-title-2">
        Try another material
      </h2>
      <p className={styles.muted}>
        {now.length ? `Now: ${now.join(', ')}. ` : ''}Nothing changes until you make it a new
        version.
      </p>
      <SelectField
        label="Board or finish"
        value={pick}
        disabled={busy}
        onChange={(e) => {
          const value = e.target.value;
          setPick(value);
          setTried(null);
          const s = swaps.find((x) => `${x.kind} ${x.id}` === value);
          if (s) void run(api.try(version, { kind: s.kind, id: s.id }), setTried);
        }}
      >
        <option value="">Choose one</option>
        {(['board', 'finish'] as const).map((kind) => (
          <optgroup key={kind} label={kind === 'board' ? 'Cabinet board' : 'Finish'}>
            {swaps
              .filter((s) => s.kind === kind && !s.now)
              .map((s) => (
                <option key={s.id} value={`${s.kind} ${s.id}`}>
                  {s.name}
                </option>
              ))}
          </optgroup>
        ))}
      </SelectField>
      <div aria-live="polite" className={styles.tight}>
        {tried ? <Tried tried={tried} /> : null}
      </div>
      {error ? <p role="alert">{error}</p> : null}
      {tried && write ? (
        <div>
          <button
            type="button"
            className={buttonClass(ink ? 'primary' : 'secondary')}
            disabled={busy}
            onClick={() => void run(api.swap(version, tried.swap, tried.total_paise), onMade)}
          >
            {busy ? 'Making it' : 'Make it a new version'}
          </button>
        </div>
      ) : null}
    </section>
  );
}

function Tried({ tried: t }: { tried: CostTry }) {
  const by = t.difference_paise;
  const cell = (s: CostTrySide | null) =>
    s === null ? (
      'Not there'
    ) : (
      <>
        {s.amount_paise === null ? FROM[s.from] : formatInr(s.amount_paise)}
        <span className={styles.small}>
          {s.item}, {amount(s)}
        </span>
      </>
    );
  return (
    <>
      <h3 className="t-title-3" data-testid="swap-difference">
        {by === null
          ? 'The difference is not known, because a rate is missing'
          : by === 0
            ? 'It costs the same'
            : `${formatInr(Math.abs(by), { decimals: false })} ${by > 0 ? 'more' : 'less'}, GST included`}
      </h3>
      <p>
        {t.from_name} to {t.to_name}
        {t.total_paise === null
          ? '.'
          : `. New total ${formatInr(t.total_paise, { decimals: false })}.`}
        {t.example_lines > 0 ? ` ${lines(t.example_lines)} of it on example rates.` : ''}
      </p>
      <table className={own.table}>
        <thead>
          <tr>
            <th scope="col">What changes</th>
            <th scope="col">Now</th>
            <th scope="col">Then</th>
          </tr>
        </thead>
        <tbody>
          {t.lines.map((l, i) => (
            <tr key={i}>
              <th scope="row">{l.piece}</th>
              <td data-label="Now">{cell(l.from)}</td>
              <td data-label="Then">{cell(l.to)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3 className="t-title-3">Stays the same</h3>
      <ul>
        {t.same.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
      <h3 className="t-title-3">Not known, ask your supplier</h3>
      <ul>
        {t.not_known.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
    </>
  );
}
