'use client';

import {
  BOQ_CATEGORY_LABEL,
  FIRM_FILE_WORDS as W,
  firmFileState,
  firmRoleCan,
  marksOf,
  QUOTE_WORDS as Q,
  roomName,
  SCOPE_STATE_LABEL,
  ScopeCategory,
  ScopeState,
  type FirmFile,
  type FirmFileCopy,
  type FirmFileFormat,
  type QuoteScope,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { Field, SelectField } from '@tatva/ui-web/ui/Field';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { dayText } from '@/lib/job-estimate';
import table from '../estimate.module.css';
import styles from '../quote.module.css';
import { Rooms, Totals } from '../QuoteView';
import spine from '../spine.module.css';
import { filesApi, type FilesApi } from './files-api';
import { FIRM_PATHS, firmClient, firmProblem } from './firm-client';
import { useFirmRead } from './use-firm-read';

/** The client's copy of a quote as the server wrote it, and the files made from it. */
export function FirmFilesPage({
  firmId,
  jobId,
  version,
}: {
  firmId: string;
  jobId: string;
  version: number;
}) {
  const api = useMemo(() => filesApi(firmId, jobId), [firmId, jobId]);
  const { data: firm } = useFirmRead(useCallback(() => firmClient.get(firmId), [firmId]));
  const { data: file, wait } = useFirmRead(useCallback(() => api.preview(version), [api, version]));
  if (!file || !firm) return wait;
  return (
    <article className={spine.page} aria-labelledby="files-title">
      <Link href={FIRM_PATHS.job(firmId, jobId)} className={styles.source}>
        Back to the job
      </Link>
      <FirmFiles api={api} first={file} write={firmRoleCan(firm.role, 'price.write')} />
    </article>
  );
}

/** `write`: the person sets this firm's prices, so they may take the internal copy too. */
export function FirmFiles({
  api,
  first,
  write,
}: {
  api: FilesApi;
  first: FirmFile;
  write: boolean;
}) {
  const [file, setFile] = useState(first);
  const [copy, setCopy] = useState<FirmFileCopy>('client');
  const state = firmFileState(file);
  const version = file.quote.version;
  return (
    <>
      <div className={styles.tight}>
        <h1 id="files-title" className="t-title-1">
          {W.title}
        </h1>
        <p className={styles.muted}>
          {W.forClient(file.client, file.job)}, {Q.number(file.quote.quote_number, version)}
        </p>
      </div>
      {state ? (
        <div className={table.warning} role="status" data-testid="file-state">
          <p>
            <strong>{[`${state}.`, ...file.missing].join(' ')}</strong>
          </p>
          <p>
            {file.missing.length > 0
              ? 'You can download it to check it. It says Incomplete on every page, and it cannot be made final until every line has a rate.'
              : 'You can download it to check it. It says Draft on every page until you make it final.'}
          </p>
        </div>
      ) : null}
      {write ? (
        <fieldset className={styles.options}>
          <legend className="t-title-3">Who is it for?</legend>
          {(
            [
              ['client', 'Client copy', 'What your client may see, as shown below.'],
              [
                'internal',
                'Internal copy',
                'For your firm only. It adds where each rate comes from, private notes and why the quote changed. Do not send it to your client.',
              ],
            ] as const
          ).map(([value, name, about]) => (
            <label key={value} className={styles.option}>
              <input
                type="radio"
                name="copy"
                value={value}
                checked={copy === value}
                onChange={() => setCopy(value)}
              />
              <span className={styles.tight}>
                <strong>{name}</strong>
                <span className={styles.small}>{about}</span>
              </span>
            </label>
          ))}
        </fieldset>
      ) : null}
      <Downloads
        // Another copy, or other words in it, is another file.
        key={`${copy} ${file.content_hash}`}
        api={api}
        version={version}
        copy={copy}
      />
      {file.draft && write ? <ScopeForm api={api} file={file} onSaved={setFile} /> : null}
      <section className={styles.stack} aria-labelledby="preview" data-testid="file-preview">
        <div className={styles.tight}>
          <h2 id="preview" className="t-title-2">
            What the client copy says
          </h2>
          {file.quote.business ? <p>{file.quote.business.business_name}</p> : null}
          <p className={styles.muted}>
            {W.rates(dayText(file.rates_on))}. {file.tax_words}
          </p>
        </div>
        <Rooms doc={file.quote} marks={marksOf(file)} />
        <Totals doc={file.quote} />
        <Included file={file} />
        {file.change ? <Changes change={file.change} /> : null}
        {[file.quote.payment_terms, file.quote.terms, file.quote.payment_instructions].some((t) =>
          t.trim(),
        ) ? (
          <div className={styles.tight}>
            <h3 className="t-title-3">{Q.terms}</h3>
            {[file.quote.payment_terms, file.quote.terms, file.quote.payment_instructions]
              .filter((t) => t.trim())
              .map((t) => (
                <p key={t} className={table.pre}>
                  {t}
                </p>
              ))}
          </div>
        ) : null}
        <p className={styles.small} style={{ overflowWrap: 'anywhere' }}>
          {W.check(file.content_hash)}. The same number is on the PDF and the Excel file.
        </p>
      </section>
    </>
  );
}

const FORMATS: Record<FirmFileCopy, readonly [FirmFileFormat, string][]> = {
  client: [
    ['pdf', 'Download the PDF'],
    ['xlsx', 'Download the Excel file'],
  ],
  internal: [['xlsx', 'Download the internal Excel file']],
};

/** A file is made in the background. Its link lasts minutes, so it is asked for and used at once. */
function Downloads({
  api,
  version,
  copy,
  pauseMs = 1_500,
}: {
  api: FilesApi;
  version: number;
  copy: FirmFileCopy;
  pauseMs?: number;
}) {
  const [busy, setBusy] = useState<FirmFileFormat | null>(null);
  const [said, setSaid] = useState<{ text: string; bad?: true } | null>(null);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const get = async (format: FirmFileFormat) => {
    setBusy(format);
    setSaid({ text: 'Your file is being made.' });
    let r = await api.make(version, copy, format);
    for (let i = 0; i < 40 && here.current; i += 1) {
      if (!r.ok || r.data.status === 'failed' || r.data.status === 'ready') break;
      await new Promise((done) => setTimeout(done, pauseMs));
      r = await api.file(version, r.data.id);
    }
    if (!here.current) return;
    setBusy(null);
    if (!r.ok) return setSaid({ text: firmProblem(r), bad: true });
    if (r.data.status !== 'ready' || !r.data.url)
      return setSaid({ text: 'The file could not be made. Try again.', bad: true });
    setSaid({ text: `Saved as ${r.data.file_name}.` });
    window.location.assign(r.data.url);
  };
  return (
    <div className={styles.tight}>
      <div className={styles.actions}>
        {FORMATS[copy].map(([format, name], i) => (
          <button
            key={format}
            type="button"
            className={buttonClass(i === 0 ? 'primary' : 'secondary')}
            disabled={busy !== null}
            onClick={() => void get(format)}
          >
            {name}
          </button>
        ))}
      </div>
      {said ? <p role={said.bad ? 'alert' : 'status'}>{said.text}</p> : null}
    </div>
  );
}

function Included({ file }: { file: FirmFile }) {
  return (
    <div className={styles.tight} data-testid="file-scope">
      <h3 className="t-title-3">{W.included}</h3>
      {file.scope.length === 0 ? <p>{W.noScope}</p> : null}
      <ul className={styles.rows}>
        {file.scope.map((s) => (
          <li key={s.category} className={styles.row}>
            <span>
              {s.name}
              {s.note ? <span className={table.caption}>{s.note}</span> : null}
            </span>
            <span>{SCOPE_STATE_LABEL[s.state]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Changes({ change }: { change: NonNullable<FirmFile['change']> }) {
  const kinds = { added: 'Added', removed: 'Removed', changed: 'Changed' } as const;
  return (
    <div className={styles.tight} data-testid="file-changes">
      <h3 className="t-title-3">{W.changes(change.from_version)}</h3>
      <ul className={styles.rows}>
        {change.lines.map((l, i) => (
          <li key={`${i} ${l.label}`} className={styles.row}>
            <span>
              {kinds[l.kind]}: {l.label}, {roomName(l.room)}
              {l.before ? <span className={table.caption}>Before: {l.before}</span> : null}
              {l.after ? <span className={table.caption}>Now: {l.after}</span> : null}
            </span>
            <span>{l.difference.display}</span>
          </li>
        ))}
        {change.rest.paise !== 0 ? (
          <li className={styles.row}>
            <span>{W.rest}</span>
            <span>{change.rest.display}</span>
          </li>
        ) : null}
        <li className={styles.row}>
          <strong>
            Difference in the total
            <span className={table.caption}>
              Version {change.from_version} was {change.from_total.display}
            </span>
          </strong>
          <strong>{change.difference.display}</strong>
        </li>
      </ul>
      {change.other.map((o) => (
        <div key={o.title} className={styles.tight}>
          <p>
            <strong>{o.title}</strong>
          </p>
          <p className={table.pre}>
            {Q.before}: {o.before.join('\n') || Q.none}
          </p>
          <p className={table.pre}>Now: {o.after.join('\n') || Q.none}</p>
        </div>
      ))}
    </div>
  );
}

type Row = { state: ScopeState | ''; note: string };

/** Kinds of work the firm has said nothing about stay unsaid; the file never guesses. */
function ScopeForm({
  api,
  file,
  onSaved,
}: {
  api: FilesApi;
  file: FirmFile;
  onSaved: (file: FirmFile) => void;
}) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Record<string, Row>>(() =>
    Object.fromEntries(file.scope.map((s) => [s.category, { state: s.state, note: s.note ?? '' }])),
  );
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; bad?: true } | null>(null);
  const rowOf = (c: string): Row => rows[c] ?? { state: '', note: '' };
  const set = (c: string, next: Partial<Row>) => {
    setRows((all) => ({ ...all, [c]: { ...rowOf(c), ...next } }));
    setSaid(null);
  };
  const save = async () => {
    setBusy(true);
    const scope: QuoteScope = {
      front_area: null,
      rows: ScopeCategory.options.flatMap((category) => {
        const { state, note } = rowOf(category);
        return state ? [{ category, state, note: note.trim() || null }] : [];
      }),
    };
    const r = await api.saveScope(scope);
    setBusy(false);
    if (!r.ok) return setSaid({ text: firmProblem(r), bad: true });
    onSaved(r.data);
    setSaid({ text: 'Saved. The client copy below says it now.' });
  };
  return (
    <section className={styles.summary} aria-labelledby="scope" data-testid="scope-form">
      <h2 id="scope" className="t-title-3">
        Say what is included
      </h2>
      <p className={styles.muted}>
        Your client reads this in the file. Work you say nothing about is not listed.
      </p>
      {open ? (
        <form
          className={styles.stack}
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className={styles.scope}>
            {ScopeCategory.options.map((c) => (
              <div key={c} className={styles.tight}>
                <SelectField
                  label={BOQ_CATEGORY_LABEL[c]}
                  value={rowOf(c).state}
                  onChange={(e) => set(c, { state: e.target.value as Row['state'] })}
                >
                  <option value="">Not said</option>
                  {ScopeState.options.map((s) => (
                    <option key={s} value={s}>
                      {SCOPE_STATE_LABEL[s]}
                    </option>
                  ))}
                </SelectField>
                {rowOf(c).state ? (
                  <Field
                    label={`Note on ${BOQ_CATEGORY_LABEL[c].toLowerCase()} (optional)`}
                    value={rowOf(c).note}
                    maxLength={200}
                    onChange={(e) => set(c, { note: e.target.value })}
                  />
                ) : null}
              </div>
            ))}
          </div>
          <div>
            <button type="submit" className={buttonClass('primary')} disabled={busy}>
              {busy ? 'Saving' : 'Save'}
            </button>
          </div>
        </form>
      ) : (
        <div>
          <button type="button" className={buttonClass('secondary')} onClick={() => setOpen(true)}>
            {file.scope.length > 0 ? 'Change it' : 'Choose'}
          </button>
        </div>
      )}
      {said ? <p role={said.bad ? 'alert' : 'status'}>{said.text}</p> : null}
    </section>
  );
}
