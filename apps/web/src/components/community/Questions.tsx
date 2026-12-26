'use client';

import {
  CommunityLimitsSetting,
  QUESTION_DECLINE_LABELS,
  QuestionDeclineReason,
  type MyPhotoQuestion,
  type PhotoQuestionStatus,
  type ProPhotoQuestion,
  type QuestionPhoto,
} from '@tatva/contracts';
import type { IconName } from '@tatva/icons/web';
import { buttonClass, EmptyState, Sheet } from '@tatva/ui-web';
import { CheckboxField, TextAreaField } from '@tatva/ui-web/ui/Field';
import { StatusPill, type Tone } from '@tatva/ui-web/ui/Status';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { RowSkeleton } from '@/components/member/NotificationsList';
import { enquireHref } from '@/lib/enquiry-look';
import type { MemberResult } from '@/lib/member-api';
import { projectPath } from '@/lib/seo';
import { communityApi, goSignIn, hasSession } from './community-client';
import styles from './community.module.css';
import { ReadFailed, SignInFirst } from './FollowingFeed';
import { ReportBlock } from './ReportBlock';
import {
  HOMES,
  momentWords,
  PRO_DECLINE_LABEL,
  refusalWords,
  STATUS_LABEL,
  REPORT,
  type Refusal,
} from './homes-copy';

/** Status by icon and word, never by colour alone. */
const LOOK: Record<PhotoQuestionStatus, { tone: Tone; icon: IconName }> = {
  waiting: { tone: 'info', icon: 'status-pending' },
  answered: { tone: 'success', icon: 'status-success' },
  declined: { tone: 'neutral', icon: 'status-cancelled' },
  expired: { tone: 'neutral', icon: 'status-unavailable' },
};

type Page<T> = { data: T[]; next_cursor: string | null };
type List<T> =
  | { kind: 'loading' }
  | { kind: 'signed_out' }
  | { kind: 'gone' }
  | { kind: 'failed' }
  | { kind: 'ready'; page: Page<T>; more: 'idle' | 'loading' | 'failed' };

/** A private list, read in the browser and kept in memory only. `load` must be stable. */
function useList<T extends { id: string }>(
  load: (cursor?: string) => Promise<MemberResult<Page<T>>>,
) {
  const [state, setState] = useState<List<T>>({ kind: 'loading' });
  const turn = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++turn.current;
    const next = await (async (): Promise<List<T>> => {
      if (!hasSession()) return { kind: 'signed_out' };
      const r = await load();
      if (r.ok) return { kind: 'ready', page: r.data, more: 'idle' };
      if (r.status === 401) return { kind: 'signed_out' };
      return { kind: r.status === 404 || r.status === 403 ? 'gone' : 'failed' };
    })();
    // An answer for an older filter never replaces a newer one.
    if (mine === turn.current) setState(next);
  }, [load]);
  useEffect(() => {
    void reload();
  }, [reload]);
  const more = async () => {
    if (state.kind !== 'ready' || !state.page.next_cursor || state.more === 'loading') return;
    const mine = turn.current;
    setState({ ...state, more: 'loading' });
    const r = await load(state.page.next_cursor);
    if (mine !== turn.current) return;
    setState((s) => {
      if (s.kind !== 'ready') return s;
      if (!r.ok) return { ...s, more: 'failed' };
      const known = new Set(s.page.data.map((q) => q.id));
      return {
        kind: 'ready',
        more: 'idle',
        page: {
          data: [...s.page.data, ...r.data.data.filter((q) => !known.has(q.id))],
          next_cursor: r.data.next_cursor,
        },
      };
    });
  };
  return { state, reload, more };
}

function More({ status, onMore }: { status: 'idle' | 'loading' | 'failed'; onMore: () => void }) {
  return (
    <div className={styles.actions}>
      <button
        type="button"
        className={buttonClass('secondary')}
        disabled={status === 'loading'}
        onClick={onMore}
      >
        {HOMES.more}
      </button>
      {status === 'failed' ? (
        <p role="alert" className={styles.problem}>
          {HOMES.moreFailed}
        </p>
      ) : null}
    </div>
  );
}

