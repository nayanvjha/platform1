import {
  PublicClaims,
  isReservedSlug,
  PortfolioProjectPublic,
  PortfolioProof,
  ProfessionalExtras,
  ProfessionalPage,
  ProfessionalProfile,
  ProfessionalReviewPage,
  PublicSlug,
  CardBadges,
  PublicBadges,
  type TrustBadge,
} from '@tatva/contracts';
import { headers } from 'next/headers';
import { cache } from 'react';
import { publicRead, type PublicRead } from './public-api';
import { visitorRead } from './signed-in';
import { readAppFeatures } from './site-features';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Whether a section's switch is on, from the one flags read each page already makes. A section that is
 * off is never asked for: its 404 would still count against the visitor's limit of reads a minute.
 */
async function on(
  id: 'mvx_pro_claims' | 'mvx_reviews' | 'mvx_portfolio_import' | 'mvx_trust_badges',
): Promise<boolean> {
  return (await readAppFeatures())?.flags[id]?.state === 'on';
}

/** One read per request, shared by `generateMetadata` and the page (React `cache`). */
export const loadProfile = cache(async (slug: string): Promise<PublicRead<ProfessionalProfile>> =>
  PublicSlug.safeParse(slug).success && !isReservedSlug(slug)
    ? visitorRead(`/professionals/${slug}`, ProfessionalProfile)
    : { kind: 'gone' },
);

/**
 * The logo, qualifications and prices of a profile that was just read (D-PM-06), by its current slug
 * and never cached, as the profile. Null for every failure: the profile page stands without them.
 */
export async function loadExtras(slug: string): Promise<ProfessionalExtras | null> {
  const read = await publicRead(`/professionals/${slug}/extras`, ProfessionalExtras);
  return read.kind === 'ok' ? read.data : null;
}

/**
 * HZ-07: the profile page v2 facts. Null while `mvx_profile_v2` is off (the route answers 404),
 * on an older API, or when the read failed: the page then renders exactly as before.
 */
export async function loadProfilePage(slug: string): Promise<ProfessionalPage | null> {
  const read = await publicRead(`/professionals/${slug}/page`, ProfessionalPage);
  return read.kind === 'ok' ? read.data : null;
}

/**
 * HZ-03 part 2: the claims a homeowner reads ("Checked by Tatva"). Null while `mvx_pro_claims` is
 * off, on an older API, or on failure: the page stands without them.
 */
export async function loadClaims(slug: string): Promise<PublicClaims | null> {
  if (!(await on('mvx_pro_claims'))) return null;
  const read = await publicRead(`/professionals/${slug}/claims`, PublicClaims);
  return read.kind === 'ok' ? read.data : null;
}

/** HZ-05: the first page of reviews with the summary. Null while `mvx_reviews` is off or on failure. */
export async function loadReviews(slug: string): Promise<ProfessionalReviewPage | null> {
  if (!(await on('mvx_reviews'))) return null;
  const read = await visitorRead(`/professionals/${slug}/reviews`, ProfessionalReviewPage);
  return read.kind === 'ok' ? read.data : null;
}

/**
 * HZ-04: "Done on Tatva" for a published project. Null while `mvx_portfolio_import` is off,
 * on an older API or on failure: the project page renders exactly as before.
 */
export async function loadProof(id: string): Promise<PortfolioProof | null> {
  if (!UUID.test(id) || !(await on('mvx_portfolio_import'))) return null;
  const read = await publicRead(`/portfolio-projects/${id}/proof`, PortfolioProof);
  return read.kind === 'ok' ? read.data : null;
}

export const loadProject = cache(async (id: string): Promise<PublicRead<PortfolioProjectPublic>> =>
  UUID.test(id)
    ? visitorRead(`/portfolio-projects/${id}`, PortfolioProjectPublic)
    : { kind: 'gone' },
);

/**
 * A desktop computer cannot open a phone app, so the action card says so instead (WEB-PROFILE
 * "Action card, desktop computer"). Read from the User-Agent; anything unknown is a phone.
 */
export async function isDesktop(): Promise<boolean> {
  const ua = (await headers()).get('user-agent') ?? '';
  return /Windows NT|Macintosh|X11|CrOS/.test(ua) && !/Mobi|Android|iPhone|iPad/.test(ua);
}

export async function cspNonce(): Promise<string | undefined> {
  return (await headers()).get('x-nonce') ?? undefined;
}

/** HZ-11: the profile's badges; none while `mvx_trust_badges` is off or on failure. */
export async function loadBadges(slug: string): Promise<TrustBadge[]> {
  if (!(await on('mvx_trust_badges'))) return [];
  const read = await publicRead(`/professionals/${slug}/badges`, PublicBadges);
  return read.kind === 'ok' ? read.data.badges : [];
}

/** HZ-11 FR-6: at most three badge names for each card on a page, by professional id. */
export async function loadCardBadges(ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0 || !(await on('mvx_trust_badges'))) return new Map();
  const read = await publicRead(`/professionals/badges/cards?ids=${ids.join(',')}`, CardBadges);
  return new Map(
    read.kind === 'ok'
      ? read.data.items.map((i) => [i.professional_id, i.badges.map((b) => b.label).join(' · ')])
      : [],
  );
}
