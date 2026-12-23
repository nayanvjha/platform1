import { communitySegment, HomesQuery, type CommunitySegment } from '@tatva/contracts';
import type { SiteFeatures } from './site-features';

/**
 * PT-09 on the Community page: which section an address opens, and the Homes filters in it. With
 * the switch off every answer is what the page did before.
 */
export type CommunityView = CommunitySegment | 'homes' | 'following' | 'questions';
type Raw = string | string[] | undefined;
type Params = Record<string, Raw>;

export function communityView(
  raw: Raw,
  f: Pick<SiteFeatures, 'communityFollows' | 'photoQuestions'>,
): CommunityView {
  if (!f.communityFollows) return communitySegment(raw);
  if (raw === 'professionals' || raw === 'following') return raw;
  if (raw === 'questions' && f.photoQuestions) return raw;
  return 'homes';
}

export type HomesFilters = Pick<HomesQuery, 'city' | 'room' | 'style' | 'cursor'>;

/** The filters in an address; a value the API would refuse is dropped, never an error page. */
export function homesFilters(params: Params): HomesFilters {
  const out: Record<string, unknown> = {};
  for (const key of ['city', 'room', 'style', 'cursor'] as const) {
    const v = params[key];
    if (typeof v !== 'string' || !v) continue;
    if (HomesQuery.safeParse({ [key]: v }).success) out[key] = v;
  }
  return out;
}

export function homesQuery(f: HomesFilters): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : '';
}

/** The page address for these filters. */
export const homesHref = (f: HomesFilters) => `/community${homesQuery(f)}`;

/** "navi-mumbai" as "Navi Mumbai", when no list names the city. */
export const cityWords = (slug: string) =>
  slug
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
