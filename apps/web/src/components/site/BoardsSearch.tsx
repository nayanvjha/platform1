'use client';

import { BoardsSearchResult } from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { Skeleton } from '@/components/ui/Skeleton';
import { SEARCH_COPY } from '@/content/site/search';
import { memberFetch } from '@/lib/member-api';
import { carriedWords, carryWords } from '@/lib/search-scope';
import styles from './search-scope.module.css';
import site from './site.module.css';

const C = SEARCH_COPY.boards;
export const BOARDS_FIELD = 'boards-q';

type Answer = { ok: true; boards: BoardsSearchResult['data'] } | { ok: false; message: string };

/**
 * PT-06 FR-8: search over the member's own and shared boards, by note, title, section and what was
 * liked. The words stay in the request body, so unlike the other scopes nothing reaches the address.
 */
export function BoardsSearch() {
  // `turn` lets the same words be asked again after a failure.
  const [asked, setAsked] = useState(() => ({ q: carriedWords(), turn: 0 }));
  const [first] = useState(asked.q);
  const [answer, setAnswer] = useState<{ asked: typeof asked; result: Answer } | null>(null);
  const ready = asked.q.length >= 2;

  // Drawn, so the words are here now: a later visit starts empty.
  useEffect(() => carryWords(''), []);

  useEffect(() => {
    if (!ready) return;
    const gone = new AbortController();
    void memberFetch('/boards/search', BoardsSearchResult, {
      method: 'POST',
      body: { q: asked.q },
      signal: gone.signal,
    }).then((res) => {
      if (gone.signal.aborted) return;
      setAnswer({
        asked,
        result: res.ok
          ? { ok: true, boards: res.data.data }
          : {
              ok: false,
              message: res.code === 'NETWORK' ? C.offline : res.status === 429 ? C.busy : C.failed,
            },
      });
    });
    return () => gone.abort();
  }, [asked, ready]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const typed = new FormData(event.currentTarget).get('words');
    const q = typeof typed === 'string' ? typed.trim() : '';
    setAsked((a) => ({ q, turn: a.turn + 1 }));
  };
  const result = answer?.asked === asked ? answer.result : null;

  return (
    <>
      <form onSubmit={submit} role="search" className={site.searchForm}>
        <label htmlFor={BOARDS_FIELD} className="visually-hidden">
          {C.label}
        </label>
        <input
          id={BOARDS_FIELD}
          name="words"
          type="search"
          required
          minLength={2}
          maxLength={100}
          defaultValue={first}
          placeholder={C.placeholder}
          autoComplete="off"
          enterKeyHint="search"
          className={site.searchInput}
        />
        <button type="submit" className={buttonClass('primary', 'md')}>
          {SEARCH_COPY.submit}
        </button>
      </form>
      <div role="status">
        {!ready ? (
          <p className={site.muted}>{C.prompt}</p>
        ) : !result ? null : !result.ok ? (
          <p>{result.message}</p>
        ) : result.boards.length === 0 ? (
          <p className="t-title-3">{C.empty(asked.q)}</p>
        ) : (
          <p className={site.muted}>{C.count(result.boards.length)}</p>
        )}
      </div>
      {ready && !result ? <Skeleton variant="pill" label={C.searching} /> : null}
      {result && !result.ok ? (
        <div>
          <button
            type="button"
            className={buttonClass('secondary', 'md')}
            onClick={() => setAsked((a) => ({ ...a, turn: a.turn + 1 }))}
          >
            {C.retry}
          </button>
        </div>
      ) : null}
      {result?.ok && result.boards.length > 0 ? (
        <ul className={styles.boards} aria-label={C.results}>
          {result.boards.map((b) => (
            <li key={b.board_id} className={styles.board}>
              <span>
                <Link href={`/boards/${b.board_id}`} className={site.textLink} prefetch={false}>
                  {b.board_name}
                </Link>{' '}
                <span className={site.muted}>{C.line(b.total_items, b.shared)}</span>
              </span>
              {b.items.length > 0 ? (
                <ul className={styles.matches}>
                  {b.items.map((i) => (
                    <li key={i.item_id}>{C.match[i.matched](i.text)}</li>
                  ))}
                  {b.total_items > b.items.length ? (
                    <li>{C.more(b.total_items - b.items.length)}</li>
                  ) : null}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
