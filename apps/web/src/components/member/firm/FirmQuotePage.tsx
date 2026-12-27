'use client';

import {
  agreedPreview,
  FIRM_FILE_WORDS,
  firmRoleCan,
  FirmProofKind,
  FIRM_WORDS as F,
  QUOTE_WORDS as Q,
  type QuoteCheckList,
  type QuoteDocument,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { Dialog } from '@tatva/ui-web/ui/Dialog';
import { Field, SelectField } from '@tatva/ui-web/ui/Field';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';
import { dayText } from '@/lib/job-estimate';
import { QuotePdfButton, QuoteShareActions } from '../ProQuotes';
import styles from '../quote.module.css';
import { QuoteView } from '../QuoteView';
import spine from '../spine.module.css';
import { FIRM_PATHS, firmClient, firmProblem } from './firm-client';
import { actualsApi } from './pilot-api';
import { QuoteCheckSection } from './QuoteCheck';
import { QuoteRates } from './QuoteRates';
import { useFirmRead } from './use-firm-read';

/** The check is off: a firm sends what it made final, as before. */
const NO_CHECK: QuoteCheckList = { may_send: true, data: [] };

const todayIst = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

/** A final quote of an outside job, and writing down that the client agreed to it. */
export function FirmQuotePage({
  firmId,
  jobId,
  version,
  rates,
  files,
  actuals,
}: {
  firmId: string;
  jobId: string;
  version: number;
  rates?: true | undefined;
  files?: true | undefined;
  actuals?: true | undefined;
}) {
  const { data: firm } = useFirmRead(useCallback(() => firmClient.get(firmId), [firmId]));
  const { data: job, again: readJob } = useFirmRead(
    useCallback(() => firmClient.job(firmId, jobId), [firmId, jobId]),
  );
  const {
    data: doc,
    again: readDoc,
    wait,
  } = useFirmRead(
    useCallback(() => firmClient.quote(firmId, jobId).document(version), [firmId, jobId, version]),
  );
  // While the check is on nothing for the client is offered before it is known.
  const check = useMemo(() => actualsApi(firmId, jobId), [firmId, jobId]);
  const { data: checks, wait: waitChecks } = useFirmRead(
    useCallback(
      () =>
        actuals
          ? check.checks(version)
          : Promise.resolve({ ok: true as const, status: 200, data: NO_CHECK }),
      [actuals, check, version],
    ),
  );
  const [checked, setChecked] = useState<QuoteCheckList | null>(null);
  const [recording, setRecording] = useState(false);
  if (!doc || !job || !firm) return wait;
  if (!checks) return waitChecks;
  const now = checked ?? checks;
  const api = firmClient.quote(firmId, jobId);
  const line = job.quotes?.find((q) => q.version === version);
  const open = job.status === 'open' || job.status === 'approved';
  const done = line?.approval ?? null;
  return (
    <article className={spine.page} aria-labelledby="quote-title">
      <Link href={FIRM_PATHS.job(firmId, jobId)}>{F.backToJob}</Link>
      <div className={spine.head}>
        <h1 id="quote-title" className="t-title-1">
          {job.title}
        </h1>
        <span className={styles.marks}>
          <span className={styles.evidence}>{F.outside}</span>
          <span>{line ? F.quote[line.state] : ''}</span>
        </span>
      </div>
      <p className={styles.muted}>
        For {job.client.name}. {F.nothingSent}
      </p>
      {line?.agreed_on_link ? (
        <section className={styles.summary} aria-label="Agreed">
          <p>
            <strong>
              Agreed on the private link by {line.agreed_on_link.name},{' '}
              {dayText(line.agreed_on_link.at)}
            </strong>
          </p>
          <p className={styles.small}>
            The name is the one they typed. Tatva did not check who they are.
          </p>
        </section>
      ) : null}
      {done ? (
        <section className={styles.summary} aria-label={F.recorded} data-testid="firm-approval">
          <p>
            <strong>{F.recordedLine(done.recorded_by, dayText(done.recorded_at))}</strong>
          </p>
          <p>
            {done.total.display}. {F.proof[done.proof_kind]}, agreed on {dayText(done.approved_on)}
            {done.proof_note ? `. ${done.proof_note}` : ''}
          </p>
          <p className={styles.small}>{F.recordNote}</p>
        </section>
      ) : null}
      {actuals && doc.status !== 'draft' ? (
        <QuoteCheckSection
          api={check}
          doc={doc}
          checks={now}
          may={firmRoleCan(firm.role, 'approval.record')}
          onChange={setChecked}
        />
      ) : null}
      {!now.may_send ? null : firmRoleCan(firm.role, 'price.write') ? (
        <QuoteShareActions
          api={api}
          version={version}
          quoteNumber={doc.quote_number}
          business={doc.business?.business_name ?? firm.name}
          validUntil={doc.valid_until}
        />
      ) : (
        <div className={styles.actions}>
          <QuotePdfButton api={api} version={version} />
        </div>
      )}
      {files && firmRoleCan(firm.role, 'price.read') ? (
        <div>
          <Link href={FIRM_PATHS.files(firmId, jobId, version)} className={styles.source}>
            {FIRM_FILE_WORDS.open}
          </Link>
        </div>
      ) : null}
      {open && line?.state === 'final' && firmRoleCan(firm.role, 'approval.record') ? (
        <div>
          <button
            type="button"
            className={buttonClass('primary')}
            onClick={() => setRecording(true)}
          >
            {F.recordTitle}
          </button>
        </div>
      ) : null}
      {rates && firmRoleCan(firm.role, 'price.read') ? (
        <QuoteRates firmId={firmId} jobId={jobId} version={version} draft={false} />
      ) : null}
      <QuoteView doc={doc} name={firm.name} chosen={null} mine />
      <Record
        // A new question each time it opens.
        key={recording ? 'open' : 'shut'}
        open={recording}
        doc={doc}
        madeFinalOn={line?.made_final_on ?? null}
        save={(body) => firmClient.recordApproval(firmId, jobId, version, body)}
        onClose={() => setRecording(false)}
        onDone={() => {
          setRecording(false);
          readJob();
          readDoc();
        }}
      />
    </article>
  );
}

type Save = (
  body: Parameters<typeof firmClient.recordApproval>[3],
) => ReturnType<typeof firmClient.recordApproval>;

function Record({
  open,
  doc,
  madeFinalOn,
  save,
  onClose,
  onDone,
}: {
  open: boolean;
  doc: QuoteDocument;
  madeFinalOn: string | null;
  save: Save;
  onClose: () => void;
  onDone: () => void;
}) {
  const [on, setOn] = useState('');
  const [proof, setProof] = useState<FirmProofKind | ''>('');
  const [note, setNote] = useState('');
  const [fee, setFee] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const agreed = fee ? agreedPreview(doc, fee) : null;
  const total = agreed?.amount ?? doc.totals.total;
  const missing = !on
    ? 'Choose the day they agreed.'
    : !proof
      ? 'Choose how they told you.'
      : doc.fee_options.length > 0 && !fee
        ? 'Choose the fee option they agreed to.'
        : null;
  return (
    <Dialog
      open={open}
      title={F.recordTitle}
      body={`${Q.number(doc.quote_number, doc.version)}, ${total.display}. ${F.recordBody} ${F.recordNote}`}
      confirmLabel="Record it"
      confirmLoadingLabel="Saving"
      submitting={busy}
      error={error}
      onClose={onClose}
      onConfirm={() => {
        if (missing || !proof) return setError(missing);
        setBusy(true);
        setError(null);
        void save({
          total_paise: doc.totals.total.paise,
          ...(fee ? { fee_option_id: fee } : {}),
          approved_on: on,
          proof_kind: proof,
          proof_note: note.trim(),
        }).then((r) => {
          setBusy(false);
          if (r.ok) onDone();
          else setError(firmProblem(r));
        });
      }}
    >
      <div className={styles.stack}>
        {doc.fee_options.length > 0 ? (
          <SelectField label="Fee option" value={fee} onChange={(e) => setFee(e.target.value)}>
            <option value="">Choose the option</option>
            {doc.fee_options.map((o) => (
              <option key={o.fee_option_id} value={o.fee_option_id}>
                {o.title}, {o.total.display}
              </option>
            ))}
          </SelectField>
        ) : null}
        <Field
          label="Day they agreed"
          type="date"
          value={on}
          min={madeFinalOn ?? undefined}
          max={todayIst()}
          onChange={(e) => setOn(e.target.value)}
        />
        <SelectField
          label="How they told you"
          value={proof}
          onChange={(e) => setProof(e.target.value as FirmProofKind | '')}
        >
          <option value="">Choose one</option>
          {FirmProofKind.options.map((k) => (
            <option key={k} value={k}>
              {F.proof[k]}
            </option>
          ))}
        </SelectField>
        <Field
          label="Note (optional)"
          value={note}
          maxLength={280}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
    </Dialog>
  );
}
