'use client';

import {
  CommunityLimitsSetting,
  type AskControl,
  type HomeStoryState,
  type PublicPhotoAnswer,
} from '@tatva/contracts';
import { buttonClass, Sheet } from '@tatva/ui-web';
import { TextAreaField } from '@tatva/ui-web/ui/Field';
import Link from 'next/link';
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { enquireHref } from '@/lib/enquiry-look';
import { communityApi, goSignIn, hasSession } from './community-client';
import styles from './community.module.css';
import { FollowButton } from './Follow';
import { HOMES, refusalWords, type Refusal } from './homes-copy';
import { ReportBlock } from './ReportBlock';

/** The proposed working lengths; the server's own refusal wins when they were changed there. */
const LIMITS = CommunityLimitsSetting.parse({});

interface Story {
  /** Null until read, and when it could not be: the page then stays as it was before PT-09. */
  state: HomeStoryState | null;
  settled: boolean;
  ask: AskControl;
  /** The consultation request exists on this site. */
  consult: boolean;
  answersPublic: boolean;
  close: () => void;
}
const StoryContext = createContext<Story | null>(null);

/**
 * PT-09 FR-3: what this visitor may do on one home. The page itself is drawn on the server and the
 * same for everyone; Follow and the control under each photo wait for the caller's own answer.
 */
export function HomeStoryProvider({
  projectId,
  consult,
  answersPublic,
  children,
}: {
  projectId: string;
  consult: boolean;
  answersPublic: boolean;
  children: ReactNode;
}) {
  const [state, setState] = useState<HomeStoryState | null>(null);
  const [settled, setSettled] = useState(false);
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    let live = true;
    void communityApi.homeState(projectId).then((r) => {
      if (!live) return;
      if (r.ok) setState(r.data);
      setSettled(true);
    });
    return () => {
      live = false;
    };
  }, [projectId]);
  const picked: AskControl = !state
    ? 'none'
    : closed && state.ask === 'ask'
      ? 'consultation'
      : state.ask;
  return (
    <StoryContext.Provider
      value={{
        state,
        settled,
        ask: picked === 'consultation' && !consult ? 'none' : picked,
        consult,
        answersPublic,
        close: () => setClosed(true),
      }}
    >
      {children}
    </StoryContext.Provider>
  );
}

/** Follow on the home page; nothing for the professional's own home. */
export function HomeStoryFollow() {
  const story = useContext(StoryContext);
  if (!story?.state?.can_follow) return null;
  return (
    <div className={styles.follow}>
      <div className={styles.actions}>
        <FollowButton professional={story.state.professional} following={story.state.following} />
      </div>
      <p className={styles.muted}>{HOMES.followPrivate}</p>
      <ReportBlock
        target={{ type: 'portfolio_project', id: story.state.project_id }}
        block={{ professional_id: story.state.professional.id }}
        name={story.state.professional.display_name}
        // A blocked professional's home answers 404 from now on.
        onBlocked={() => window.location.assign('/community')}
        onReportedClose={() => window.location.assign('/community')}
      />
    </div>
  );
}

/**
 * Under one photo: the one control the server picked, then the answers its professional published
 * (only while the public switch is on). `lookHref` is the older "Ask about this photo" (INT-03),
 * kept where the server offers nothing of its own.
 */
export function PhotoAsk({
  image,
  lookHref,
}: {
  image: { id: string; alt: string; src: string };
  lookHref?: string;
}) {
  const story = useContext(StoryContext);
  const [open, setOpen] = useState(false);
  if (!story) return null;
  const { state, ask } = story;
  const name = <span className="visually-hidden">: {image.alt}</span>;
  return (
    <>
      {ask === 'ask' && state ? (
        <button
          type="button"
          className={styles.ask}
          onClick={() => (hasSession() ? setOpen(true) : goSignIn())}
        >
          {HOMES.askPhoto}
          {name}
        </button>
      ) : ask === 'consultation' && state ? (
        <Link
          href={enquireHref(state.professional.slug, {
            source: 'idea',
            portfolio_image_id: image.id,
          })}
          rel="nofollow"
          className={styles.ask}
        >
          {HOMES.consult}
          {name}
        </Link>
      ) : story.settled && lookHref ? (
        <Link href={lookHref} rel="nofollow" className={styles.ask}>
          {HOMES.askPhoto}
          {name}
        </Link>
      ) : null}
      {story.answersPublic ? <PublishedAnswers imageId={image.id} /> : null}
      {state ? (
        <Sheet open={open} title={HOMES.askPhoto} onClose={() => setOpen(false)}>
          <AskForm
            image={image}
            professional={state.professional}
            consult={story.consult}
            answersPublic={story.answersPublic}
            onClosed={story.close}
          />
        </Sheet>
      ) : null}
    </>
  );
}

/**
 * PT-09 FR-6: one private question about one photo. The words stay on a refusal, and the same
 * words sent again carry the same key, so a double press is never a second question.
 */