function QuestionCard({
  photo,
  who,
  status,
  children,
}: {
  photo: QuestionPhoto;
  who: string;
  status: PhotoQuestionStatus;
  children: ReactNode;
}) {
  return (
    <li className={styles.question} data-testid="question">
      <div className={styles.questionHead}>
        {photo.image ? (
          // eslint-disable-next-line @next/next/no-img-element -- a signed link from the payload
          <img src={photo.image.url} alt={photo.image.alt} className={styles.thumb} />
        ) : (
          <span className={styles.thumb} aria-hidden="true" />
        )}
        <div>
          <StatusPill {...LOOK[status]} label={STATUS_LABEL[status]} />
          <strong>{photo.project_title}</strong>
          <span className={styles.muted}>{who}</span>
        </div>
      </div>
      {photo.image ? null : <p className={styles.muted}>{HOMES.photoGone}</p>}
      {children}
    </li>
  );
}

const Muted = ({ children }: { children: ReactNode }) => <p className={styles.muted}>{children}</p>;

/**
 * PT-09 My questions: what this member asked and where each stands. A consultation is offered
 * where the server says the professional still takes requests and the request exists on this site.
 */
export function MyQuestions({ consult }: { consult: boolean }) {
  const { state, reload, more } = useList<MyPhotoQuestion>(communityApi.mine);
  if (state.kind === 'loading') return <RowSkeleton label={HOMES.loadingQuestions} />;
  if (state.kind === 'signed_out')
    return (
      <SignInFirst title={HOMES.signInQuestionsTitle}>{HOMES.signInQuestionsBody}</SignInFirst>
    );
  if (state.kind !== 'ready')
    return <ReadFailed title={HOMES.questionsFailed} onRetry={() => void reload()} />;
  if (state.page.data.length === 0)
    return (
      <EmptyState
        icon="messages"
        title={HOMES.questionsEmptyTitle}
        action={
          <Link href="/community" className={buttonClass('secondary')}>
            {HOMES.seeHomes}
          </Link>
        }
      >
        {HOMES.questionsEmptyBody}
      </EmptyState>
    );
  return (
    <>
      <ul className={styles.list}>
        {state.page.data.map((q) => (
          <QuestionCard
            key={q.id}
            photo={q.photo}
            who={HOMES.to(q.professional.display_name)}
            status={q.status}
          >
            <p>{q.question}</p>
            {q.question_held ? <Muted>{HOMES.questionHeld}</Muted> : null}
            {q.status === 'waiting' ? (
              <Muted>{HOMES.waitingUntil(momentWords(q.expires_at))}</Muted>
            ) : null}
            {q.status === 'expired' ? <Muted>{HOMES.expired}</Muted> : null}
            {q.status === 'declined' ? (
              <Muted>
                {q.decline_reason
                  ? HOMES.declinedBecause(QUESTION_DECLINE_LABELS[q.decline_reason])
                  : HOMES.declinedPlain}
              </Muted>
            ) : null}
            {q.answer_held ? (
              <Muted>{HOMES.answerHeld}</Muted>
            ) : q.answer ? (
              <div className={styles.answer}>
                <Muted>{HOMES.answerFrom(q.professional.display_name)}</Muted>
                <p>{q.answer}</p>
                {q.answer_public ? <Muted>{HOMES.answerPublic}</Muted> : null}
                <ReportBlock
                  target={{ type: 'photo_answer', id: q.id }}
                  block={{ professional_id: q.professional.id }}
                  name={q.professional.display_name}
                  onBlocked={() => void reload()}
                  onReportedClose={() => void reload()}
                />
              </div>
            ) : null}
            {(q.offer_consultation && consult) || q.photo.image ? (
              <div className={styles.actions}>
                {q.offer_consultation && consult ? (
                  <Link href={enquireHref(q.professional.slug)} className={buttonClass('primary')}>
                    {HOMES.consult}
                  </Link>
                ) : null}
                {q.photo.image ? (
                  <Link
                    href={projectPath(q.professional.slug, q.photo.project_id)}
                    className={styles.link}
                  >
                    {HOMES.openHome}
                  </Link>
                ) : null}
              </div>
            ) : null}
          </QuestionCard>
        ))}
      </ul>
      {state.page.next_cursor ? <More status={state.more} onMore={() => void more()} /> : null}
    </>
  );
}

const waitingOnly = (cursor?: string) => communityApi.forPro('waiting', cursor);
const everything = (cursor?: string) => communityApi.forPro(null, cursor);

/**
 * PT-09 FR-7 on the web: the professional answers or declines before the time shown. The asker is
 * a first name only. Publishing is offered only while the public switch (legal gate) is on.
 */
