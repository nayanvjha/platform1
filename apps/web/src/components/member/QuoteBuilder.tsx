'use client';

import {
  missingStages,
  FIRM_WORDS as F,
  overOptions,
  blankDraftLine,
  draftSaver,
  GST_STATE_CHOICES,
  LINE_TAX_CHOICES,
  lineTaxFrom,
  lineTaxValue,
  liveFigures,
  numberFromText,
  paiseAsText,
  paiseFromText,
  PRICING_METHOD_TEXT,
  QUOTATION_UNIT_LABEL,
  QUOTE_BUILDER_WORDS as B,
  QUOTE_WORDS as Q,
  type QuoteDocument,
  saveRefusal,
  sendProblems,
  storeProblems,
  withMethod,
  type DraftFeeOption,
  type DraftSaveState,
  type PricedDraftLine,
  type PricingMethod,
  type QuotationUnit,
  type QuoteDraft,
  type QuoteDraftBody,
  type RateLibrary,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { EmptyState } from '@tatva/ui-web/states/EmptyState';
import { ErrorPanel } from '@tatva/ui-web/states/ErrorPanel';
import { Dialog } from '@tatva/ui-web/ui/Dialog';
import { useOnline } from '@tatva/ui-web/ui/useOnline';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { signInFor } from '@/lib/member-shell';
import { QuoteShareActions } from './ProQuotes';
import { FIRM_PATHS, firmClient } from './firm/firm-client';
import { jobQuote, quoteClient, type QuoteJobApi } from './quote-client';
import { QuoteView } from './QuoteView';
import styles from './quote.module.css';
import spine from './spine.module.css';

const SAVE_AFTER_MS = 1_000;
const todayIst = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const daysOn = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** A save refused by the server, with its own words for the person. */
class Refused extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    readonly details: Record<string, unknown>,
  ) {
    super(code);
  }
}

/** Where a quote is built: a job of the marketplace, or a firm's job for an outside client. */
interface QuotePlace {
  api: QuoteJobApi;
  rates: typeof quoteClient.rates;
  here: string;
  back: { href: string; label: string };
  details: { href: string; needed: string };
  send: {
    label: string;
    busy: string;
    check: string;
    failed: string;
    done: (n: string | null) => string;
  };
  ask: (client: string) => string;
  askBody: (client: string, version: number, total: string, fees: readonly string[]) => string;
  status: Record<Exclude<QuoteDocument['status'], 'withdrawn'> | 'expired', string>;
}
const forJob = (jobId: string): QuotePlace => ({
  api: jobQuote(jobId),
  rates: quoteClient.rates,
  here: `/pro/quotes/${encodeURIComponent(jobId)}`,
  back: { href: '/pro/quotes', label: B.list },
  details: { href: '/pro/quotes/details', needed: B.detailsNeeded },
  send: {
    label: B.send,
    busy: 'Sending',
    check: B.sendCheck,
    failed: 'The quote was not sent. Try again.',
    done: B.sent,
  },
  ask: B.sendTitle,
  askBody: B.sendBody,
  status: B.status,
});
const forFirm = (firmId: string, jobId: string): QuotePlace => ({
  api: firmClient.quote(firmId, jobId),
  rates: () => firmClient.rates(firmId),
  here: FIRM_PATHS.quote(firmId, jobId),
  back: { href: FIRM_PATHS.job(firmId, jobId), label: F.backToJob },
  details: { href: FIRM_PATHS.details(firmId), needed: F.detailsNeeded },
  send: {
    label: F.finalise,
    busy: 'Saving',
    check: F.finaliseCheck,
    failed: 'That could not be saved. Try again.',
    done: F.finalised,
  },
  ask: () => `${F.finalise}?`,
  askBody: (_client, version, total) => `Version ${version}, ${total}. ${F.finaliseBody}`,
  status: { ...B.status, sent: F.quote.final, accepted: F.recorded, superseded: F.quote.replaced },
});

type Load =
  | { kind: 'loading' }
  | { kind: 'gone' }
  | { kind: 'failed' }
  | { kind: 'ready'; draft: QuoteDraft };

/**
 * INT-05 FR-3 to FR-5 and FR-9 (switch `quotation_studio`): the professional builds, checks and
 * sends one job's quote on the web. The page holds what was typed
 * and says plainly whether Tatva has it yet; until then its figures come from the server's own engine.
 */
