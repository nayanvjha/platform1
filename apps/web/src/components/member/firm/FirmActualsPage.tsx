'use client';

import {
  ACTUAL_WORDS as W,
  actualNeedsReason,
  ActualReason,
  ActualSource,
  firmRoleCan,
  numberFromText,
  paiseAsText,
  paiseFromText,
  QUOTE_WORDS as Q,
  unitWords,
  type ActualRow,
  type FirmActual,
  type FirmActualCreate,
  type FirmActuals,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { Dialog } from '@tatva/ui-web/ui/Dialog';
import { Field, SelectField } from '@tatva/ui-web/ui/Field';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';
import { dayText } from '@/lib/job-estimate';
import type { MemberResult } from '@/lib/member-api';
import styles from '../quote.module.css';
import spine from '../spine.module.css';
import { FIRM_PATHS, firmClient, firmProblem } from './firm-client';
import timer from './firm-timer.module.css';
import { actualsApi, type ActualsApi } from './pilot-api';
import { useFirmRead } from './use-firm-read';

/** What was quoted beside what it cost. Only the firm sees it. */
export function FirmActualsPage({ firmId, jobId }: { firmId: string; jobId: string }) {
  const api = useMemo(() => actualsApi(firmId, jobId), [firmId, jobId]);
  const [version, setVersion] = useState<number>();
  const { data: firm } = useFirmRead(useCallback(() => firmClient.get(firmId), [firmId]));
  const { data: job } = useFirmRead(
    useCallback(() => firmClient.job(firmId, jobId), [firmId, jobId]),
  );
  // Before an agreement there is nothing to compare with: that is an answer, not a fault.
  const { data, wait } = useFirmRead(
    useCallback(async (): Promise<MemberResult<FirmActuals | 'none'>> => {
      const r = await api.compare(version);
      return !r.ok && r.details.reason === 'no_approval'
        ? { ok: true, status: 200, data: 'none' }
        : r;
    }, [api, version]),
  );
  if (!data || !firm || !job) return wait;
  return (
    <article className={spine.page} aria-labelledby="actuals-title">
      <div className={styles.tight}>
        <div>
          <Link href={FIRM_PATHS.job(firmId, jobId)} className={styles.source}>
            Back to the job
          </Link>
        </div>
        <h1 id="actuals-title" className="t-title-1">
          {W.title}
        </h1>
        <p className={styles.muted}>
          {job.title}. Only people of your firm who see prices see this. It is on nothing your
          client gets.
        </p>
      </div>
      {data === 'none' ? (
        <p data-testid="actuals-none">
          Your client has not agreed to a quote of this job yet. Record that first, then you can put
          the real costs beside it.
        </p>
      ) : (
        <>
          {data.agreed.length > 1 ? (
            <SelectField
              label="Room"
              helper="Each room has its own agreed price, so each is compared on its own."
              value={data.version}
              onChange={(e) => setVersion(Number(e.target.value))}
            >
              {data.agreed.map((a) => (
                <option key={a.version} value={a.version}>
                  {a.room ?? 'The whole job'}, version {a.version}
                </option>
              ))}
            </SelectField>
          ) : null}
          <Compare
            key={data.version}
            api={api}
            first={data}
            write={firmRoleCan(firm.role, 'price.write') && job.status !== 'dropped'}
          />
        </>
      )}
    </article>
  );
}

type Editing = { row: ActualRow | null; was: FirmActual | null };
const lineName = (r: ActualRow) => (r.room ? `${r.label}, ${r.room}` : r.label);
const leftText = (left: { paise: number; display: string }) =>
  left.paise < 0 ? `${left.display} (cost more)` : left.display;

export function Compare({
  api,
  first,
  write,
}: {
  api: Pick<ActualsApi, 'add'>;
  first: FirmActuals;
  write: boolean;
}) {
  const [c, setC] = useState(first);
  const [editing, setEditing] = useState<Editing | null>(null);
  const t = c.totals;
  return (
    <>
      <section className={timer.panel} aria-labelledby="totals" data-testid="actual-totals">
        <h2 id="totals" className="t-title-2">
          {c.state !== 'final'
            ? 'So far'
            : c.agreed.length > 1
              ? 'The whole room'
              : 'The whole job'}
        </h2>
        <Three
          quoted={t.quoted.display}
          cost={t.actual.display}
          left={c.state === 'final' ? leftText(t.left) : 'Not known yet'}
        />
        <p>
          {c.state === 'job_open'
            ? 'The job is not done, so this is not the end result.'
            : c.state === 'incomplete'
              ? `${t.lines_without_cost === 1 ? '1 line has' : `${t.lines_without_cost} lines have`} no cost yet, so this is not the end result.`
              : 'The job is done and every line has a cost.'}
          {t.without_reason > 0
            ? ` ${t.without_reason === 1 ? '1 difference has' : `${t.without_reason} differences have`} no reason yet.`
            : ''}
        </p>
        <p className={styles.small}>
          {Q.number(c.quote_number, c.version)}, {c.gst_included ? 'GST included' : 'before GST'}.
          Type the costs the same way.
          {t.discount.paise > 0
            ? ` The amounts of the lines are before the discount of ${t.discount.display}.`
            : ''}{' '}
          What is left pays for everything that is on no bill here, such as your office and your
          profit.
        </p>
      </section>
      <section className={styles.tight} aria-labelledby="lines">
        <h2 id="lines" className="t-title-2">
          Line by line
        </h2>
        <ul className={timer.list} data-testid="actual-lines">
          {c.rows.map((r) => (
            <li key={r.line_id} className={timer.item}>
              <div className={spine.head}>
                <h3 className="t-title-3">{lineName(r)}</h3>
                {write ? (
                  <button
                    type="button"
                    className={buttonClass(r.actual ? 'tertiary' : 'secondary')}
                    aria-label={`${r.actual ? 'Correct the cost' : 'Add the cost'} of ${lineName(r)}`}
                    onClick={() => setEditing({ row: r, was: r.actual })}
                  >
                    {r.actual ? 'Correct it' : 'Add the cost'}
                  </button>
                ) : null}
              </div>
              <Three
                quoted={r.quoted.display}
                quotedFor={`${r.quoted_quantity} ${unitWords(r.unit)}`}
                cost={r.actual?.amount.display ?? 'Not typed yet'}
                costFor={
                  r.actual?.quantity !== null && r.actual
                    ? `${r.actual.quantity} ${unitWords(r.unit)}`
                    : null
                }
                left={r.left ? leftText(r.left) : 'Not known yet'}
              />
              {r.actual ? <Where a={r.actual} needs={r.needs_reason} /> : null}
            </li>
          ))}
          {c.extras.map((a) => (
            <li key={a.id} className={timer.item}>
              <div className={spine.head}>
                <h3 className="t-title-3">{a.label}</h3>
                {write ? (
                  <button
                    type="button"
                    className={buttonClass('tertiary')}
                    aria-label={`Correct the cost of ${a.label}`}
                    onClick={() => setEditing({ row: null, was: a })}
                  >
                    Correct it
                  </button>
                ) : null}
              </div>
              <Three
                quoted="Not in the quote"
                cost={a.amount.display}
                costFor={a.quantity === null ? null : String(a.quantity)}
                left={`-${a.amount.display}`}
              />
              <Where a={a} needs={a.reason === null} />
            </li>
          ))}
        </ul>
        {write ? (
          <div>
            <button
              type="button"
              className={buttonClass('secondary')}
              onClick={() => setEditing({ row: null, was: null })}
            >
              Add a cost the quote did not have
            </button>
          </div>
        ) : null}
      </section>
      {editing ? (
        <CostForm
          key={`${editing.row?.line_id ?? ''} ${editing.was?.id ?? ''}`}
          {...editing}
          api={api}
          version={c.version}
          onClose={() => setEditing(null)}
          onSaved={(next) => {
            setEditing(null);
            setC(next);
          }}
        />
      ) : null}
    </>
  );
}

function Three({
  quoted,
  quotedFor = null,
  cost,
  costFor = null,
  left,
}: {
  quoted: string;
  quotedFor?: string | null;
  cost: string;
  costFor?: string | null;
  left: string;
}) {
  return (
    <dl className={timer.three}>
      <div>
        <dt>Quoted</dt>
        <dd>{quoted}</dd>
        {quotedFor ? <dd className={styles.small}>{quotedFor}</dd> : null}
      </div>
      <div>
        <dt>Cost</dt>
        <dd>{cost}</dd>
        {costFor ? <dd className={styles.small}>{costFor}</dd> : null}
      </div>
      <div>
        <dt>Left over</dt>
        <dd>{left}</dd>
      </div>
    </dl>
  );
}

function Where({ a, needs }: { a: FirmActual; needs: boolean }) {
  return (
    <p className={styles.small}>
      {W.source[a.source]}: {a.source_ref}, {dayText(a.dated_on)}. Typed by{' '}
      {a.recorded_by ?? 'someone who has left'}
      {a.corrections > 0
        ? `, corrected ${a.corrections === 1 ? 'once' : `${a.corrections} times`}`
        : ''}
      . {a.reason ? `${W.reason[a.reason]}.` : needs ? 'No reason given yet.' : ''}
    </p>
  );
}

function CostForm({
  row,
  was,
  api,
  version,
  onClose,
  onSaved,
}: Editing & {
  api: Pick<ActualsApi, 'add'>;
  version: number;
  onClose: () => void;
  onSaved: (c: FirmActuals) => void;
}) {
  // One id for one form, so pressing Save twice writes it once.
  const [id] = useState(() => crypto.randomUUID());
  const [label, setLabel] = useState(was?.label ?? '');
  const [amount, setAmount] = useState(was ? paiseAsText(was.amount.paise) : '');
  const [quantity, setQuantity] = useState(
    was ? (was.quantity === null ? '' : String(was.quantity)) : String(row?.quoted_quantity ?? ''),
  );
  const [source, setSource] = useState<ActualSource>(was?.source ?? 'supplier_bill');
  const [ref, setRef] = useState(was?.source_ref ?? '');
  const [on, setOn] = useState(was?.dated_on ?? '');
  const [reason, setReason] = useState<ActualReason | ''>(was?.reason ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const paise = paiseFromText(amount);
  const used = quantity.trim() === '' ? null : numberFromText(quantity);
  const why =
    paise !== null &&
    (row
      ? actualNeedsReason(
          { quantity: row.quoted_quantity, paise: row.quoted.paise },
          { quantity: used, paise },
        )
      : true);
  const missing =
    !row && !label.trim()
      ? 'Type what it was for.'
      : paise === null
        ? 'Type the cost in rupees, like 12500 or 12500.50.'
        : quantity.trim() !== '' && used === null
          ? 'Type the quantity as a number, or leave it empty.'
          : !ref.trim()
            ? 'Type which paper it is on, like the number of the bill.'
            : !on
              ? 'Choose the day on the paper.'
              : null;
  const save = () => {
    if (missing || paise === null) return setError(missing);
    const body: FirmActualCreate = {
      id,
      line_id: row?.line_id ?? null,
      label: row ? null : label.trim(),
      quantity: used,
      amount_paise: paise,
      source,
      source_ref: ref.trim(),
      dated_on: on,
      reason: reason || null,
      replaces: was?.id ?? null,
    };
    setBusy(true);
    setError(null);
    void api.add(version, body).then((r) => {
      setBusy(false);
      if (r.ok) onSaved(r.data);
      else setError(firmProblem(r));
    });
  };
  return (
    <Dialog
      open
      title={was ? 'Correct a cost' : row ? 'Add the cost' : 'Add a cost'}
      body={
        row
          ? `${lineName(row)}. Quoted ${row.quoted.display} for ${row.quoted_quantity} ${unitWords(row.unit)}.${was ? ' What was typed before is kept.' : ''}`
          : `Something that was not in the quote.${was ? ' What was typed before is kept.' : ''}`
      }
      confirmLabel="Save"
      confirmLoadingLabel="Saving"
      submitting={busy}
      error={error}
      onClose={onClose}
      onConfirm={save}
    >
      {row ? null : (
        <Field
          label="What was it for?"
          value={label}
          maxLength={120}
          onChange={(e) => setLabel(e.target.value)}
        />
      )}
      <Field
        label="What it cost, in rupees"
        inputMode="decimal"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
      />
      <Field
        label={row ? `How much was used, in ${unitWords(row.unit)}` : 'How much was used'}
        helper="Leave it empty if you do not know."
        inputMode="decimal"
        value={quantity}
        onChange={(e) => setQuantity(e.target.value)}
      />
      <SelectField
        label="Which paper is it on?"
        value={source}
        onChange={(e) => setSource(e.target.value as ActualSource)}
      >
        {ActualSource.options.map((s) => (
          <option key={s} value={s}>
            {W.source[s]}
          </option>
        ))}
      </SelectField>
      <Field
        label="Number of the paper"
        value={ref}
        maxLength={60}
        autoComplete="off"
        onChange={(e) => setRef(e.target.value)}
      />
      <Field
        label="Day on the paper"
        type="date"
        value={on}
        onChange={(e) => setOn(e.target.value)}
      />
      <SelectField
        label="Why is it different from the quote?"
        helper={
          why
            ? 'It is different. Choose Not known if you cannot say.'
            : 'Only needed when it cost more, or another quantity was used.'
        }
        value={reason}
        onChange={(e) => setReason(e.target.value as ActualReason | '')}
      >
        <option value="">{why ? 'Choose one' : 'No reason needed'}</option>
        {ActualReason.options.map((r) => (
          <option key={r} value={r}>
            {W.reason[r]}
          </option>
        ))}
      </SelectField>
    </Dialog>
  );
}