export function ProQuestions({ canPublish }: { canPublish: boolean }) {
  const [all, setAll] = useState(false);
  const { state, reload, more } = useList<ProPhotoQuestion>(all ? everything : waitingOnly);
  const [act, setAct] = useState<{ kind: 'answer' | 'decline'; q: ProPhotoQuestion } | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const done = (words: string) => {
    setAct(null);
    setSaid(words);
    void reload();
  };

  return (
    <div className={styles.section}>
      <h1 className="t-title-1">{HOMES.proTitle}</h1>
      {state.kind === 'gone' ? (
        <p>{HOMES.proOff}</p>
      ) : (
        <>
          <div className={styles.toggle} role="group" aria-label={HOMES.proFilter}>
            <button type="button" aria-pressed={!all} onClick={() => setAll(false)}>
              {HOMES.filterWaiting}
            </button>
            <button type="button" aria-pressed={all} onClick={() => setAll(true)}>
              {HOMES.filterAll}
            </button>
          </div>
          <p role="status" className={styles.muted}>
            {said}
          </p>
          {state.kind === 'loading' ? (
            <RowSkeleton label={HOMES.loadingQuestions} />
          ) : state.kind === 'signed_out' ? (
            <SignInFirst title={HOMES.signInQuestionsTitle}>{HOMES.proEmptyBody}</SignInFirst>
          ) : state.kind === 'failed' ? (
            <ReadFailed title={HOMES.questionsFailed} onRetry={() => void reload()} />
          ) : state.page.data.length === 0 ? (
            <EmptyState icon="messages" title={all ? HOMES.proEmptyAllTitle : HOMES.proEmptyTitle}>
              {HOMES.proEmptyBody}
            </EmptyState>
          ) : (
            <>
              <ul className={styles.list}>
                {state.page.data.map((q) => (
                  <ProCard
                    key={q.id}
                    q={q}
                    onAct={(kind) => setAct({ kind, q })}
                    onBlocked={() => done(REPORT.blocked(q.asker_first_name ?? REPORT.member))}
                    onReported={() => void reload()}
                  />
                ))}
              </ul>
              {state.page.next_cursor ? (
                <More status={state.more} onMore={() => void more()} />
              ) : null}
            </>
          )}
        </>
      )}
      <Sheet
        open={act !== null}
        title={act?.kind === 'decline' ? HOMES.declineSheet : HOMES.answerSheet}
        onClose={() => setAct(null)}
      >
        {act?.kind === 'answer' ? (
          <AnswerForm
            q={act.q}
            canPublish={canPublish}
            onDone={done}
            onStale={() => void reload()}
          />
        ) : act ? (
          <DeclineForm q={act.q} onDone={done} onStale={() => void reload()} />
        ) : null}
      </Sheet>
    </div>
  );
}

function ProCard({
  q,
  onAct,
  onBlocked,
  onReported,
}: {
  q: ProPhotoQuestion;
  onAct: (kind: 'answer' | 'decline') => void;
  onBlocked: () => void;
  onReported: () => void;
}) {
  return (
    <QuestionCard photo={q.photo} who={HOMES.asked(q.asker_first_name)} status={q.status}>
      {q.question_held || q.question === null ? (
        <Muted>{HOMES.proQuestionHeld}</Muted>
      ) : (
        <p>{q.question}</p>
      )}
      {q.status === 'waiting' ? <Muted>{HOMES.answerBy(momentWords(q.expires_at))}</Muted> : null}
      {q.status === 'expired' ? <Muted>{HOMES.proExpired}</Muted> : null}
      {q.status === 'declined' && q.decline_reason ? (
        <Muted>{HOMES.proDeclined(PRO_DECLINE_LABEL[q.decline_reason])}</Muted>
      ) : null}
      {q.answer ? (
        <div className={styles.answer}>
          <Muted>{HOMES.yourAnswer}</Muted>
          <p>{q.answer}</p>
          <Muted>
            {q.answer_held
              ? HOMES.proAnswerHeld
              : q.answer_public
                ? HOMES.proAnswerPublic
                : HOMES.proAnswerPrivate}
          </Muted>
        </div>
      ) : null}
      {q.status === 'waiting' ? (
        <div className={styles.actions}>
          {q.question_held ? null : (
            <button
              type="button"
              className={buttonClass('primary')}
              onClick={() => onAct('answer')}
            >
              {HOMES.answer}
            </button>
          )}
          <button
            type="button"
            className={buttonClass('secondary')}
            onClick={() => onAct('decline')}
          >
            {HOMES.decline}
          </button>
        </div>
      ) : null}
      {q.question === null ? null : (
        <ReportBlock
          target={{ type: 'photo_question', id: q.id }}
          block={{ question_id: q.id }}
          name={q.asker_first_name ?? REPORT.member}
          onBlocked={onBlocked}
          onReportedClose={onReported}
        />
      )}
    </QuestionCard>
  );
}

