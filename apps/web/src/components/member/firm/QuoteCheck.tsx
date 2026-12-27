'use client';

import {
  ACTUAL_WORDS as W,
  QuoteFaultReason,
  type QuoteCheckList,
  type QuoteDocument,
  type QuoteFault,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { Dialog } from '@tatva/ui-web/ui/Dialog';
import { SelectField } from '@tatva/ui-web/ui/Field';
import { useState } from 'react';
import { dayText } from '@/lib/job-estimate';
import styles from '../quote.module.css';
import { firmProblem } from './firm-client';
import type { ActualsApi } from './pilot-api';

const linesOf = (doc: QuoteDocument) =>
  doc.rooms.flatMap((r) =>
    r.lines.map((l) => ({ id: l.line_id, name: r.room ? `${l.label}, ${r.room}` : l.label })),
  );

/** The check a named person makes before a client gets a quote, and what they found. */
export function QuoteCheckSection({
  api,
  doc,
  checks,
  may,
  onChange,
}: {
  api: Pick<ActualsApi, 'check'>;
  doc: QuoteDocument;
  checks: QuoteCheckList;
  /** The person may check for the firm. */
  may: boolean;
  onChange: (c: QuoteCheckList) => void;
}) {
  const [asking, setAsking] = useState(false);
  const last = checks.data[0];
  const names = new Map(linesOf(doc).map((l) => [l.id, l.name]));
  return (
    <section
      className={`${styles.summary} ${styles.tight}`}
      aria-labelledby="check"
      data-testid="quote-check"
    >
      <h2 id="check" className="t-title-3">
        {!last
          ? 'Nobody has checked this quote yet'
          : last.right
            ? W.checkedBy(last.checked_by, dayText(last.checked_at))
            : 'Something in this quote is wrong'}
      </h2>
      {!last ? (
        <p>
          A person of your firm reads it before your client gets it. Until then there is no link and
          no PDF for the client.
        </p>
      ) : last.right ? (
        <p>They read every size, quantity and rate and said it is right.</p>
      ) : (
        <>
          <p>
            Found by {last.checked_by ?? 'someone who has left'} on {dayText(last.checked_at)}. Your
            client cannot get this version, and links to it no longer open. Make a new version to
            correct it.
          </p>
          <ul className={styles.rows}>
            {last.faults.map((f, i) => (
              <li key={`${f.line_id} ${i}`} className={styles.row}>
                <span>{f.line_id ? (names.get(f.line_id) ?? 'A line') : 'The whole quote'}</span>
                <span>{W.fault[f.reason]}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {may ? (
        <div>
          <button
            type="button"
            className={buttonClass(last ? 'tertiary' : 'primary')}
            onClick={() => setAsking(true)}
          >
            {last ? 'Check it again' : 'Check this quote'}
          </button>
        </div>
      ) : last ? null : (
        <p>An owner or a manager of the firm can check it.</p>
      )}
      {asking ? (
        <Ask
          api={api}
          doc={doc}
          onClose={() => setAsking(false)}
          onDone={(c) => {
            setAsking(false);
            onChange(c);
          }}
        />
      ) : null}
    </section>
  );
}

const WHOLE = 'whole';
type Row = { line: string; reason: QuoteFaultReason | '' };

function Ask({
  api,
  doc,
  onClose,
  onDone,
}: {
  api: Pick<ActualsApi, 'check'>;
  doc: QuoteDocument;
  onClose: () => void;
  onDone: (c: QuoteCheckList) => void;
}) {
  const [right, setRight] = useState<boolean | null>(null);
  const [rows, setRows] = useState<Row[]>([{ line: '', reason: '' }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const change = (i: number, over: Partial<Row>) =>
    setRows((all) => all.map((r, n) => (n === i ? { ...r, ...over } : r)));
  const save = () => {
    if (right === null) return setError('Choose whether it is right.');
    const faults: QuoteFault[] = [];
    if (!right)
      for (const r of rows) {
        if (!r.line || !r.reason) return setError('Choose the line and what is wrong with it.');
        faults.push({ line_id: r.line === WHOLE ? null : r.line, reason: r.reason });
      }
    setBusy(true);
    setError(null);
    void api.check(doc.version, { total_paise: doc.totals.total.paise, faults }).then((r) => {
      setBusy(false);
      if (r.ok) onDone(r.data);
      else setError(firmProblem(r));
    });
  };
  return (
    <Dialog
      open
      title="Is this quote right?"
      body={`Read every size, quantity and rate below on the page first. The total is ${doc.totals.total.display}. Your name is kept with your answer.`}
      confirmLabel="Save my check"
      confirmLoadingLabel="Saving"
      submitting={busy}
      error={error}
      onClose={onClose}
      onConfirm={save}
    >
      <fieldset className={styles.options}>
        <legend>What did you find?</legend>
        {(
          [
            [true, 'I read it all and it is right'],
            [false, 'Something is wrong'],
          ] as const
        ).map(([value, name]) => (
          <label key={name} className={styles.option}>
            <input
              type="radio"
              name="right"
              checked={right === value}
              onChange={() => setRight(value)}
            />
            <span>{name}</span>
          </label>
        ))}
      </fieldset>
      {right === false ? (
        <>
          {rows.map((r, i) => (
            <fieldset key={i} className={styles.group}>
              <legend className={styles.small}>Fault {i + 1}</legend>
              <SelectField
                label="Where?"
                value={r.line}
                onChange={(e) => change(i, { line: e.target.value })}
              >
                <option value="">Choose a line</option>
                {linesOf(doc).map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
                <option value={WHOLE}>The whole quote</option>
              </SelectField>
              <SelectField
                label="What is wrong?"
                value={r.reason}
                onChange={(e) => change(i, { reason: e.target.value as QuoteFaultReason | '' })}
              >
                <option value="">Choose one</option>
                {QuoteFaultReason.options.map((f) => (
                  <option key={f} value={f}>
                    {W.fault[f]}
                  </option>
                ))}
              </SelectField>
            </fieldset>
          ))}
          <div>
            <button
              type="button"
              className={buttonClass('tertiary')}
              disabled={rows.length >= 200}
              onClick={() => setRows((all) => [...all, { line: '', reason: '' }])}
            >
              Add another fault
            </button>
          </div>
        </>
      ) : null}
    </Dialog>
  );
}