export function AskForm({
  image,
  professional,
  consult,
  answersPublic,
  onClosed,
}: {
  image: { id: string; alt: string; src: string };
  professional: { slug: string; display_name: string };
  consult: boolean;
  answersPublic: boolean;
  onClosed?: () => void;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState<Refusal | null>(null);
  const key = useRef<{ words: string; key: string } | null>(null);

  async function send(e: FormEvent) {
    e.preventDefault();
    const words = text.trim();
    if (busy) return;
    if (words.length < LIMITS.question_min_chars) {
      setProblem({
        status: 0,
        code: 'VALIDATION_FAILED',
        details: { min: LIMITS.question_min_chars },
      });
      return;
    }
    if (key.current?.words !== words) key.current = { words, key: crypto.randomUUID() };
    setBusy(true);
    setProblem(null);
    const res = await communityApi.ask(image.id, words, key.current.key);
    setBusy(false);
    if (res.ok) return setSent(true);
    if (res.status === 401) return goSignIn();
    setProblem(res);
    if (res.code === 'QUESTIONS_CLOSED') onClosed?.();
  }

  if (sent)
    return (
      <div className={styles.form}>
        <p role="status" className={styles.plain}>
          {HOMES.sent}
        </p>
        <Link href="/community?segment=questions" className={styles.link}>
          {HOMES.seeMine}
        </Link>
      </div>
    );
  const closed = problem?.code === 'QUESTIONS_CLOSED';
  return (
    <form className={styles.form} onSubmit={(e) => void send(e)} noValidate>
      <div className={styles.about}>
        {/* eslint-disable-next-line @next/next/no-img-element -- the public photo's own address */}
        <img src={image.src} alt={image.alt} className={styles.thumb} />
        <p className={styles.muted} data-testid="ask-note">
          {HOMES.onlyThey(professional.display_name)}{' '}
          {answersPublic ? HOMES.answersShown : HOMES.answerPrivate}
        </p>
      </div>
      <div>
        <TextAreaField
          label={HOMES.question}
          helper={HOMES.noContact}
          error={
            problem
              ? refusalWords(problem, "Couldn't send. Your words are kept here.", consult)
              : null
          }
          value={text}
          maxLength={LIMITS.question_max_chars}
          rows={4}
          onChange={(e) => {
            setText(e.target.value);
            setProblem(null);
          }}
        />
        <p className={styles.count}>{HOMES.count(text.length, LIMITS.question_max_chars)}</p>
      </div>
      <div className={styles.actions}>
        {closed ? (
          consult ? (
            <Link href={enquireHref(professional.slug)} className={buttonClass('primary')}>
              {HOMES.consult}
            </Link>
          ) : null
        ) : (
          <button
            type="submit"
            className={buttonClass('primary')}
            // Not `disabled` while sending: that would drop focus out of the sheet.
            aria-disabled={busy}
            disabled={text.trim() === ''}
          >
            {busy ? HOMES.sending : HOMES.send}
          </button>
        )}
      </div>
    </form>
  );
}

/** Published questions and answers of one photo; nothing when there are none. */
function PublishedAnswers({ imageId }: { imageId: string }) {
  const here = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState<PublicPhotoAnswer[]>([]);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let live = true;
    void communityApi.published(imageId).then((r) => {
      if (live && r.ok) setRows(r.data.data);
    });
    return () => {
      live = false;
    };
  }, [imageId]);
  // The reported answer goes with its button, so focus moves to this part first. The part itself
  // stays when its last answer goes, or the reader would be sent back to the top of the page.
  const [left, setLeft] = useState(false);
  const drop = (id: string) => {
    here.current?.focus();
    setLeft(true);
    setRows((all) => all.filter((x) => x.id !== id));
  };
  if (rows.length === 0 && !left) return null;
  return (
    <div ref={here} tabIndex={-1} className={styles.answers} data-testid="published-answers">
      {rows.length > 0 ? <h3 className="t-title-3">{HOMES.answersTitle}</h3> : null}
      <dl>
        {(all ? rows : rows.slice(0, 2)).map((r) => (
          <div key={r.id}>
            <dt>{r.question}</dt>
            <dd>{r.answer}</dd>
            <dd className={styles.muted}>{HOMES.answerFrom(r.professional.display_name)}</dd>
            <dd>
              <ReportBlock
                target={{ type: 'photo_answer', id: r.id }}
                block={{ professional_id: r.professional.id }}
                name={r.professional.display_name}
                onBlocked={() => window.location.assign('/community')}
                onReportedClose={() => drop(r.id)}
              />
            </dd>
          </div>
        ))}
      </dl>
      {!all && rows.length > 2 ? (
        <button type="button" className={styles.ask} onClick={() => setAll(true)}>
          {HOMES.more}
        </button>
      ) : null}
    </div>
  );
}
