'use client';

import type { FollowingPage, ProfessionalCard } from '@tatva/contracts';
import { buttonClass, EmptyState } from '@tatva/ui-web';
import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { RowSkeleton } from '@/components/member/NotificationsList';
import { profilePath } from '@/lib/seo';
import {
  communityApi,
  goSignIn,
  hasSession,
  memberId,
  readSeen,
  writeSeen,
} from './community-client';
import styles from './community.module.css';
import { FollowButton } from './Follow';
import { HomeStoryCard } from './HomeStoryCard';
import { HOMES } from './homes-copy';

type State =
  | { kind: 'loading' }
  | { kind: 'signed_out' }
  | { kind: 'failed' }
  | { kind: 'ready'; page: FollowingPage; seen: string | null; moreFailed?: boolean };

/** What a visitor sees in Following and My questions: why, and one way in. */
export function SignInFirst({ title, children }: { title: string; children: ReactNode }) {
  return (
    <EmptyState
      icon="account"
      title={title}
      action={
        <button type="button" className={buttonClass('primary')} onClick={goSignIn}>
          {HOMES.signIn}
        </button>
      }
    >
      {children}
    </EmptyState>
  );
}

/** A read that did not work, in place, with one way to try again. */
export function ReadFailed({ title, onRetry }: { title: string; onRetry: () => void }) {
  return (
    <div role="alert" className={styles.section}>
      <h3 className="t-title-3">{title}</h3>
      <p className={styles.muted}>{HOMES.failedBody}</p>
      <div className={styles.actions}>
        <button type="button" className={buttonClass('secondary')} onClick={onRetry}>
          {HOMES.retry}
        </button>
      </div>
    </div>
  );
}

/** One read of the first page, with the last visit's mark taken before this visit replaces it. */
async function read(seenBefore?: string | null): Promise<State> {
  if (!hasSession()) return { kind: 'signed_out' };
  const [res, id] = await Promise.all([communityApi.following(), memberId()]);
  if (!res.ok) return { kind: res.status === 401 ? 'signed_out' : 'failed' };
  const seen = seenBefore !== undefined ? seenBefore : id ? readSeen(id) : null;
  if (id) writeSeen(id, seen, res.data.data[0]?.published_at ?? null);
  return { kind: 'ready', page: res.data, seen };
}

/**
 * PT-09 FR-5 Following: new homes from the professionals this member follows, newest first, with
 * "New" since their last visit in this browser. Private to the member.
 */