interface ActProps {
  q: ProPhotoQuestion;
  onDone: (words: string) => void;
  /** Settled elsewhere or gone: the list behind is out of date. */
  onStale: () => void;
}

/** One write at a time, and its refusal kept for the form to say. */
function useSettle({ onDone, onStale }: Pick<ActProps, 'onDone' | 'onStale'>) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Refusal | null>(null);
  const run = async (write: () => Promise<MemberResult<unknown>>, words: string) => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    const r = await write();
    setBusy(false);
    if (r.ok) return onDone(words);
    if (r.status === 401) return goSignIn();
    setProblem(r);
    if (r.code === 'INVALID_STATE' || r.code === 'NOT_FOUND') onStale();
  };
  return { busy, problem, setProblem, run };
}
const FALLBACK = "Couldn't send. Your words are kept here.";
const ANSWER_MAX = CommunityLimitsSetting.parse({}).answer_max_chars;

function AnswerForm({ q, canPublish, onDone, onStale }: ActProps & { canPublish: boolean }) {
  const [text, setText] = useState('');
  const [publish, setPublish] = useState(false);
  const { busy, problem, setProblem, run } = useSettle({ onDone, onStale });
  const send = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    // Never a wish to publish that the professional was not offered.
    void run(() => communityApi.answer(q.id, text.trim(), canPublish && publish), HOMES.answered);
  };
  return (
    <form className={styles.form} onSubmit={send} noValidate>
      <p className={styles.plain}>{q.question}</p>
      <div>
        <TextAreaField
          label={HOMES.yourAnswer}
          helper={HOMES.noContact}
          error={problem ? refusalWords(problem, FALLBACK) : null}
          value={text}
          maxLength={ANSWER_MAX}
          rows={6}
          onChange={(e) => {
            setText(e.target.value);
            setProblem(null);
          }}
        />
        <p className={styles.count}>{HOMES.count(text.length, ANSWER_MAX)}</p>
      </div>
      {canPublish ? (
        <CheckboxField
          label={HOMES.publish}
          helper={HOMES.publishHelper}
          checked={publish}
          onChange={(e) => setPublish(e.target.checked)}
        />
      ) : (
        <Muted>{HOMES.privateOnly}</Muted>
      )}
      <div className={styles.actions}>
        <button
          type="submit"
          className={buttonClass('primary')}
          // Not `disabled` while sending: that would drop focus out of the sheet.
          aria-disabled={busy}
          disabled={text.trim() === ''}
        >
          {busy ? HOMES.sending : HOMES.sendAnswer}
        </button>
      </div>
    </form>
  );
}

function DeclineForm({ q, onDone, onStale }: ActProps) {
  const [reason, setReason] = useState<QuestionDeclineReason | null>(null);
  const [missing, setMissing] = useState(false);
  const { busy, problem, run } = useSettle({ onDone, onStale });
  const send = (e: FormEvent) => {
    e.preventDefault();
    if (!reason) return setMissing(true);
    void run(() => communityApi.decline(q.id, reason), HOMES.declineDone);
  };
  const words = missing ? HOMES.chooseReason : problem ? refusalWords(problem, FALLBACK) : null;
  return (
    <form className={styles.form} onSubmit={send}>
      <fieldset>
        <legend className={styles.muted}>{HOMES.declineLead}</legend>
        {QuestionDeclineReason.options.map((r) => (
          <label key={r} className={styles.radio}>
            <input
              type="radio"
              name="reason"
              value={r}
              checked={reason === r}
              onChange={() => {
                setReason(r);
                setMissing(false);
              }}
            />
            {PRO_DECLINE_LABEL[r]}
          </label>
        ))}
      </fieldset>
      {words ? (
        <p role="alert" className={styles.problem}>
          {words}
        </p>
      ) : null}
      <div className={styles.actions}>
        <button type="submit" className={buttonClass('primary')} aria-disabled={busy}>
          {busy ? HOMES.sending : HOMES.decline}
        </button>
      </div>
    </form>
  );
}
