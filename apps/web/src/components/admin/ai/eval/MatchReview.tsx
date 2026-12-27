'use client';

import {
  AdminFileLink,
  AdminMatchReviews,
  type AdminMatchToReview,
  type ConceptSimilarReason,
} from '@tatva/contracts';
import { useCallback, useEffect, useState } from 'react';
import { z } from 'zod';
import { Button } from '@/components/ui/Button';
import { useOnline } from '@/components/ui/useOnline';
import { AccessReasonDialog } from '@/components/verification/AccessReason';
import { AdminApiError, adminPost, adminRead, isSignedOut, OFFLINE_LINE } from '@/lib/admin-client';
import { percentText } from '@/lib/ai-admin-model';
import styles from './eval.module.css';

/** AI-09 (AC-5) suggested product review words. */
export const MATCH_COPY = {
  title: 'Suggested products',
  intro:
    'Products that Shop the look suggested for a Tatva AI concept. Say if each one is similar in style or material. The member is never named here.',
  loading: 'Loading the next suggested product.',
  empty: 'No suggested products yet',
  emptyLine: 'They appear here after members open Shop the look on a concept.',
  done: 'You have reviewed every suggested product.',
  failed: "We couldn't load the suggested products. Try again.",
  saveFailed: "We couldn't save this answer. Nothing was saved. Try again.",
  gone: 'This suggestion is no longer there. The next one is shown.',
  retry: 'Try again',
  question: 'Is this product similar in style or material to the concept?',
  yes: 'Yes, similar',
  no: 'No, not similar',
  noPicture:
    'The concept picture is private and is not open to you. Judge from the style and materials below.',
  showPicture: 'Show the concept picture',
  hidePicture: 'Hide the concept picture',
  pictureFailed: "We couldn't open the picture. Try again.",
  pictureAlt: 'Tatva AI concept, not measured',
  notRecorded: 'Not recorded',
  left: (n: number) => `${n} ${n === 1 ? 'product' : 'products'} left for you`,
  noAnswers: 'No answers yet',
} as const;

const REASON: Record<ConceptSimilarReason, string> = {
  style: 'Same style',
  material: 'Same material',
};
const list = (xs: readonly string[]) => (xs.length ? xs.join(', ') : MATCH_COPY.notRecorded);

/** The counts, always with the rate, never a rate alone. */
export function MatchTotals({ data }: { data: AdminMatchReviews }) {
  const t = data.totals;
  const rate = (similar: number, ratings: number) =>
    ratings === 0
      ? MATCH_COPY.noAnswers
      : `${percentText(similar / ratings)} similar (${similar} of ${ratings} answers)`;
  return (
    <section className={styles.review} aria-label="Review results">
      <h2 className="t-title-2">Results so far</h2>
      <p className={styles.line}>
        {t.reviewed} of {t.shown} suggested products reviewed by {t.raters}{' '}
        {t.raters === 1 ? 'person' : 'people'}. {rate(t.similar, t.ratings)}.
      </p>
      {data.by_reason.map((r) => (
        <p key={r.reason} className={styles.line}>
          {REASON[r.reason]}: {rate(r.similar, r.ratings)}.
        </p>
      ))}
    </section>
  );
}

/** One suggestion as drawn (pure). */
export function MatchView({
  match,
  left,
  picture = null,
  busy = false,
  offline = false,
  problem = null,
  onPicture,
  onAnswer,
}: {
  match: AdminMatchToReview;
  left: number;
  picture?: string | null;
  busy?: boolean;
  offline?: boolean;
  problem?: string | null;
  onPicture?: () => void;
  onAnswer?: (similar: boolean) => void;
}) {
  const line = offline ? OFFLINE_LINE : problem;
  const rows = [
    ['Suggested for', match.item],
    ['Why it was suggested', list(match.reasons.map((r) => REASON[r]))],
    ['Concept style', match.concept.style ?? MATCH_COPY.notRecorded],
    ['Product styles', list(match.product.styles)],
    ['Concept materials', list(match.concept.materials)],
    ['Product materials', list(match.product.materials)],
  ] as const;
  return (
    <section className={styles.review} aria-label={MATCH_COPY.title}>
      <p className={styles.progress} aria-live="polite">
        {MATCH_COPY.left(left)}
      </p>
      <div>
        <h2 className="t-title-2">{match.product.name}</h2>
        <p className={styles.line}>{match.product.maker}</p>
      </div>
      <dl className={styles.facts}>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt className={styles.label}>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {match.picture_file_id === null ? (
        <p className={styles.line}>{MATCH_COPY.noPicture}</p>
      ) : (
        <>
          {picture ? (
            <figure className={styles.input}>
              {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed link */}
              <img
                src={picture}
                alt={MATCH_COPY.pictureAlt}
                className={styles.image}
                referrerPolicy="no-referrer"
              />
              <figcaption className={styles.caption}>{MATCH_COPY.pictureAlt}</figcaption>
            </figure>
          ) : null}
          <div>
            <Button size="sm" variant="tertiary" disabled={offline} onClick={onPicture}>
              {picture ? MATCH_COPY.hidePicture : MATCH_COPY.showPicture}
            </Button>
          </div>
        </>
      )}
      <fieldset className={styles.choices}>
        <legend className={styles.label}>{MATCH_COPY.question}</legend>
        <Button disabled={busy || offline} onClick={() => onAnswer?.(true)}>
          {MATCH_COPY.yes}
        </Button>
        <Button variant="secondary" disabled={busy || offline} onClick={() => onAnswer?.(false)}>
          {MATCH_COPY.no}
        </Button>
      </fieldset>
      {line ? (
        <p className={styles.problem} role="alert">
          {line}
        </p>
      ) : null}
    </section>
  );
}

