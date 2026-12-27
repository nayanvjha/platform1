'use client';

import {
  AdminEvalNextImage,
  EVAL_IMAGE_FLAGS,
  EVAL_IMAGE_FLAG_LABEL,
  type AdminEvalImage,
  type AdminEvalImageRatingRequest,
  type EvalImageFlag,
  type StyleSlug,
} from '@tatva/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { Button, ButtonLink } from '@/components/ui/Button';
import { useOnline } from '@/components/ui/useOnline';
import { AdminApiError, adminPost, adminRead, OFFLINE_LINE } from '@/lib/admin-client';
import styles from './eval.module.css';

/** AI-11 (FR-4) single-picture rating words. */
export const PICTURE_COPY = {
  title: 'Rate pictures',
  loading: 'Loading the next picture.',
  empty: 'This round has no pictures to rate.',
  emptyLine: 'Pictures appear when a run stored its output. Fake runs store none.',
  failed: "We couldn't load the next picture. Try again.",
  saveFailed: "We couldn't save this rating. Nothing was saved. Try again.",
  retry: 'Try again',
  input: 'Room photo',
  noInput: 'The room photo is not available.',
  output: 'Tatva AI concept, not measured',
  left: (n: number) => `${n} ${n === 1 ? 'picture' : 'pictures'} left for you`,
  quality: 'How good is this picture?',
  style: 'Which style is this?',
  flags: 'What is wrong with the room? (optional)',
  incomplete: 'Choose a score, and a style where it is asked.',
  keys: 'Keys: 1 to 5 for the score, Enter to save.',
  next: 'Save and next',
  saving: 'Saving',
  done: 'You have rated every picture of this round.',
  compare: 'Open the model comparison',
} as const;

export const QUALITY_LABEL: Record<number, string> = {
  1: '1. Unusable',
  2: '2. Poor',
  3: '3. Fair',
  4: '4. Good',
  5: '5. Excellent',
};

export interface PictureAnswer {
  quality: number | null;
  style: StyleSlug | null;
  flags: readonly EvalImageFlag[];
}
export const NO_ANSWER: PictureAnswer = { quality: null, style: null, flags: [] };

/** The rating body, or null while something that is asked has no answer. */
export function pictureBody(
  image: AdminEvalImage,
  a: PictureAnswer,
): AdminEvalImageRatingRequest | null {
  if (a.quality === null || (image.styles !== null && a.style === null)) return null;
  return {
    ref: image.ref,
    quality: a.quality,
    style: image.styles ? a.style : null,
    flags: [...a.flags],
  };
}

/** One picture as drawn (pure, so render tests can draw it). It never names a model. */
export function EvalPictureView({
  image,
  answer,
  saving = false,
  offline = false,
  problem = null,
  onChange,
  onSave,
}: {
  image: AdminEvalImage;
  answer: PictureAnswer;
  saving?: boolean;
  offline?: boolean;
  problem?: string | null;
  onChange?: (a: PictureAnswer) => void;
  onSave?: () => void;
}) {
  const set = (patch: Partial<PictureAnswer>) => onChange?.({ ...answer, ...patch });
  const line = offline ? OFFLINE_LINE : problem;
  return (
    <section className={styles.review} aria-label={PICTURE_COPY.title}>
      <p className={styles.progress} aria-live="polite">
        {PICTURE_COPY.left(image.left)}
      </p>
      <div className={styles.pair}>
        <figure className={styles.side}>
          {image.input_url ? (
            // eslint-disable-next-line @next/next/no-img-element -- short-lived signed link
            <img src={image.input_url} alt={PICTURE_COPY.input} className={styles.image} />
          ) : (
            <p className={styles.line}>{PICTURE_COPY.noInput}</p>
          )}
          <figcaption className={styles.caption}>{PICTURE_COPY.input}</figcaption>
        </figure>
        <figure className={styles.side}>
          {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed link */}
          <img src={image.url} alt="Picture to rate" className={styles.image} />
          <figcaption className={styles.caption}>{PICTURE_COPY.output}</figcaption>
        </figure>
      </div>
      <fieldset className={styles.choices}>
        <legend className={styles.label}>{PICTURE_COPY.quality}</legend>
        {[1, 2, 3, 4, 5].map((n) => (
          <Button
            key={n}
            size="sm"
            variant={answer.quality === n ? 'primary' : 'secondary'}
            aria-pressed={answer.quality === n}
            onClick={() => set({ quality: n })}
          >
            {QUALITY_LABEL[n]}
          </Button>
        ))}
      </fieldset>
      {image.styles ? (
        <fieldset className={styles.choices}>
          <legend className={styles.label}>{PICTURE_COPY.style}</legend>
          {image.styles.map((s) => (
            <Button
              key={s.slug}
              size="sm"
              variant={answer.style === s.slug ? 'primary' : 'secondary'}
              aria-pressed={answer.style === s.slug}
              onClick={() => set({ style: s.slug })}
            >
              {s.name}
            </Button>
          ))}
        </fieldset>
      ) : null}
      <fieldset className={styles.chips}>
        <legend className={styles.label}>{PICTURE_COPY.flags}</legend>
        {EVAL_IMAGE_FLAGS.map((f) => {
          const on = answer.flags.includes(f);
          return (
            <button
              key={f}
              type="button"
              className={`${styles.chip} ${on ? styles.chipOn : ''}`}
              aria-pressed={on}
              onClick={() =>
                set({ flags: on ? answer.flags.filter((x) => x !== f) : [...answer.flags, f] })
              }
            >
              {EVAL_IMAGE_FLAG_LABEL[f]}
            </button>
          );
        })}
      </fieldset>
      <p className={styles.hint}>{PICTURE_COPY.keys}</p>
      {line ? (
        <p className={styles.problem} role="alert">
          {line}
        </p>
      ) : null}
      <div>
        <Button
          onClick={onSave}
          disabled={offline || saving || pictureBody(image, answer) === null}
          loading={saving}
          loadingLabel={PICTURE_COPY.saving}
        >
          {PICTURE_COPY.next}
        </Button>
      </div>
    </section>
  );
}

