import {
  PublishedConceptList,
  AppFeatures,
  CanvasFeedList,
  MEMBER_SESSION_COOKIE,
  CityList,
  type CityItem,
  IdeaDetail,
  IdeaList,
  InspirationBudgetBand,
  InspirationHomeType,
  InspirationRoomSize,
  RelatedIdeas,
  StudioStatus,
  LibraryDesignDetail,
  TatvaAiConceptList,
  type Idea,
} from '@tatva/contracts';
import { cookies } from 'next/headers';
import type { WebBands } from '@/components/ideas/IdeasGrid';
import { publicRead, type PublicRead } from './public-api';
import { visitorRead } from './signed-in';

/**
 * EC-I-10 (EC-007): the web Ideas pages read the public API; lists as the visitor (PT-10), one idea as
 * a guest. Whether Ideas is on comes
 * from the one flags route, `GET /app/features` (EC-003), so web and app agree.
 */
export async function ideasOn(): Promise<boolean> {
  const res = await publicRead('/app/features', AppFeatures);
  return res.kind === 'ok' && (res.data.flags.inspiration_feed?.state ?? 'off') !== 'off';
}

/** AI-03: whether the looks gallery is open (it needs the Tatva AI workspace too). */
export async function looksOpen(): Promise<boolean> {
  const res = await publicRead('/app/features', AppFeatures);
  if (res.kind !== 'ok') return false;
  const { flags } = res.data;
  return flags.ai_workspace?.state === 'on' && flags.mvx_ai_looks?.state === 'on';
}

/**
 * SMC-07: the cities the filter offers. The server answers none while the filter is switched off;
 * below two there is nothing to choose, so the page is told of none and reads no city at all.
 */
export async function readCities(): Promise<readonly CityItem[]> {
  const res = await publicRead('/taxonomy/cities', CityList);
  return res.kind === 'ok' && res.data.data.length > 1 ? res.data.data : [];
}

/** Tag filters from the address; anything unknown is dropped, never passed on. */
export function bandsFrom(
  sp: Record<string, string | string[] | undefined>,
  cities: readonly CityItem[] = [],
): WebBands {
  const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : undefined);
  const h = InspirationHomeType.safeParse(one(sp.home_type));
  const b = InspirationBudgetBand.safeParse(one(sp.budget));
  const r = InspirationRoomSize.safeParse(one(sp.room_size));
  const city = cities.find((c) => c.slug === one(sp.city))?.slug;
  return {
    ...(h.success ? { home_type: h.data } : {}),
    ...(b.success ? { budget: b.data } : {}),
    ...(r.success ? { room_size: r.data } : {}),
    ...(city ? { city } : {}),
  };
}

export function feedPath(bands: WebBands, cursor: string | undefined): string {
  const p = new URLSearchParams({ limit: '24' });
  if (bands.home_type) p.set('home_type', bands.home_type);
  if (bands.budget) p.set('budget', bands.budget);
  if (bands.room_size) p.set('room_size', bands.room_size);
  if (bands.city) p.set('city', bands.city);
  if (cursor && cursor.length <= 2048) p.set('cursor', cursor);
  return `/ideas?${p.toString()}`;
}

export const readFeed = (bands: WebBands, cursor?: string) =>
  visitorRead(feedPath(bands, cursor), IdeaList);

/**
 * PT-02 FR-1: whether this visitor's plain feed is read in their own order. It needs the switch
 * (`mvx_feed_personalise`) and a member session; the API still decides the order, and gives a member
 * with no picks the published one.
 */
export async function memberOrderOn(): Promise<boolean> {
  const res = await publicRead('/app/features', AppFeatures);
  if (res.kind !== 'ok' || res.data.flags.mvx_feed_personalise?.state !== 'on') return false;
  return !!(await cookies()).get(MEMBER_SESSION_COOKIE);
}

/**
 * The feed the phone reads (`GET /canvas/feed`), as this member. A published Studio design stands
 * on its own photo there, so on the web it is that idea's card, as in the plain feed.
 */
export async function readMemberFeed(
  cursor?: string,
): Promise<PublicRead<{ data: Idea[]; next_cursor: string | null }>> {
  const res = await visitorRead(
    feedPath({}, cursor).replace('/ideas?', '/canvas/feed?'),
    CanvasFeedList,
  );
  if (res.kind !== 'ok') return res;
  const data = res.data.data.map((i) => (i.kind === 'idea' ? i.idea : i.design.idea));
  return { kind: 'ok', data: { data, next_cursor: res.data.next_cursor } };
}
export const readIdea = (id: string) => publicRead(`/ideas/${encodeURIComponent(id)}`, IdeaDetail);
export const readRelated = (id: string) =>
  visitorRead(`/ideas/${encodeURIComponent(id)}/related`, RelatedIdeas);

/** PT-02 FR-6 (D-SMC-16): whether the filter "Made with Tatva AI" is there; it goes with the Studio. */
export async function conceptsOpen(): Promise<boolean> {
  const res = await publicRead('/studio/status', StudioStatus);
  return res.kind === 'ok' && res.data.enabled;
}
/** One of them; the caller shows only what is labelled as a Tatva AI concept. */
export const readConcept = (id: string) =>
  visitorRead(`/studio/library-designs/${encodeURIComponent(id)}`, LibraryDesignDetail);
/** Its own read: the Ideas feed is never asked for these pictures, nor mixed with them. */
export const readConcepts = (cursor?: string) =>
  visitorRead(
    `/studio/tatva-ai?limit=24${cursor && cursor.length <= 512 ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    TatvaAiConceptList,
  );
/** PT-08 FR-5: what members published themselves. 404 (so nothing is drawn) while that is off. */
export const readMemberConcepts = (cursor?: string) =>
  visitorRead(
    `/publications/concepts${cursor && cursor.length <= 512 ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
    PublishedConceptList,
  );