export function FollowingFeed() {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [more, setMore] = useState(false);

  useEffect(() => {
    let live = true;
    void read().then((s) => {
      if (live) setState(s);
    });
    return () => {
      live = false;
    };
  }, []);
  const seen = state.kind === 'ready' ? state.seen : undefined;
  const reload = useCallback(() => void read(seen).then(setState), [seen]);

  async function loadMore() {
    if (state.kind !== 'ready' || !state.page.next_cursor || more) return;
    setMore(true);
    const res = await communityApi.following(state.page.next_cursor);
    setMore(false);
    setState((s) => {
      if (s.kind !== 'ready') return s;
      if (!res.ok) return { ...s, moreFailed: true };
      // Followed professionals and boards come with the first page only.
      const known = new Set(s.page.data.map((h) => h.project_id));
      return {
        ...s,
        moreFailed: false,
        page: {
          ...s.page,
          next_cursor: res.data.next_cursor,
          data: [...s.page.data, ...res.data.data.filter((h) => !known.has(h.project_id))],
        },
      };
    });
  }

  if (state.kind === 'loading') return <RowSkeleton label={HOMES.loadingFollowing} />;
  if (state.kind === 'signed_out')
    return (
      <SignInFirst title={HOMES.signInFollowingTitle}>{HOMES.signInFollowingBody}</SignInFirst>
    );
  if (state.kind === 'failed') return <ReadFailed title={HOMES.followingFailed} onRetry={reload} />;

  const { page } = state;
  const none = page.professionals.length === 0;
  return (
    <div className={styles.stack}>
      {page.data.length === 0 ? (
        // Someone who follows only boards has them below, so nothing here says it is empty.
        none && page.boards.length > 0 ? null : (
          <EmptyState icon="people" title={none ? HOMES.followingEmptyTitle : HOMES.noNewTitle}>
            {none ? HOMES.followingEmptyBody : HOMES.noNewBody}
          </EmptyState>
        )
      ) : (
        <ul className={styles.grid}>
          {page.data.map((h) => (
            <li key={h.project_id}>
              <HomeStoryCard story={h} fresh={state.seen !== null && h.published_at > state.seen} />
            </li>
          ))}
        </ul>
      )}
      {page.next_cursor ? (
        <div className={styles.actions}>
          <button
            type="button"
            className={buttonClass('secondary')}
            disabled={more}
            onClick={() => void loadMore()}
          >
            {HOMES.more}
          </button>
          {state.moreFailed ? (
            <p role="alert" className={styles.problem}>
              {HOMES.moreFailed}
            </p>
          ) : null}
        </div>
      ) : null}
      {none ? <Suggested onFollow={reload} /> : null}
      {page.boards.length > 0 ? (
        <section className={styles.section} aria-labelledby="f-boards">
          <h3 id="f-boards" className="t-title-3">
            {HOMES.boards}
          </h3>
          <ul className={styles.list}>
            {page.boards.map((b) => (
              <li key={b.id} className={styles.row}>
                <span className={styles.rowText}>
                  <Link href={`/p/${b.id}`} className={styles.link}>
                    {b.title}
                  </Link>
                  <span className={styles.muted}>{HOMES.by(b.display_name)}</span>
                </span>
                <FollowButton
                  kind="board"
                  target={{ id: b.id, display_name: b.title }}
                  following
                  onChange={reload}
                />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {none ? null : (
        <section className={styles.section} aria-labelledby="f-pros">
          <h3 id="f-pros" className="t-title-3">
            {HOMES.youFollow}
          </h3>
          <ul className={styles.list}>
            {page.professionals.map((p) => (
              <ProRow
                key={p.id}
                pro={p}
                detail={p.is_sample ? HOMES.sample : null}
                following
                onChange={reload}
              />
            ))}
          </ul>
        </section>
      )}
      <p className={styles.muted}>{HOMES.followPrivate}</p>
    </div>
  );
}

function ProRow({
  pro,
  detail,
  following,
  onChange,
}: {
  pro: { id: string; slug: string; display_name: string };
  detail: string | null;
  following: boolean;
  onChange: () => void;
}) {
  return (
    <li className={styles.row}>
      <span className={styles.rowText}>
        <Link href={profilePath(pro.slug)} className={styles.link}>
          {pro.display_name}
        </Link>
        {detail ? <span className={styles.muted}>{detail}</span> : null}
      </span>
      <FollowButton target={pro} following={following} onChange={onChange} />
    </li>
  );
}

/** Three verified professionals from the directory; nothing when it cannot be read. */
function Suggested({ onFollow }: { onFollow: () => void }) {
  const [pros, setPros] = useState<ProfessionalCard[]>([]);
  useEffect(() => {
    let live = true;
    void communityApi.suggested().then((r) => {
      if (live && r.ok) setPros(r.data.data.slice(0, 3));
    });
    return () => {
      live = false;
    };
  }, []);
  if (pros.length === 0) return null;
  return (
    <section className={styles.section} aria-labelledby="f-suggested">
      <h3 id="f-suggested" className="t-title-3">
        {HOMES.suggested}
      </h3>
      <ul className={styles.list}>
        {pros.map((p) => (
          <ProRow
            key={p.id}
            pro={p}
            detail={p.primary_category.name}
            following={false}
            onChange={onFollow}
          />
        ))}
      </ul>
    </section>
  );
}