export function QuoteBuilder({ jobId, firmId }: { jobId: string; firmId?: string }) {
  const place = useMemo(() => (firmId ? forFirm(firmId, jobId) : forJob(jobId)), [firmId, jobId]);
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [tick, setTick] = useState(0);
  const [sent, setSent] = useState<QuoteDocument | null>(null);
  useEffect(() => {
    let live = true;
    void place.api.draft().then((r) => {
      if (!live) return;
      if (r.status === 401) return window.location.assign(signInFor(place.here));
      setLoad(
        r.ok
          ? { kind: 'ready', draft: r.data }
          : { kind: r.status === 404 || r.status === 403 ? 'gone' : 'failed' },
      );
    });
    return () => {
      live = false;
    };
  }, [place, tick]);
  if (load.kind === 'loading')
    return (
      <p role="status" className={styles.muted}>
        Loading
      </p>
    );
  if (load.kind === 'gone')
    return (
      <EmptyState icon="project" title="This quote is not available" headingLevel={1}>
        The job may have ended, or it belongs to someone else.
      </EmptyState>
    );
  if (load.kind === 'failed')
    return (
      <ErrorPanel
        onRetry={() => {
          setLoad({ kind: 'loading' });
          setTick((n) => n + 1);
        }}
      />
    );
  if (sent)
    return (
      <article className={spine.page} aria-labelledby="sent-title" data-testid="quote-sent">
        <Link href={place.back.href}>{place.back.label}</Link>
        <h1 id="sent-title" className="t-title-1" tabIndex={-1} ref={(el) => el?.focus()}>
          {place.send.done(sent.quote_number)}
        </h1>
        {firmId ? <p className={styles.muted}>{F.nothingSent}</p> : null}
        <QuoteShareActions
          api={place.api}
          version={sent.version}
          quoteNumber={sent.quote_number}
          business={sent.business?.business_name ?? ''}
          validUntil={sent.valid_until}
        />
        <button
          type="button"
          className={buttonClass('tertiary')}
          onClick={() => {
            setSent(null);
            setLoad({ kind: 'loading' });
            setTick((n) => n + 1);
          }}
        >
          {B.revise}
        </button>
        <QuoteView doc={sent} name={load.draft.client_name} chosen={null} mine />
      </article>
    );
  return <Builder key={tick} place={place} draft={load.draft} onSent={setSent} />;
}

/** The newest version that was sent, above a draft that revises it. */
function Sent({ place, version }: { place: QuotePlace; version: number }) {
  const [doc, setDoc] = useState<QuoteDocument | null>(null);
  useEffect(() => {
    let live = true;
    void place.api.document(version).then((r) => live && r.ok && setDoc(r.data));
    return () => {
      live = false;
    };
  }, [place, version]);
  if (!doc || doc.status === 'draft' || doc.quote_number === null) return null;
  return (
    <section className={styles.summary} aria-label={Q.number(doc.quote_number, doc.version)}>
      <p>
        {Q.number(doc.quote_number, doc.version)}, {doc.totals.total.display}.{' '}
        {doc.status === 'withdrawn' ? place.status.superseded : place.status[doc.status]}
      </p>
      <QuoteShareActions
        api={place.api}
        version={doc.version}
        quoteNumber={doc.quote_number}
        business={doc.business?.business_name ?? ''}
        validUntil={doc.valid_until}
      />
    </section>
  );
}

