import { CardBadges, MyBadges, PublicBadges, type TrustBadge } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { featureOn, useFeatures } from './features';
import { formatDay } from './dates';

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
 * Badge names for the cards on screen, by professional id (at most three each). Not the verified one:
 * every card carries that mark already.
 */
export function useCardBadges(ids: string[]): Record<string, string> {
  const on = useBadgesOn();
  const [names, setNames] = useState<Record<string, string>>({});
  // The newest page of a long list; names already read are kept.
  const key = ids.slice(-50).join(',');
  useEffect(() => {
    if (!on || !key) return;
    let active = true;
    api
      .request(`/professionals/badges/cards?ids=${key}`, { schema: CardBadges })
      .then((r) => {
        if (!active) return;
        const read = Object.fromEntries(
          r.items.map((i) => [
            i.professional_id,
            i.badges
              .filter((b) => b.code !== 'verified')
              .map((b) => b.label)
              .join(' · '),
          ]),
        );
        setNames((before) => ({ ...before, ...read }));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [on, key]);
  return names;
}

export const fetchMyBadges = () => api.request('/professionals/me/badges', { schema: MyBadges });
