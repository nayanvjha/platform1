import {
  BADGE_RULES,
  CardBadges,
  MyBadges,
  PublicBadges,
  type TrustBadge,
  type TrustBadgeCode,
} from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { featureOn, useFeatures } from './features';
import { formatDay } from './dates';
import { orServer, t } from './t';

/** HZ-11 (behind `mvx_trust_badges`). Every read failing means no badges, never a broken screen. */
export const badgeDay = (iso: string) => formatDay(iso);

export function useBadgesOn() {
  return featureOn(useFeatures(), 'mvx_trust_badges');
}

export function useProfileBadges(slug: string | undefined): TrustBadge[] {
  const on = useBadgesOn();
  const [badges, setBadges] = useState<TrustBadge[]>([]);
  useEffect(() => {
    if (!on || !slug) return;
    let active = true;
    api
      .request(`/professionals/${slug}/badges`, { schema: PublicBadges })
      .then((r) => active && setBadges(r.badges))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [on, slug]);
  return badges;
}

/**
 * The badges of the cards on screen, by professional id (at most three each). Not the verified one:
 * every card carries that mark already. Kept in memory only, never on the phone (P-10).
 */
export function useCardBadges(ids: string[]): Record<string, TrustBadge[]> {
  const on = useBadgesOn();
  const [held, setHeld] = useState<Record<string, TrustBadge[]>>({});
  // The newest page of a long list; badges already read are kept.
  const key = ids.slice(-50).join(',');
  useEffect(() => {
    if (!on || !key) return;
    let active = true;
    api
      .request(`/professionals/badges/cards?ids=${key}`, { schema: CardBadges })
      .then((r) => {
        if (!active) return;
        const read = Object.fromEntries(
          r.items.map((i) => [i.professional_id, i.badges.filter((b) => b.code !== 'verified')]),
        );
        setHeld((before) => ({ ...before, ...read }));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [on, key]);
  return held;
}

export const fetchMyBadges = () => api.request('/professionals/me/badges', { schema: MyBadges });

type Words = { label: string; how: string };

/** A badge on the professional's Home: the server's words, or this phone's Hindi for them. */
export const badgeWords = (b: { code: TrustBadgeCode; label: string; how?: string }): Words => ({
  label: orServer(b.label, () => badgeHindi(b.code, b.label, '').label),
  how: orServer(b.how ?? '', () => badgeHindi(b.code, b.label, b.how ?? '').how),
});

/** Where the person stands is only in the server's line, so its numbers are read from there. */
function badgeHindi(code: TrustBadgeCode, label: string, how: string): Words {
  const r = BADGE_RULES;
  const [n = '0', of = '0'] = how.match(/\d+/g) ?? [];
  const value = (after: string) => {
    const found = new RegExp(`${after} (none|[\\d.]+( h)?)`).exec(how)?.[1] ?? 'none';
    return found === 'none' ? t('home.pro.badge.none') : found.replace(' h', ' घंटे');
  };
  switch (code) {
    case 'verified':
      return { label: t('home.pro.badge.verified'), how: t('home.pro.badge.verified_how') };
    case 'coa_checked':
      return { label: t('home.pro.badge.coa'), how: t('home.pro.badge.coa_how') };
    case 'well_reviewed': {
      const min = r.reviewMinAverage;
      return {
        label: t('home.pro.badge.reviews', { min }),
        how: t('home.pro.badge.reviews_how', { n, of, average: value('average'), min }),
      };
    }
    case 'responds_quickly': {
      const hours = r.medianReplyMaxS / 3600;
      return {
        label: t('home.pro.badge.replies', { hours }),
        how: /median \d/.test(how)
          ? t('home.pro.badge.replies_how', { n, of, median: value('median'), hours })
          : t('home.pro.badge.replies_none', { n, of, hours }),
      };
    }
    case 'jobs_on_tatva':
      return {
        label: t('home.pro.badge.jobs', { n: /\d+/.exec(label)?.[0] ?? '0' }),
        how: t('home.pro.badge.jobs_how'),
      };
    case 'complete_profile':
      return {
        label: t('home.pro.badge.complete'),
        how: /\d/.test(how)
          ? t('home.pro.badge.complete_days', { n, of })
          : t('home.pro.badge.complete_how'),
      };
  }
}
