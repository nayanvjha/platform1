'use client';

import {
  BlockCreated,
  ReportCreated,
  type CreateBlock,
  type ReportReason,
  type ReportTarget,
} from '@tatva/contracts';
import { REPORT_NOTE_MAX, reportNoteProblem, reportReasons, reportTitle } from '@tatva/core';
import { buttonClass, Sheet } from '@tatva/ui-web';
import { CheckboxField, TextAreaField } from '@tatva/ui-web/ui/Field';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { memberFetch } from '@/lib/member-api';
import { goSignIn, hasSession, moderationV2On } from './community-client';
import styles from './community.module.css';
import { REPORT } from './homes-copy';

/** What is reported: an item by its id, or a person as the reader knows them, never by a user id. */
export type ReportBlockTarget =
  | { type: Exclude<ReportTarget, 'user' | 'canvas_comment'>; id: string }
  /** MB-07: `share_token` is the comment link it was read on, for a reader with no other way to it. */
  | { type: 'canvas_comment'; id: string; share_token?: string }
  | { type: 'user'; professional_id: string }
  | { type: 'user'; conversation_id: string };

interface Props {
  target: ReportBlockTarget;
  /**
   * Who a block is about: never a user id the reader was not given. Left out where there is nobody to
   * block (a design of ours, the member's own Tatva AI picture, a review by a label): report only.
   */
  block?: CreateBlock;
  /** The person's name; only needed with `block`. */
  name?: string;
  /** After a block the item is no longer readable, so the page behind must move on. */
  onBlocked?: () => void;
  onReported?: () => void;
  /** PT-10 FR-3: the sheet closed after a report, so the item can leave without taking the thanks. */
  onReportedClose?: () => void;
}

/**
 * PT-09 FR-9 on the web: report a home, a question or an answer, block the other person, or both.
 * The same reasons and words as the phone's sheet; the server decides what a report does.
 */
export function ReportBlock(props: Props) {
  const [open, setOpen] = useState(false);
  const title = reportTitle(props.target.type, props.name ?? REPORT.member);
  const reported = useRef(false);
  const close = () => {
    setOpen(false);
    if (!reported.current) return;
    reported.current = false;
    props.onReportedClose?.();
  };
  return (
    <>
      <button
        type="button"
        className={styles.ask}
        onClick={() => (hasSession() ? setOpen(true) : goSignIn())}
      >
        {props.block ? REPORT.open : REPORT.openOnly}
        <span className="visually-hidden">: {title}</span>
      </button>
      <Sheet open={open} title={title} onClose={close}>
        {open ? (
          <ReportForm
            {...props}
            onReported={() => {
              reported.current = true;
              props.onReported?.();
            }}
          />
        ) : null}
      </Sheet>
    </>
  );
}

type Step = 'form' | 'confirm' | 'reported' | 'blocked';

