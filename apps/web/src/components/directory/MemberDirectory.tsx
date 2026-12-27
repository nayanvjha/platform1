'use client';

import {
  CardBadges,
  DirectoryList,
  SavedSearchList,
  SavedSearch,
  SAVED_SEARCH_NAME_MAX,
  SpineProjectList,
  type DirectoryFilterKey,
  type DirectoryMeta,
  type SpineProject,
  type TrustBadge,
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
  const [meta, setMeta] = useState<DirectoryMeta | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [badges, setBadges] = useState<ReadonlyMap<string, TrustBadge[]>>(new Map());
  const [saved, setSaved] = useState<SavedSearchList | null>(null);
  const [name, setName] = useState('');
  /** The member's own projects a search can be saved for; empty when they cannot be read. */
  const [projects, setProjects] = useState<SpineProject[]>([]);
  const [project, setProject] = useState('');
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
      if (!cursor) setMeta(r.data.meta);
      const ids = r.data.data.map((p) => p.id);
      if (ids.length === 0) return;
      const b = await memberFetch(`/professionals/badges/cards?ids=${ids.join(',')}`, CardBadges);
      if (b.ok)
        setBadges(
          (old) =>
            new Map([...old, ...b.data.items.map((i) => [i.professional_id, i.badges] as const)]),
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
    const r = await memberFetch('/me/saved-searches?include=project', SavedSearchList);
    if (r.ok) setSaved(r.data);
  }, [savedOn]);
  // Read from the server when this opens; its answer sets the state.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => void loadSaved(), [loadSaved]);
  useEffect(() => {
    if (!savedOn) return;
    let live = true;
    void memberFetch('/me/projects', SpineProjectList).then((r) => {
      if (live && r.ok)
        setProjects(r.data.data.filter((p) => p.role === 'owner' && p.invite_id === null));
    });
    return () => {
      live = false;
    };
  }, [savedOn]);

  const save = async () => {
    // The city came from a project, so it is not part of a kept search.
    const { limit: _limit, cursor: _cursor, city: _city, ...filters } = query;
    const r = await memberFetch('/me/saved-searches', SavedSearch, {
      method: 'POST',
      body: {
        name,
        query: { ...filters, ...(match ? { match_saved: true } : {}) },
        ...(project ? { home_project_id: project } : {}),
      },
    });
    setSaid(r.ok ? 'Search saved.' : 'We could not save that search.');
    if (r.ok) {
      setName('');
      setProject('');
      await loadSaved();
    }
  };
  const remove = async (id: string) => {
    const r = await memberFetch(`/me/saved-searches/${id}`, null, { method: 'DELETE' });
    setSaid(r.ok ? 'Search removed.' : 'We could not remove that search.');
    await loadSaved();
  };

  // What each filter hides (HZ-06 FR-7), when some match and when nothing does.
  const relax = (meta?.relax ?? []).map((x) => (
    <button key={x.filter} type="button" className={styles.more} onClick={() => drop(x.filter)}>
      Remove {FILTER_WORDS[x.filter]} to see {x.count - (meta?.result_count ?? 0)} more
    </button>
  ));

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
                {s.home_project ? ` (for ${s.home_project.name})` : ''}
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
              {projects.length > 0 ? (
                <select
                  aria-label="Save this search for a project"
                  value={project}
                  onChange={(e) => setProject(e.target.value)}
                >
                  <option value="">No project</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              ) : null}{' '}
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
          {relax}
        </div>
      ) : (
        <>
          {relax.length > 0 ? <div className={styles.relax}>{relax}</div> : null}
          <DirectoryCards
            list={list}
            badges={badges}
            action={
              shortlistOn
                ? (p) => <AddToShortlist professionalId={p.id} name={p.display_name} />
                : undefined
            }
          />
        </>
      )}
      {next && !failed ? (
        <button type="button" className={styles.more} onClick={() => void read(next)}>
          More professionals
        </button>
      ) : null}
    </>
  );
}
