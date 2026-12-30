import {
  PROFILE_BIO_CHARS,
  PROFILE_HEADLINE_CHARS,
  PROFILE_MIN_PROJECT_PHOTOS,
  ProfessionalPreview,
  ProfessionalPreviewFacts,
  ProfileCompleteness,
  type ProfileMinimumCode,
  type ProfessionalCard,
  type ProfessionalProfile,
} from '@tatva/contracts';
import type { Href } from 'expo-router';
import { api } from '@/lib/api';
import { featureOn, type Features } from '@/lib/features';
import { orServer, t } from '@/lib/t';

/**
 * HZ-02 on the phone: the profile checklist (what clients need before the directory lists the
 * professional, each item one tap from its fix) and "Preview as client", behind
 * `mvx_pro_completeness`. The rule itself lives in contracts (`profileMinimum`); the phone only
 * shows the server's answer.
 */
export const completenessOn = (f: Features) => featureOn(f, 'mvx_pro_completeness');

export const fetchCompleteness = () =>
  api.request('/professionals/me/completeness', { schema: ProfileCompleteness });

export const fetchPreview = () =>
  api.request('/professionals/me/preview', { schema: ProfessionalPreview });

/** HZ-02 FR-4: what the profile page shows beside the profile, for that preview. */
export const fetchPreviewFacts = () =>
  api.request('/professionals/me/preview/facts', { schema: ProfessionalPreviewFacts });

/** The seven items in their published order, with the label shown once an item is done. */
export const CHECKLIST: { code: ProfileMinimumCode; done: string }[] = [
  { code: 'headline', done: 'Headline' },
  { code: 'bio', done: 'About you' },
  { code: 'service_area', done: 'Areas you work in' },
  { code: 'budget_band', done: 'Budgets you take on' },
  { code: 'language', done: 'Languages you work in' },
  { code: 'cover', done: 'Logo or cover picture' },
  { code: 'project_photos', done: 'A published project with photos' },
];

/**
 * Where each `jump_to` opens. An unknown target (a newer server) falls back to the profile editor,
 * so a row is never a dead tap.
 */
const JUMP: Record<string, Href> = {
  'profile.headline': '/pro/profile?focus=headline',
  'profile.bio': '/pro/profile?focus=bio',
  'profile.cover': '/pro/profile',
  'registration.areas': '/onboarding/pro/reach?from=checklist',
  'registration.preferences': '/onboarding/pro/preferences?from=checklist',
  portfolio: '/pro/portfolio',
};
export const jumpHref = (jumpTo: string): Href => JUMP[jumpTo] ?? '/pro/profile';

/** One missing item: the server's own label, or this phone's Hindi for its code. */
export const needWords = (m: ProfileCompleteness['missing'][number]): string =>
  orServer(m.label, () => needHindi(m.code));

function needHindi(code: ProfileMinimumCode): string {
  switch (code) {
    case 'headline':
      return t('home.pro.need.headline', PROFILE_HEADLINE_CHARS);
    case 'bio':
      return t('home.pro.need.bio', PROFILE_BIO_CHARS);
    case 'project_photos':
      return t('home.pro.need.project_photos', { n: PROFILE_MIN_PROJECT_PHOTOS });
    default:
      return t(`home.pro.need.${code}`);
  }
}

/** The status line: words first, never colour alone (HZ-02 section 6). */
export function statusLine(c: ProfileCompleteness): { title: string; message: string } {
  if (c.visible) return { title: 'Visible to clients', message: 'Everything needed is done.' };
  const n = c.missing.length;
  if (n === 0)
    return {
      title: 'Waiting for Tatva verification',
      message: 'Your profile is complete. Clients see it once Tatva verifies it.',
    };
  return {
    title: `Hidden from clients, ${n} ${n === 1 ? 'thing' : 'things'} missing`,
    message: c.reason_if_hidden ?? '',
  };
}

/**
 * The directory card built from the previewed profile, field for field, so the preview shows the
 * card a homeowner would see. A profile not yet verified has no verification date; the card then
 * carries none (the badge says verified only once it is).
 */
export function cardOf(
  p: ProfessionalPreview['profile'],
): ProfessionalCard & { verified: boolean } {
  return {
    id: p.id,
    slug: p.slug,
    display_name: p.display_name,
    business_name: p.business_name,
    primary_category: p.primary_category,
    categories: p.categories,
    localities: p.localities,
    years_experience: p.years_experience,
    cover: p.cover,
    verified_at: p.verification.verified_at ?? '',
    first_reply_median_s: p.first_reply_median_s,
    is_sample: p.is_sample,
    verified: p.verification.verified_at !== null,
  };
}

export type PreviewProfile = ProfessionalProfile | ProfessionalPreview['profile'];