export function ReportForm({ target, block, name = REPORT.member, onBlocked, onReported }: Props) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState('');
  const [also, setAlso] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [step, setStep] = useState<Step>('form');
  // PT-10: the privacy reason only while `mvx_moderation_v2` is on; until that is known, the six.
  const [privacy, setPrivacy] = useState(false);
  useEffect(() => {
    let live = true;
    void moderationV2On().then((on) => {
      if (live) setPrivacy(on);
    });
    return () => {
      live = false;
    };
  }, []);
  // The pressed button leaves with its step: focus goes to the new one, so Escape still closes.
  const here = useRef<HTMLDivElement>(null);
  const shown = useRef<Step>('form');
  useEffect(() => {
    if (shown.current !== step) here.current?.focus();
    shown.current = step;
  }, [step]);

  const blockNow = async (): Promise<boolean> => {
    const r = await memberFetch('/blocks', BlockCreated, { method: 'POST', body: block });
    if (r.ok || r.code === 'BLOCK_EXISTS') return true;
    if (r.status === 401) goSignIn();
    setProblem(
      r.status === 429
        ? REPORT.blockLimit
        : r.code === 'SELF_TARGET'
          ? REPORT.own
          : REPORT.blockFailed(name),
    );
    return false;
  };
  const doBlock = async () => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    const done = await blockNow();
    setBusy(false);
    if (done) {
      setStep('blocked');
      onBlocked?.();
    }
  };
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!reason) return setProblem(REPORT.chooseReason);
    if (reportNoteProblem(reason, note)) return setProblem(REPORT.noteRequired);
    setBusy(true);
    setProblem(null);
    const words = note.trim();
    const { type, ...which } = target;
    const r = await memberFetch('/reports', ReportCreated, {
      method: 'POST',
      body: {
        target_type: type,
        ...('id' in which ? { target_id: which.id } : which),
        ...('share_token' in which && which.share_token ? { share_token: which.share_token } : {}),
        reason,
        ...(words ? { note: words } : {}),
      },
    });
    // Reported before: the report stands, and a wish to block is still carried out.
    const stands = r.ok || r.code === 'REPORT_EXISTS';
    const blocked = stands && also ? await blockNow() : false;
    setBusy(false);
    if (!stands) {
      if (r.status === 401) return goSignIn();
      return setProblem(
        r.status === 429
          ? REPORT.reportLimit
          : r.code === 'SELF_TARGET'
            ? REPORT.own
            : r.code === 'NOT_FOUND'
              ? REPORT.gone
              : REPORT.failed,
      );
    }
    if (blocked) onBlocked?.();
    else onReported?.();
    setStep(blocked ? 'blocked' : 'reported');
  };

  if (step === 'reported' || step === 'blocked')
    return (
      <div ref={here} tabIndex={-1} className={styles.form}>
        <p role="status" className={styles.plain}>
          {step === 'reported' ? REPORT.thanks : REPORT.blocked(name)}
        </p>
        {/* The report was sent but the block was not: say so, and offer it again. */}
        {step === 'reported' && problem ? (
          <>
            <p role="alert" className={styles.problem}>
              {problem}
            </p>
            <div className={styles.actions}>
              <button
                type="button"
                className={buttonClass('secondary')}
                aria-disabled={busy}
                onClick={() => void doBlock()}
              >
                {REPORT.block(name)}
              </button>
            </div>
          </>
        ) : null}
      </div>
    );
  const alert = problem ? (
    <p role="alert" className={styles.problem}>
      {problem}
    </p>
  ) : null;
  if (step === 'confirm')
    return (
      <div ref={here} tabIndex={-1} className={styles.form}>
        <h3 className="t-title-3">{REPORT.blockTitle(name)}</h3>
        <ul className={styles.lines}>
          {REPORT.blockLines(name).map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
        {alert}
        <div className={styles.actions}>
          <button
            type="button"
            className={buttonClass('primary')}
            aria-disabled={busy}
            onClick={() => void doBlock()}
          >
            {busy ? REPORT.blocking : REPORT.block(name)}
          </button>
          <button
            type="button"
            className={buttonClass('secondary')}
            onClick={() => {
              setProblem(null);
              setStep('form');
            }}
          >
            {REPORT.back}
          </button>
        </div>
      </div>
    );
  return (
    <div ref={here} tabIndex={-1}>
      <form className={styles.form} onSubmit={(e) => void send(e)} noValidate>
        <fieldset>
          <legend className={styles.muted}>{REPORT.legend}</legend>
          {reportReasons(privacy).map((r) => (
            <label key={r.code} className={styles.radio}>
              <input
                type="radio"
                name="report-reason"
                value={r.code}
                checked={reason === r.code}
                onChange={() => {
                  setReason(r.code);
                  setProblem(null);
                }}
              />
              {r.label}
            </label>
          ))}
        </fieldset>
        <TextAreaField
          label={REPORT.note}
          helper={reason === 'other' ? REPORT.noteRequired : REPORT.noteOptional}
          value={note}
          maxLength={REPORT_NOTE_MAX}
          rows={3}
          onChange={(e) => {
            setNote(e.target.value);
            setProblem(null);
          }}
        />
        {block ? (
          <CheckboxField
            label={REPORT.also(name)}
            helper={REPORT.promise}
            checked={also}
            onChange={(e) => setAlso(e.target.checked)}
          />
        ) : null}
        {alert}
        <div className={styles.actions}>
          <button type="submit" className={buttonClass('primary')} aria-disabled={busy}>
            {busy ? REPORT.sending : REPORT.send}
          </button>
          {block ? (
            <button
              type="button"
              className={buttonClass('secondary')}
              onClick={() => {
                setProblem(null);
                setStep('confirm');
              }}
            >
              {REPORT.block(name)}
            </button>
          ) : null}
        </div>
      </form>
    </div>
  );
}
