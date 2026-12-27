import {
  ProBudgetBand,
  SearchParseResult,
  WorkLanguage,
  type CategoryRef,
  type LocalityRef,
} from '@tatva/contracts';
import { directorySentence, type DirectorySentence } from '@tatva/core';
import { useCallback, useRef } from 'react';
import { api } from './api';
import type { Filters } from './discovery';

/**
 * PT-06 FR-4: a sentence typed into Find professionals becomes the directory's own filters
 * ("carpenter who speaks Hindi"). One word is a plain search. The sentence travels in the body only
 * (MVP-D-077); when it cannot be read, or names no filter, the answer is null and the words are
 * searched for as before.
 */
export const isSentence = (text: string) => text.trim().includes(' ');

export async function readDirectorySentence(text: string): Promise<DirectorySentence | null> {
  try {
    const answer = await api.request('/search/parse', {
      method: 'POST',
      body: { q: text, surface: 'ideas', scope: 'professionals' },
      schema: SearchParseResult,
      screenId: 'H-31',
    });
    return directorySentence(answer);
  } catch {
    return null;
  }
}

/** Takes a turn, and gives back the question "is it still mine?", so a late answer changes nothing. */
export function useTurns(): () => () => boolean {
  const turn = useRef(0);
  return useCallback(() => {
    const mine = ++turn.current;
    return () => mine === turn.current;
  }, []);
}

/** The lists this screen turns slugs into ids with. */
export interface DirectoryLists {
  trades: readonly CategoryRef[];
  areas: readonly LocalityRef[];
  styles: readonly { id: string; slug: string }[];
}

/**
 * The filters a sentence adds to the ones already chosen, and the words left to search for. A trade,
 * area or style that no list here has (a trade nobody is listed in) stays a word, never dropped.
 */
export function applySentence(
  s: DirectorySentence,
  chosen: Filters,
  lists: DirectoryLists,
  most: { areas: number; styles: number },
): { filters: Filters; rest: string } {
  const words: string[] = [];
  const idOf = (
    list: readonly { id: string; slug: string }[],
    x: { slug: string; label: string },
  ) => {
    const id = list.find((l) => l.slug === x.slug)?.id;
    if (!id) words.push(x.label);
    return id ? [id] : [];
  };
  const add = (held: readonly string[], more: string[], max: number) =>
    [...new Set([...held, ...more])].slice(-max);
  const [trade] = s.trade ? idOf(lists.trades, s.trade) : [];
  const areas = s.areas.flatMap((a) => idOf(lists.areas, a));
  const styles = s.styles.flatMap((x) => idOf(lists.styles, x));
  const band = ProBudgetBand.safeParse(s.budget?.band);
  const languages = s.languages.flatMap((l) => WorkLanguage.safeParse(l).data ?? []);
  return {
    filters: {
      ...chosen,
      ...(trade ? { categoryId: trade } : {}),
      ...(areas.length ? { localityIds: add(chosen.localityIds, areas, most.areas) } : {}),
      ...(styles.length ? { styleIds: add(chosen.styleIds ?? [], styles, most.styles) } : {}),
      ...(band.success ? { budgetBand: band.data } : {}),
      ...(languages.length
        ? { languages: [...new Set([...(chosen.languages ?? []), ...languages])] }
        : {}),
      ...(s.city ? { city: s.city } : {}),
    },
    rest: [...words, s.rest].filter(Boolean).join(' '),
  };
}
