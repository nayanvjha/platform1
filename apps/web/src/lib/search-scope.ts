/**
 * PT-06 (`mvx_search_v2`): the scope of the website's one search page. Ideas and professionals keep
 * their words in the address, as `/search` always has; My boards never does, because those words are
 * about a member's own notes (MVP-D-077), so they travel in the request body and in memory only.
 */
export type SiteScope = 'all' | 'ideas' | 'professionals' | 'boards';

/** The scope in the address when this visitor may use it, else everything. */
export function scopeFrom(
  raw: string | string[] | undefined,
  allowed: readonly SiteScope[],
): SiteScope {
  return allowed.find((s) => s === raw) ?? 'all';
}

const SECTIONS: readonly (readonly [string, SiteScope])[] = [
  ['/ideas', 'ideas'],
  ['/studio', 'ideas'],
  ['/professionals', 'professionals'],
  ['/boards', 'boards'],
];

/** The scope a search opened from this page starts on. */
export function scopeOfPath(pathname: string | null): SiteScope {
  const at = SECTIONS.find(([p]) => pathname === p || pathname?.startsWith(`${p}/`));
  return at?.[1] ?? 'all';
}

export function searchHref(scope: SiteScope, q = ''): string {
  const p = new URLSearchParams();
  if (q && scope !== 'boards') p.set('q', q);
  if (scope !== 'all') p.set('scope', scope);
  const s = p.toString();
  return s ? `/search?${s}` : '/search';
}

let carried = '';
/** Words typed in another scope, for the My boards box, which clears them once it has them. */
export const carryWords = (text: string) => {
  carried = text;
};
export const carriedWords = (): string => carried;
