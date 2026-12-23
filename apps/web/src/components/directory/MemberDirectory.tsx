'use client';

import {
  CardBadges,
  DirectoryList,
  SavedSearchList,
  SavedSearch,
  SAVED_SEARCH_NAME_MAX,
  type DirectoryFilterKey,
  type DirectoryMeta,
} from '@tatva/contracts';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { forgetPincode } from '@/app/site/professionals/actions';
import { directoryParams, FILTER_WORDS, rawFrom, withoutQuery } from '@/lib/directory-filters';
import { memberFetch } from '@/lib/member-api';
import styles from '@/app/site/professionals/professionals.module.css';
import { AddToShortlist } from './AddToShortlist';
import { DirectoryCards, type CardRow } from './DirectoryCards';

/**
 * HZ-06 and HZ-08 for a signed-in website visitor: the list is read with their session, so blocked
 * pairs are hidden; they can order by their saved ideas, save and reuse searches, and shortlist.
 */
export function MemberDirectory({
  request,
  savedOn,
  shortlistOn,
}: {
  /** The directory body built from the page's filters. */
  request: Record<string, unknown>;
  savedOn: boolean;
  shortlistOn: boolean;
}) {
  const router = useRouter();
  const [query, setQuery] = useState(request);
  const [match, setMatch] = useState(false);
  const [list, setList] = useState<CardRow[] | null>(null);
  const [relax, setRelax] = useState<DirectoryMeta['relax']>([]);
  const [next, setNext] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [badges, setBadges] = useState<ReadonlyMap<string, string>>(new Map());
  const [saved, setSaved] = useState<SavedSearchList | null>(null);
  const [name, setName] = useState('');
  const [said, setSaid] = useState<string | null>(null);
  const key = JSON.stringify(query);

  // The page's own filters changed: they replace a saved search in use.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setQuery(request), [request]);

  const read = useCallback(
    async (cursor: string | null) => {
      const r = await memberFetch('/professionals/directory', DirectoryList, {
        method: 'POST',
        body: {
          ...(JSON.parse(key) as Record<string, unknown>),
          ...(match ? { match_saved: true } : {}),
          ...(cursor ? { cursor } : {}),
        },
      });
      setFailed(!r.ok);
      if (!r.ok) return;
      setList((l) => (cursor && l ? [...l, ...r.data.data] : r.data.data));
      setNext(r.data.next_cursor);
      setRelax(r.data.meta?.relax ?? []);
      const ids = r.data.data.map((p) => p.id);
      if (ids.length === 0) return;
      const b = await memberFetch(`/professionals/badges/cards?ids=${ids.join(',')}`, CardBadges);
      if (b.ok)
        setBadges(
          (old) =>
            new Map([
              ...old,
              ...b.data.items.map(
                (i) => [i.professional_id, i.badges.map((x) => x.label).join(' · ')] as const,
              ),
            ]),
        );
    },
    [key, match],
  );

  useEffect(() => {
    // Other filters: the old list goes before the new one is read.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setList(null);
    void read(null);
  }, [read]);

  /** The page's own filters are dropped from its address; a saved search only from this list. */
  const drop = (filter: DirectoryFilterKey) => {
    if (key === JSON.stringify(request)) {
      const search = new URLSearchParams(window.location.search);
      if (filter === 'pincode') void forgetPincode(search.toString());
      else router.push(`/professionals?${withoutQuery(directoryParams(rawFrom(search)), filter)}`);
      return;
    }
    const { [filter]: _dropped, ...rest } = query;
    if (filter === 'min_rating') delete rest.include_new;
    setQuery(rest);
  };

  const loadSaved = useCallback(async () => {
    if (!savedOn) return;
    const r = await memberFetch('/me/saved-searches', SavedSearchList);
    if (r.ok) setSaved(r.data);
  }, [savedOn]);
  // Read from the server when this opens; its answer sets the state.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => void loadSaved(), [loadSaved]);

  const save = async () => {
    const { limit: _limit, cursor: _cursor, ...filters } = query;
    const r = await memberFetch('/me/saved-searches', SavedSearch, {
      method: 'POST',
      body: { name, query: { ...filters, ...(match ? { match_saved: true } : {}) } },
    });
    setSaid(r.ok ? 'Search saved.' : 'We could not save that search.');
    if (r.ok) {
      setName('');
      await loadSaved();
    }
  };
  const remove = async (id: string) => {
    const r = await memberFetch(`/me/saved-searches/${id}`, null, { method: 'DELETE' });
    setSaid(r.ok ? 'Search removed.' : 'We could not remove that search.');
    await loadSaved();
  };

  return (
    <>
      <label className={styles.filter}>
        <span>
          <input type="checkbox" checked={match} onChange={(e) => setMatch(e.target.checked)} />{' '}
          Match my saved ideas
        </span>
      </label>
      {saved ? (
        <div className={styles.filter}>
          {saved.searches.map((s) => (
            <span key={s.id}>
              <button
                type="button"
                className={styles.more}
                onClick={() => {
                  const { match_saved, ...filters } = s.query;
                  setMatch(match_saved === true);
                  setQuery({ limit: 24, ...filters });
                }}
              >
                {s.name}
              </button>{' '}
              <button
                type="button"
                className={styles.more}
                onClick={() => void remove(s.id)}
                aria-label={`Remove the saved search ${s.name}`}
              >
                Remove
              </button>
            </span>
          ))}
          {saved.searches.length < saved.limit ? (
            <span>
              <input
                aria-label="Name for this search"
                placeholder="Name this search"
                maxLength={SAVED_SEARCH_NAME_MAX}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />{' '}
              <button
                type="button"
                className={styles.more}
                disabled={!name.trim()}
                onClick={() => void save()}
              >
                Save search
              </button>
            </span>
          ) : null}
        </div>
      ) : null}
      {said ? (
        <p className={styles.meta} role="status">
          {said}
        </p>
      ) : null}
      {failed ? (
        <p role="alert">
          We could not load professionals. Check your connection.{' '}
          <button type="button" className={styles.more} onClick={() => void read(null)}>
            Try again
          </button>
        </p>
      ) : list === null ? (
        <p role="status">Loading professionals...</p>
      ) : list.length === 0 ? (
        <div role="status">
          <p>No professionals match these filters.</p>
          {relax.map((x) => (
            <button
              key={x.filter}
              type="button"
              className={styles.more}
              onClick={() => drop(x.filter)}
            >
              Remove {FILTER_WORDS[x.filter]} to see {x.count} more
            </button>
          ))}
        </div>
      ) : (
        <DirectoryCards
          list={list}
          badges={badges}
          action={
            shortlistOn
              ? (p) => <AddToShortlist professionalId={p.id} name={p.display_name} />
              : undefined
          }
        />
      )}
      {next && !failed ? (
        <button type="button" className={styles.more} onClick={() => void read(next)}>
          More professionals
        </button>
      ) : null}
    </>
  );
}