type View =
  | { kind: 'loading' }
  | { kind: 'error'; line: string }
  | { kind: 'ready'; data: AdminMatchReviews };

const lineFor = (err: unknown, fallback: string) =>
  err instanceof AdminApiError && err.code === 'NETWORK' ? OFFLINE_LINE : fallback;

async function fetchView(): Promise<View> {
  try {
    return { kind: 'ready', data: await adminRead('/ai/match-reviews', AdminMatchReviews) };
  } catch (err) {
    return { kind: 'error', line: lineFor(err, MATCH_COPY.failed) };
  }
}

/** One suggested product at a time; the picture opens only through the recorded file read. */
export function MatchReview() {
  const online = useOnline();
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [picture, setPicture] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void fetchView().then((v) => {
      if (live) setView(v);
    });
    return () => {
      live = false;
    };
  }, []);

  const load = useCallback(async (line: string | null = null) => {
    setPicture(null);
    setProblem(line);
    setView(await fetchView());
  }, []);

  const next = view.kind === 'ready' ? view.data.next : null;

  async function answer(similar: boolean) {
    if (!next || busy) return;
    setBusy(true);
    try {
      await adminPost(
        '/ai/match-reviews',
        { output_id: next.output_id, product_id: next.product.id, similar },
        z.unknown(),
      );
      await load();
    } catch (err) {
      const status = err instanceof AdminApiError ? err.status : undefined;
      // Answered in another tab, or the member deleted the project: go on to the next one.
      if (status === 409) await load();
      else if (status === 404) await load(MATCH_COPY.gone);
      else setProblem(lineFor(err, MATCH_COPY.saveFailed));
    } finally {
      setBusy(false);
    }
  }

  async function openPicture(reason: string) {
    if (!next?.picture_file_id) return;
    setBusy(true);
    setProblem(null);
    try {
      const link = await adminRead(`/files/${next.picture_file_id}`, AdminFileLink, {
        accessReason: reason,
      });
      setPicture(link.url);
    } catch (err) {
      if (!isSignedOut(err)) setProblem(lineFor(err, MATCH_COPY.pictureFailed));
    } finally {
      setAsking(false);
      setBusy(false);
    }
  }

  if (view.kind === 'loading')
    return (
      <p className={styles.line} role="status">
        {MATCH_COPY.loading}
      </p>
    );
  if (view.kind === 'error')
    return (
      <section className={styles.review} aria-label={MATCH_COPY.title}>
        <p className={styles.problem} role="alert">
          {view.line}
        </p>
        <div>
          <Button size="sm" variant="secondary" onClick={() => void load()}>
            {MATCH_COPY.retry}
          </Button>
        </div>
      </section>
    );
  const { data } = view;
  return (
    <div className={styles.review}>
      {next ? (
        <MatchView
          match={next}
          left={data.left}
          picture={picture}
          busy={busy}
          offline={!online}
          problem={problem}
          onPicture={() => (picture ? setPicture(null) : setAsking(true))}
          onAnswer={(s) => void answer(s)}
        />
      ) : (
        <section className={styles.review} aria-label={MATCH_COPY.title}>
          <h2 className="t-title-2">{data.totals.shown ? MATCH_COPY.done : MATCH_COPY.empty}</h2>
          {data.totals.shown ? null : <p className={styles.line}>{MATCH_COPY.emptyLine}</p>}
        </section>
      )}
      {data.totals.shown ? <MatchTotals data={data} /> : null}
      <AccessReasonDialog
        open={asking}
        kind="ai_output"
        submitting={busy}
        onConfirm={(r) => void openPicture(r)}
        onClose={() => setAsking(false)}
      />
    </div>
  );
}
