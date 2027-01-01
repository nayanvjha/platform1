'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { MouseEvent } from 'react';
import { SEARCH_COPY } from '@/content/site/search';
import { carryWords, searchHref, type SiteScope } from '@/lib/search-scope';
import styles from './search-scope.module.css';

const C = SEARCH_COPY.scope;

/**
 * PT-06 FR-1: All, Ideas, Professionals, My boards. Plain links, so they work without script; with
 * it, words typed but not yet searched for go along. Words typed for My boards do not: another scope
 * would put them in the address, and they are about the member's own notes (MVP-D-077).
 */
export function ScopeLinks({
  scope,
  scopes,
  q,
  field,
}: {
  scope: SiteScope;
  scopes: readonly SiteScope[];
  q: string;
  /** The id of the box whose words travel. */
  field: string;
}) {
  const router = useRouter();
  const go = (event: MouseEvent, to: SiteScope) => {
    // A new tab or window is the browser's own business.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const box = scope === 'boards' ? null : document.getElementById(field);
    const typed = box instanceof HTMLInputElement ? box.value.trim() : q;
    event.preventDefault();
    if (to === 'boards') carryWords(typed);
    router.push(searchHref(to, typed));
  };
  return (
    <nav aria-label={C.label}>
      <ul className={styles.scopes}>
        {scopes.map((s) => (
          <li key={s}>
            <Link
              href={searchHref(s, q)}
              className={styles.scope}
              aria-current={s === scope ? 'page' : undefined}
              prefetch={false}
              onClick={(e) => go(e, s)}
            >
              {C.names[s]}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