function Builder({
  place,
  draft,
  onSent,
}: {
  place: QuotePlace;
  draft: QuoteDraft;
  onSent: (doc: QuoteDocument) => void;
}) {
  const online = useOnline();
  const [body, setBody] = useState<QuoteDraftBody>(draft.body);
  const [fees, setFees] = useState<DraftFeeOption[]>(draft.fee_options);
  const [doc, setDoc] = useState<QuoteDocument | null>(draft.document);
  const [state, setState] = useState<DraftSaveState>('clean');
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rates, setRates] = useState<RateLibrary | null>(null);
  const issues = useRef<HTMLHeadingElement>(null);
  const saver = useMemo(
    () =>
      draftSaver({
        save: async (b, f) => {
          const r = await place.api.saveDraft(b, f);
          if (!r.ok) throw new Refused(r.code, r.status, r.details);
          return r.data;
        },
        onState: (s, d, e) => {
          setState(s);
          if (d) setDoc(d);
          if (s === 'failed')
            setError(
              // Tatva answered and said no. Anything else is the connection, or Tatva itself.
              e instanceof Refused && e.status >= 400 && e.status < 500 && e.status !== 429
                ? saveRefusal(e.code, e.details)
                : null,
            );
          else setError(null);
        },
        later: (fn) => {
          const t = setTimeout(fn, SAVE_AFTER_MS);
          return () => clearTimeout(t);
        },
      }),
    [place],
  );
  useEffect(() => () => saver.stop(), [saver]);
  // Back online: what waited is sent.
  useEffect(() => {
    if (online) void saver.flush();
  }, [online, saver]);
  const unsaved = state === 'unsaved' || state === 'failed' || state === 'saving';
  useEffect(() => {
    if (!unsaved) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [unsaved]);
  useEffect(() => {
    let live = true;
    void place.rates().then((r) => live && r.ok && setRates(r.data));
    return () => {
      live = false;
    };
  }, [place]);

  const change = (next: Partial<QuoteDraftBody>, nextFees = fees) => {
    const b = { ...body, ...next };
    setBody(b);
    setFees(nextFees);
    saver.change(b, nextFees);
  };
  const setLine = (key: string, next: PricedDraftLine | null) =>
    change({
      lines: next
        ? body.lines.map((l) => (l.line_key === key ? next : l))
        : body.lines.filter((l) => l.line_key !== key),
    });
  const setFee = (n: number, next: DraftFeeOption | null) =>
    change({}, next ? fees.map((f, i) => (i === n ? next : f)) : fees.filter((_, i) => i !== n));
  // Both people confirmed these, so they stay in the quote as they are.
  const fixed = (m: QuoteDraftBody['milestones'][number]) =>
    !!m.milestone_key && draft.confirmed_stages?.includes(m.milestone_key) === true;
  const setStage = (n: number, next: QuoteDraftBody['milestones'][number] | null) =>
    change({
      milestones: next
        ? body.milestones.map((m, i) => (i === n ? next : m))
        : body.milestones.filter((_, i) => i !== n),
    });

  const today = todayIst();
  const problemsWith = (d: QuoteDocument | null) =>
    sendProblems(draft, body, fees, d, reason, today).map((p) =>
      p.at === 'business' ? { ...p, text: place.details.needed } : p,
    );
  const problems = problemsWith(doc);
  // Worked out here while a change is on its way, by the engine Tatva stores it with; then Tatva's.
  const live = useMemo(
    () => (unsaved ? liveFigures(draft.gst_registered, body, fees, doc) : null),
    [unsaved, draft.gst_registered, body, fees, doc],
  );
  const taxRows = unsaved ? live?.tax_rows : doc?.tax_rows;
  const total = unsaved ? live?.total : doc?.totals.total;
  // What keeps the draft from being stored. The connection has no part in it.
  const missing = unsaved ? storeProblems(body, fees)[0] : undefined;
  // With no GSTIN a rate changes nothing. One already chosen stays in reach, to be taken off.
  const noGstin = draft.business_ready && !draft.gst_registered;
  const asksGst = (rate: number | null) => !noGstin || (rate ?? 0) > 0;
  const rooms = [...new Set(body.lines.map((l) => l.room))];
  const unpriced = body.lines.filter((l) => l.rate_paise === 0).length;
  const priced = new Map(
    (doc?.rooms ?? []).flatMap((r) => r.lines.map((l) => [l.line_id, l.amount.display] as const)),
  );
  /** Finishes the save the client's figures come from, checks, then asks before anything is sent. */
  const ask = async () => {
    setError(null);
    setChecked(true);
    // A revision nobody has changed yet is not on Tatva: it is stored first, so its figures exist.
    if (!saver.document() && !doc) saver.change(body, fees);
    setBusy(true);
    const stored = await saver.flush();
    setBusy(false);
    if (problems.length > 0 || problemsWith(saver.document() ?? doc).length > 0)
      issues.current?.focus();
    else if (stored) setConfirming(true);
  };
  const send = async () => {
    setBusy(true);
    if (!(await saver.flush())) {
      setBusy(false);
      setConfirming(false);
      return;
    }
    const r = await place.api.send(draft.needs_reason ? reason : '');
    if (!r.ok) {
      setBusy(false);
      setConfirming(false);
      const why = r.details.reason;
      const gone = missingStages(r.details);
      setError(
        gone.length > 0
          ? B.stageMissing(gone)
          : why === 'professional_not_verified'
            ? 'Tatva is still checking your profile. You can send once it is verified.'
            : why === 'business_details' || why === 'business_details_changed'
              ? 'Your business details changed. Open them, save, and try again.'
              : why === 'stages_over_option'
                ? Q.stagesOverSend(overOptions(r.details))
                : r.code === 'BLOCKED_TEXT'
                  ? 'Remove phone numbers and links from what you wrote.'
                  : r.code === 'RATE_LIMITED'
                    ? 'You have sent many quotes this hour. Try again later.'
                    : place.send.failed,
      );
      return;
    }
    const full = await place.api.document(draft.version);
    setBusy(false);
    setConfirming(false);
    if (full.ok) onSent(full.data);
    else setError(`${place.send.done(null)}. Go back to open it.`);
  };
  const goTo = (at: string) => {
    const el = document.getElementById(`at-${at}`);
    el?.scrollIntoView({ block: 'center' });
    (el?.querySelector<HTMLElement>('input, select, textarea, a') ?? el)?.focus();
  };

  return (
    <article className={spine.page} aria-labelledby="builder-title">
      <Link href={place.back.href}>{place.back.label}</Link>
      <div className={spine.head}>
        <h1 id="builder-title" className="t-title-1">
          {B.title} for {draft.client_name}
        </h1>
        <p role="status" className={styles.muted} data-testid="save-state">
          {!online || state === 'failed' || state === 'unsaved'
            ? unsaved
              ? missing
                ? B.notSavedMissing(missing.text)
                : B.notSaved
              : ''
            : state === 'saving'
              ? B.saving
              : state === 'saved'
                ? B.saved
                : ''}
        </p>
      </div>
      <p className={styles.muted}>
        {draft.job_title}. {Q.number(null, draft.version)}
      </p>
      {unsaved && (!online || state === 'failed') ? (
        <div className={styles.summary} role="alert">
          <p>{error ?? 'Your changes are on this page only. Keep it open until they are saved.'}</p>
          <button
            type="button"
            className={buttonClass('secondary')}
            disabled={!online}
            onClick={() => void saver.flush()}
          >
            Save now
          </button>
        </div>
      ) : null}
      {draft.version > 1 ? <Sent place={place} version={draft.version - 1} /> : null}
      {draft.business_ready ? null : (
        <p id="at-business">
          <Link href={place.details.href}>{place.details.needed}</Link>
        </p>
      )}

      <section id="at-lines" className={styles.stack} aria-labelledby="rooms-title">
        <h2 id="rooms-title" className="t-title-2">
          {B.rooms}
        </h2>
        {rooms.map((room) => (
          <fieldset key={room ?? ''} className={styles.group}>
            <legend className="t-title-3">{room ?? Q.noRoom}</legend>
            {body.lines
              .filter((l) => l.room === room)
              .map((l) => (
                <Line
                  key={l.line_key}
                  line={l}
                  asksGst={asksGst(l.tax_rate_percent)}
                  amount={
                    state === 'saved' || state === 'clean' ? priced.get(l.line_key!) : undefined
                  }
                  onChange={(next) => setLine(l.line_key!, next)}
                />
              ))}
          </fieldset>
        ))}
        <AddLine
          rooms={rooms.filter((r): r is string => r !== null)}
          rates={rates}
          gstMode={body.gst_mode}
          onAdd={(l) => change({ lines: [...body.lines, l] })}
        />
      </section>

      <section id="at-details" className={styles.stack} aria-labelledby="terms-title">
        <h2 id="terms-title" className="t-title-2">
          GST, discount and dates
        </h2>
        <div className={styles.cells}>
          {noGstin ? (
            <p className={styles.small}>{B.noGstin}</p>
          ) : (
            <label className={styles.field}>
              Prices
              <select
                value={body.gst_mode ?? ''}
                onChange={(e) =>
                  change({ gst_mode: (e.target.value || null) as QuoteDraftBody['gst_mode'] })
                }
              >
                <option value="exclusive">Before GST</option>
                <option value="inclusive">Including GST</option>
                <option value="">No GST on this quote</option>
              </select>
            </label>
          )}
          <label className={styles.field}>
            {B.place}
            <select
              value={body.place_of_supply_state_code ?? ''}
              onChange={(e) => change({ place_of_supply_state_code: e.target.value || null })}
            >
              <option value="">Choose the state</option>
              {GST_STATE_CHOICES.map(({ value: code, label: name }) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <Discounts
            label="Discount on the whole quote"
            value={body.document_discount}
            onChange={(document_discount) => change({ document_discount })}
          />
          <label className={styles.field}>
            {B.validity}
            <input
              type="date"
              value={body.valid_until ?? ''}
              min={today}
              max={daysOn(today, 90)}
              onChange={(e) => {
                const v = e.target.value;
                // A date outside the allowed days is not taken: the server would refuse the draft.
                if (v >= today && v <= daysOn(today, 90)) change({ valid_until: v });
              }}
            />
            <span className={styles.small}>At most 90 days from today.</span>
          </label>
        </div>
        <label className={styles.field}>
          {Q.paymentTerms}
          <textarea
            rows={3}
            maxLength={2000}
            value={body.payment_terms}
            onChange={(e) => change({ payment_terms: e.target.value })}
          />
        </label>
      </section>

      <section className={styles.stack} aria-labelledby="fees-title">
        <h2 id="fees-title" className="t-title-2">
          {Q.options}
        </h2>
        {fees.map((f, i) => (
          <fieldset key={i} id={`at-fee:${i}`} className={styles.group}>
            <legend className="t-title-3">Option {i + 1}</legend>
            <div className={styles.cells}>
              <label className={styles.field}>
                Name
                <input
                  value={f.title}
                  maxLength={80}
                  onChange={(e) => setFee(i, { ...f, title: e.target.value })}
                />
              </label>
              <FeeAmount option={f} onChange={(basis) => setFee(i, { ...f, basis })} />
              {asksGst(f.tax.rate_percent) ? (
                <label className={styles.field}>
                  {Q.gst}
                  <select
                    value={lineTaxValue({
                      tax_treatment: f.tax.treatment,
                      tax_rate_percent: f.tax.rate_percent,
                    })}
                    onChange={(e) => {
                      const t = lineTaxFrom(e.target.value);
                      setFee(i, {
                        ...f,
                        tax: { treatment: t.tax_treatment, rate_percent: t.tax_rate_percent },
                      });
                    }}
                  >
                    {LINE_TAX_CHOICES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
            </div>
            {(
              [
                ['scope', Q.scope],
                ['deliverables', Q.deliverables],
                ['exclusions', Q.exclusions],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className={styles.field}>
                {label}
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={f[k]}
                  onChange={(e) => setFee(i, { ...f, [k]: e.target.value })}
                />
              </label>
            ))}
            <button
              type="button"
              className={buttonClass('tertiary')}
              onClick={() => setFee(i, null)}
            >
              {B.removeLine(f.title.trim() || `option ${i + 1}`)}
            </button>
          </fieldset>
        ))}
        {fees.length < 3 ? (
          <button
            type="button"
            className={buttonClass('secondary')}
            onClick={() =>
              change({}, [
                ...fees,
                {
                  title: '',
                  basis: { method: 'fixed', amount_paise: 0 },
                  tax: { treatment: 'taxable', rate_percent: null },
                  scope: '',
                  deliverables: '',
                  exclusions: '',
                },
              ])
            }
          >
            {B.addFee}
          </button>
        ) : (
          <p className={styles.muted}>{B.feeMax}</p>
        )}
      </section>

      <section className={styles.stack} aria-labelledby="stages-title">
        <h2 id="stages-title" className="t-title-2">
          {Q.milestones}
        </h2>
        <p className={styles.muted}>{Q.milestonesNote}</p>
        {body.milestones.map((m, i) => (
          <div key={m.milestone_key ?? i} id={`at-stage:${i}`} className={styles.cells}>
            <label className={styles.field}>
              Milestone {i + 1}
              <input
                value={m.title}
                maxLength={120}
                disabled={fixed(m)}
                onChange={(e) => setStage(i, { ...m, title: e.target.value })}
              />
            </label>
            <Amount
              label={m.amount.basis === 'percent' ? B.stageShare : 'Amount in rupees'}
              value={
                m.amount.basis === 'percent'
                  ? String(m.amount.percent)
                  : paiseAsText(m.amount.amount_paise)
              }
              read={(t) => {
                if (m.amount.basis === 'fixed') {
                  const paise = paiseFromText(t);
                  return paise === null
                    ? null
                    : { ...m, amount: { basis: 'fixed' as const, amount_paise: paise } };
                }
                const n = numberFromText(t);
                return n === null || n > 100
                  ? null
                  : { ...m, amount: { basis: 'percent' as const, percent: n } };
              }}
              disabled={fixed(m)}
              onChange={(next) => setStage(i, next)}
            />
            <label className={styles.field}>
              Planned date
              <input
                type="date"
                value={m.planned_date}
                min={today}
                disabled={fixed(m)}
                onChange={(e) => setStage(i, { ...m, planned_date: e.target.value })}
              />
            </label>
            {fixed(m) ? (
              <p className={styles.muted}>{B.stageConfirmed}</p>
            ) : (
              <button
                type="button"
                className={buttonClass('tertiary')}
                onClick={() => setStage(i, null)}
              >
                {B.removeLine(m.title.trim() || `milestone ${i + 1}`)}
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          className={buttonClass('secondary')}
          onClick={() =>
            change({
              milestones: [
                ...body.milestones,
                {
                  title: '',
                  // The date is the professional's to choose: it is never filled in for them.
                  planned_date: '',
                  amount: { basis: 'percent', percent: 0 },
                },
              ],
            })
          }
        >
          {B.addStage}
        </button>
      </section>

      <section className={styles.summary} aria-labelledby="send-title" data-testid="quote-send">
        <h2 id="send-title" className="t-title-2">
          {Q.total} <span className={styles.figure}>{total?.display ?? ''}</span>
          {total && unpriced > 0 ? `, ${B.soFar(unpriced)}` : null}
        </h2>
        {total
          ? taxRows?.map((r) => (
              <p key={r.rate_percent} className={styles.small}>
                {Q.taxRow(r.rate_percent, r.taxable.display)}: {r.tax.display}.{' '}
                {r.cgst && r.sgst
                  ? Q.cgstSgst(r.cgst.display, r.sgst.display)
                  : r.igst
                    ? Q.igst(r.igst.display)
                    : ''}
              </p>
            ))
          : null}
        {total && fees.length > 0 ? <p className={styles.small}>{Q.plusFee}</p> : null}
        {unsaved && !total ? (
          <p className={styles.muted}>The total shows once your changes are saved.</p>
        ) : null}
        {draft.needs_reason ? (
          <label id="at-reason" className={styles.field}>
            {B.reason}
            <input value={reason} maxLength={280} onChange={(e) => setReason(e.target.value)} />
          </label>
        ) : null}
        {checked && problems.length > 0 ? (
          <div className={styles.tight}>
            <h3 ref={issues} tabIndex={-1} className="t-title-3">
              {place.send.check}
            </h3>
            <ul className={styles.rows} data-testid="quote-issues">
              {problems.map((p) => (
                <li key={`${p.at}-${p.text}`} className={styles.row}>
                  <span>{p.text}</span>
                  <button
                    type="button"
                    className={buttonClass('tertiary')}
                    aria-label={`${B.goTo}: ${p.text}`}
                    onClick={() => goTo(p.at)}
                  >
                    {B.goTo}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {error ? <p role="alert">{error}</p> : null}
        <button
          type="button"
          className={buttonClass('primary')}
          disabled={busy || !online}
          onClick={() => void ask()}
        >
          {busy && confirming ? place.send.busy : place.send.label}
        </button>
        <p className={styles.small}>{Q.record}</p>
      </section>
      {/* Kept in the page so that closing it hands the focus back to the button. */}
      <Dialog
        open={confirming}
        title={place.ask(draft.client_name)}
        body={
          confirming
            ? place.askBody(
                draft.client_name,
                draft.version,
                doc?.totals.total.display ?? '',
                (doc?.fee_options ?? []).map((f) => `${f.title} ${f.total.display}`),
              )
            : null
        }
        confirmLabel={place.send.label}
        confirmLoadingLabel={place.send.busy}
        submitting={busy}
        onClose={() => setConfirming(false)}
        onConfirm={() => void send()}
      />
    </article>
  );
}

/** A typed figure. What cannot be read is kept on screen, said to be wrong, and not saved. */
function Amount<T>({
  label,
  value,
  disabled,
  read,
  onChange,
}: {
  label: string;
  disabled?: boolean;
  value: string;
  read: (typed: string) => T | null;
  onChange: (next: T) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const shown = typed ?? value;
  const wrong = typed !== null && typed.trim() !== '' && read(typed) === null;
  return (
    <label className={styles.field}>
      {label}
      <input
        inputMode="decimal"
        value={shown}
        disabled={disabled}
        aria-invalid={wrong || undefined}
        onChange={(e) => {
          setTyped(e.target.value);
          const next = read(e.target.value);
          if (next !== null) onChange(next);
        }}
        onBlur={() => wrong || setTyped(null)}
      />
      {wrong ? <span role="alert">Enter a number, for example 1250.50.</span> : null}
    </label>
  );
}

function Discounts({
  label,
  value,
  onChange,
}: {
  label: string;
  value: PricedDraftLine['discount'];
  onChange: (next: PricedDraftLine['discount']) => void;
}) {
  return (
    <>
      <label className={styles.field}>
        {label}
        <select
          value={value?.kind ?? ''}
          onChange={(e) =>
            onChange(
              e.target.value === 'percent'
                ? { kind: 'percent', percent: 0 }
                : e.target.value === 'fixed'
                  ? { kind: 'fixed', amount_paise: 0 }
                  : null,
            )
          }
        >
          <option value="">No discount</option>
          <option value="percent">Percent</option>
          <option value="fixed">Rupees</option>
        </select>
      </label>
      {value?.kind === 'percent' ? (
        <Amount
          key="percent"
          label="Discount (%)"
          value={String(value.percent)}
          read={(t) => {
            const n = numberFromText(t);
            return n === null || n > 100 ? null : { kind: 'percent' as const, percent: n };
          }}
          onChange={onChange}
        />
      ) : value?.kind === 'fixed' ? (
        <Amount
          key="fixed"
          label="Discount in rupees"
          value={paiseAsText(value.amount_paise)}
          read={(t) => {
            const paise = paiseFromText(t);
            return paise === null ? null : { kind: 'fixed' as const, amount_paise: paise };
          }}
          onChange={onChange}
        />
      ) : null}
    </>
  );
}

function FeeAmount({
  option,
  onChange,
}: {
  option: DraftFeeOption;
  onChange: (basis: DraftFeeOption['basis']) => void;
}) {
  const b = option.basis;
  const rupees = (label: string, paise: number, set: (p: number) => DraftFeeOption['basis']) => (
    <Amount
      key={`${b.method}-${label}`}
      label={label}
      value={paiseAsText(paise)}
      read={(t) => {
        const p = paiseFromText(t);
        return p === null ? null : set(p);
      }}
      onChange={onChange}
    />
  );
  return (
    <>
      <label className={styles.field}>
        How the fee is worked out
        <select
          value={b.method}
          onChange={(e) =>
            onChange(
              e.target.value === 'per_sq_ft'
                ? { method: 'per_sq_ft', area_sq_ft: 0, rate_paise: 0 }
                : e.target.value === 'percentage'
                  ? { method: 'percentage', percent: 0, cost_base_paise: 0 }
                  : { method: 'fixed', amount_paise: 0 },
            )
          }
        >
          <option value="fixed">Fixed amount</option>
          <option value="per_sq_ft">Per sq ft</option>
          <option value="percentage">Percent of a cost</option>
        </select>
      </label>
      {b.method === 'fixed' ? (
        rupees('Fee in rupees', b.amount_paise, (p) => ({ ...b, amount_paise: p }))
      ) : b.method === 'per_sq_ft' ? (
        <>
          <Amount
            key="area"
            label="Area in sq ft"
            value={String(b.area_sq_ft)}
            read={(t) => {
              const n = numberFromText(t);
              return n === null || n > 1_000_000 ? null : { ...b, area_sq_ft: n };
            }}
            onChange={onChange}
          />
          {rupees('Rate per sq ft', b.rate_paise, (p) => ({ ...b, rate_paise: p }))}
        </>
      ) : (
        <>
          <Amount
            key="percent"
            label="Percent"
            value={String(b.percent)}
            read={(t) => {
              const n = numberFromText(t);
              return n === null || n > 100 ? null : { ...b, percent: n };
            }}
            onChange={onChange}
          />
          {rupees('Of a cost of (rupees)', b.cost_base_paise, (p) => ({
            ...b,
            cost_base_paise: p,
          }))}
        </>
      )}
    </>
  );
}

function Line({
  line: l,
  amount,
  asksGst,
  onChange,
}: {
  line: PricedDraftLine;
  amount: string | undefined;
  asksGst: boolean;
  onChange: (next: PricedDraftLine | null) => void;
}) {
  const units: QuotationUnit[] =
    l.pricing_method === 'area'
      ? ['sq_ft', 'sq_m']
      : l.pricing_method === 'lump_sum'
        ? ['lot']
        : (Object.keys(QUOTATION_UNIT_LABEL) as QuotationUnit[]);
  const size = (label: string, k: 'quantity' | 'length' | 'width', max: number) => (
    <Amount
      key={`${l.pricing_method}-${k}`}
      label={label}
      value={l[k] === null ? '' : String(l[k])}
      read={(t) => {
        const n = numberFromText(t);
        return n === null || n > max ? null : { ...l, [k]: n };
      }}
      onChange={onChange}
    />
  );
  return (
    <div id={`at-line:${l.line_key}`} className={styles.line} data-testid="quote-line">
      <div className={styles.cells}>
        <label className={styles.field}>
          Item
          <input
            value={l.label}
            maxLength={120}
            onChange={(e) => onChange({ ...l, label: e.target.value })}
          />
        </label>
        <label className={styles.field}>
          How it is priced
          <select
            value={l.pricing_method}
            onChange={(e) => onChange(withMethod(l, e.target.value as PricingMethod))}
          >
            {Object.entries(PRICING_METHOD_TEXT).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        {l.pricing_method === 'unit' ? size('Quantity', 'quantity', 1_000_000) : null}
        {l.pricing_method === 'area' ? (
          <>
            {size('Length', 'length', 100_000)}
            {size('Width', 'width', 100_000)}
          </>
        ) : null}
        {units.length > 1 ? (
          <label className={styles.field}>
            Unit
            <select
              value={l.unit}
              onChange={(e) => onChange({ ...l, unit: e.target.value as QuotationUnit })}
            >
              {units.map((u) => (
                <option key={u} value={u}>
                  {QUOTATION_UNIT_LABEL[u]}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <Amount
          label={l.pricing_method === 'lump_sum' ? 'Amount in rupees' : 'Rate in rupees'}
          value={l.rate_paise === 0 ? '' : paiseAsText(l.rate_paise)}
          read={(t) => {
            const paise = paiseFromText(t);
            return paise === null ? null : { ...l, rate_paise: paise };
          }}
          onChange={onChange}
        />
        {asksGst ? (
          <label className={styles.field}>
            {Q.gst}
            <select
              value={lineTaxValue(l)}
              onChange={(e) => onChange({ ...l, ...lineTaxFrom(e.target.value) })}
            >
              {LINE_TAX_CHOICES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <Discounts
          label={Q.discount}
          value={l.discount}
          onChange={(discount) => onChange({ ...l, discount })}
        />
      </div>
      <div className={styles.row}>
        {/* A line with no rate has no price: never shown as an amount of nothing. */}
        <span>{l.rate_paise === 0 ? B.rateNeeded : (amount ?? '')}</span>
        <button type="button" className={buttonClass('tertiary')} onClick={() => onChange(null)}>
          {B.removeLine(l.label.trim() || 'this item')}
        </button>
      </div>
    </div>
  );
}

function AddLine({
  rooms,
  rates,
  gstMode,
  onAdd,
}: {
  rooms: string[];
  rates: RateLibrary | null;
  gstMode: QuoteDraftBody['gst_mode'];
  onAdd: (l: PricedDraftLine) => void;
}) {
  const [room, setRoom] = useState('');
  const known = [
    ...new Set([
      ...rooms,
      ...(rates?.project_types ?? []).flatMap((t) =>
        t.archived ? [] : t.rooms.filter((r) => !r.archived && r.name).map((r) => r.name),
      ),
    ]),
  ];
  const items = (rates?.project_types ?? []).flatMap((t) =>
    t.archived
      ? []
      : t.rooms.flatMap((r) =>
          r.archived
            ? []
            : r.items.filter((i) => !i.archived).map((i) => ({ i, room: r.name, from: t.name })),
        ),
  );
  /** A firm's rate file has no rooms. */
  const own = items.filter((x) => !x.room);
  const add = (l: Partial<PricedDraftLine>, inRoom: string) =>
    onAdd({ ...blankDraftLine(crypto.randomUUID(), inRoom.trim() || null), ...l });
  return (
    <div className={styles.summary}>
      <label className={styles.field}>
        Room (leave empty for the whole home)
        <input
          list="quote-rooms"
          value={room}
          maxLength={60}
          onChange={(e) => setRoom(e.target.value)}
        />
        <datalist id="quote-rooms">
          {known.map((r) => (
            <option key={r} value={r} />
          ))}
        </datalist>
      </label>
      <div className={styles.actions}>
        <button type="button" className={buttonClass('secondary')} onClick={() => add({}, room)}>
          {B.addLine}
        </button>
        {items.length > 0 ? (
          <label className={styles.field}>
            {B.addFromRates}
            <select
              value=""
              onChange={(e) => {
                const found = items.find((x) => x.i.id === e.target.value);
                if (!found) return;
                const { i } = found;
                add(
                  {
                    label: i.name,
                    description: i.description || null,
                    unit: i.unit,
                    // A rate file is kept before GST; this quote may write its prices with GST.
                    rate_paise:
                      !found.room && gstMode === 'inclusive'
                        ? Math.round((i.rate_paise * (100 + (i.tax_rate_percent ?? 0))) / 100)
                        : i.rate_paise,
                    pricing_method: i.pricing_method,
                    quantity: i.pricing_method === 'unit' ? 1 : null,
                    tax_treatment: i.tax_treatment,
                    tax_rate_percent: i.tax_rate_percent,
                  },
                  room || found.room,
                );
              }}
            >
              <option value="">Choose an item</option>
              {own.length > 0 ? (
                <optgroup label={`${own[0]!.from}, before GST`}>
                  {own.map(({ i }) => (
                    <option key={i.id} value={i.id}>
                      {i.name}, {i.rate.display}
                      {i.description ? `, ${i.description}` : ''}
                    </option>
                  ))}
                </optgroup>
              ) : null}
              {items
                .filter((x) => x.room)
                .map(({ i, room: r }) => (
                  <option key={i.id} value={i.id}>
                    {r}: {i.name}, {i.rate.display}
                  </option>
                ))}
            </select>
          </label>
        ) : null}
      </div>
    </div>
  );
}