type View =
  | { kind: 'loading' }
  | { kind: 'error'; line: string }
  | { kind: 'next'; next: AdminEvalNextImage };

const lineFor = (err: unknown, fallback: string) =>
  err instanceof AdminApiError && err.code === 'NETWORK' ? OFFLINE_LINE : fallback;

/** Loads one picture at a time, saves its rating and moves on. Works with the keyboard alone. */
export function EvalPictureReview({ runId }: { runId: string }) {
  const online = useOnline();
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [answer, setAnswer] = useState<PictureAnswer>(NO_ANSWER);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const base = `/ai/eval-runs/${encodeURIComponent(runId)}/images`;

  const fetchView = useCallback(async (): Promise<View> => {
    try {
      return { kind: 'next', next: await adminRead(`${base}/next`, AdminEvalNextImage) };
    } catch (err) {
      return { kind: 'error', line: lineFor(err, PICTURE_COPY.failed) };
    }
  }, [base]);

  const load = useCallback(async () => {
    setView({ kind: 'loading' });
    setAnswer(NO_ANSWER);
    setProblem(null);
    setView(await fetchView());
  }, [fetchView]);

  useEffect(() => {
    let live = true;
    void fetchView().then((v) => {
      if (live) setView(v);
    });
    return () => {
      live = false;
    };
  }, [fetchView]);

  const image = view.kind === 'next' && view.next.state === 'image' ? view.next.image : null;

  const save = useCallback(async () => {
    if (!image || saving || !online) return;
    const body = pictureBody(image, answer);
    if (!body) return setProblem(PICTURE_COPY.incomplete);
    setSaving(true);
    setProblem(null);
    try {
      await adminPost(`${base}/ratings`, body, z.unknown());
    } catch (err) {
      // Already rated in another tab: the answer is kept, so move on.
      if (!(err instanceof AdminApiError && err.status === 409)) {
        setSaving(false);
        setProblem(lineFor(err, PICTURE_COPY.saveFailed));
        return;
      }
    }
    setSaving(false);
    await load();
  }, [answer, base, image, load, online, saving]);

  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  }, [save]);

  const rating = image !== null;
  useEffect(() => {
    if (!rating) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (/^[1-5]$/.test(e.key)) {
        e.preventDefault();
        setAnswer((a) => ({ ...a, quality: Number(e.key) }));
        setProblem(null);
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (e.key === 'Enter' && tag !== 'BUTTON' && tag !== 'A') {
        e.preventDefault();
        void saveRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [rating]);

  if (view.kind === 'loading')
    return (
      <p className={styles.line} role="status">
        {PICTURE_COPY.loading}
      </p>
    );
  if (view.kind === 'error')
    return (
      <section className={styles.review} aria-label={PICTURE_COPY.title}>
        <p className={styles.problem} role="alert">
          {view.line}
        </p>
        <div>
          <Button size="sm" variant="secondary" onClick={() => void load()}>
            {PICTURE_COPY.retry}
          </Button>
        </div>
      </section>
    );
  if (!image)
    return (
      <section className={styles.review} aria-label={PICTURE_COPY.title}>
        {view.next.state === 'empty' ? (
          <>
            <p className={styles.line}>{PICTURE_COPY.empty}</p>
            <p className={styles.line}>{PICTURE_COPY.emptyLine}</p>
          </>
        ) : (
          <>
            <p className={styles.line}>{PICTURE_COPY.done}</p>
            <div>
              <ButtonLink href="/ai/eval/compare" size="sm">
                {PICTURE_COPY.compare}
              </ButtonLink>
            </div>
          </>
        )}
      </section>
    );
  return (
    <EvalPictureView
      image={image}
      answer={answer}
      saving={saving}
      offline={!online}
      problem={problem}
      onChange={(a) => {
        setAnswer(a);
        setProblem(null);
      }}
      onSave={() => void save()}
    />
  );
}
