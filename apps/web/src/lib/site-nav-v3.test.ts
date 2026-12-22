import { FEATURE_FLAGS, type AppFeatures, type ProfessionalProfile } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { communityProjects, communitySegment, PER_PRO, proMeta } from './community-page';
import { siteFeaturesFrom, type SiteFeatures } from './site-features';
import {
  createItems,
  footerItems,
  memberBarV3,
  memberRailV3,
  navItems,
  navItemsV3,
} from './site-nav';

/** SMC-16 (doc 19 section 3a.8): navigation V3, only while `smc_nav_v3` is on. */
const flags = (on: string[]): AppFeatures => ({
  flags: Object.fromEntries(
    FEATURE_FLAGS.map((f) => [f.id, { state: on.includes(f.id) ? 'on' : 'off', missing: [] }]),
  ),
});

const BASE: SiteFeatures = {
  ideas: true,
  products: true,
  productSearch: true,
  plan: true,
  redesign: true,
  signIn: true,
  memberShell: true,
  editorial: true,
  flagsRead: true,
  canvas: false,
  projectSpine: false,
  collections: true,
  searchSuggest: false,
  describeSearch: false,
  journey: false,
  canvasToPlan: false,
};
const V3: SiteFeatures = { ...BASE, navV3: true };

describe('smc_nav_v3 off: today exactly', () => {
  it('siteFeaturesFrom adds no navV3 key unless the flag is on', () => {
    expect('navV3' in siteFeaturesFrom(flags(['inspiration_feed']), {})).toBe(false);
    expect('navV3' in siteFeaturesFrom(null, {})).toBe(false);
    expect(siteFeaturesFrom(flags(['smc_nav_v3']), {}).navV3).toBe(true);
  });

  it('the header is the old list, with no Community', () => {
    expect(navItems(BASE).map((i) => i.key)).not.toContain('community');
    expect(navItems(BASE).map((i) => i.key)).toContain('help');
    expect(footerItems(BASE).filter((i) => i.key === 'help')).toHaveLength(1);
  });
});

describe('smc_nav_v3 on', () => {
  it('header: Ideas, Studio, Plan, Products, Community; Help and Pricing leave the bar', () => {
    expect(navItems(V3).map((i) => [i.key, i.label, i.href])).toEqual([
      ['ideas', 'Ideas', '/ideas'],
      ['studio_page', 'Studio', '/studio'],
      ['plan_studio', 'Plan', '/studio/plan'],
      ['products', 'Products', '/products'],
      ['community', 'Community', '/community'],
    ]);
    expect(navItems(V3)).toEqual(navItemsV3(V3));
  });

  it('G-03: a switched-off destination is absent, never greyed; Community is always live', () => {
    for (const k of ['ideas', 'editorial', 'plan', 'products'] as const) {
      const hrefs = navItems({ ...V3, [k]: false }).map((i) => i.href);
      expect(hrefs).toHaveLength(4);
      expect(hrefs).toContain('/community');
    }
    const none = { ...V3, ideas: false, editorial: false, plan: false, products: false };
    expect(navItems(none).map((i) => i.key)).toEqual(['community']);
  });

  it('the footer keeps every page that left the header, once each', () => {
    const keys = footerItems(V3).map((i) => i.key);
    for (const k of ['collections', 'professionals', 'pricing', 'help', 'community'])
      expect(keys.filter((x) => x === k)).toHaveLength(1);
    expect(footerItems({ ...V3, editorial: false }).map((i) => i.key)).not.toContain('pricing');
  });

  it('Create menu: only live items, Find a professional opens Community', () => {
    expect(createItems(V3).map((i) => [i.key, i.href])).toEqual([
      ['redesign', '/studio/ai/workspace'],
      ['plan_studio', '/studio/plan'],
      ['professionals', '/community?segment=professionals'],
    ]);
    expect(createItems({ ...V3, redesign: false, plan: false }).map((i) => i.key)).toEqual([
      'professionals',
    ]);
    for (const i of createItems(V3)) expect(i.body.length).toBeGreaterThan(0);
  });

  it('Upload a plan is in the Create menu only while its switch and the Studio are on', () => {
    expect(createItems(V3).map((i) => i.key)).not.toContain('upload_plan');
    expect(createItems({ ...V3, uploadPlan: true }).map((i) => [i.key, i.href])).toContainEqual([
      'upload_plan',
      '/studio/plan?upload=1',
    ]);
    expect(createItems({ ...V3, uploadPlan: true, plan: false }).map((i) => i.key)).not.toContain(
      'upload_plan',
    );
  });

  it('member rail: Home, Projects, Ideas, Community, Products, Plans, Library', () => {
    expect(memberRailV3(V3).map((i) => i.key)).toEqual([
      'home',
      'projects',
      'ideas',
      'community',
      'products',
      'plan_studio',
      'library',
    ]);
    expect(
      memberRailV3({ ...V3, ideas: false, products: false, plan: false }).map((i) => i.key),
    ).toEqual(['home', 'projects', 'community', 'library']);
  });

  it('compact member bar mirrors the phone: five slots, Create in the centre', () => {
    expect(memberBarV3(V3).map((i) => i.key)).toEqual([
      'home',
      'ideas',
      'create',
      'projects',
      'community',
    ]);
  });
});

describe('Community page data', () => {
  it('an unknown or missing segment falls back to Professionals', () => {
    expect(communitySegment('projects')).toBe('projects');
    expect(communitySegment('questions')).toBe('professionals');
    expect(communitySegment(undefined)).toBe('professionals');
    expect(communitySegment(['projects'])).toBe('professionals');
  });

  const project = (id: string, at: string) => ({
    id,
    title: `Project ${id}`,
    room_type: null,
    cover: null,
    image_count: 3,
    ai_edited: false,
    first_published_at: at,
  });
  const pro = (slug: string, ps: ReturnType<typeof project>[]) =>
    ({
      slug,
      display_name: slug,
      business_name: null,
      projects: ps,
    }) as unknown as ProfessionalProfile;

  it('projects: newest first, at most two per professional, real data only', () => {
    const out = communityProjects([
      pro('a', [
        project('a1', '2026-12-01T00:00:00Z'),
        project('a2', '2026-12-03T00:00:00Z'),
        project('a3', '2026-12-05T00:00:00Z'),
      ]),
      pro('b', [project('b1', '2026-12-04T00:00:00Z')]),
    ]);
    expect(out.map((x) => x.project.id)).toEqual(['a3', 'b1', 'a2']);
    expect(out.filter((x) => x.pro.slug === 'a')).toHaveLength(PER_PRO);
    expect(communityProjects([])).toEqual([]);
  });

  it('a professional line says Sample only for a labelled sample, and never a count', () => {
    const card = {
      primary_category: { name: 'Interior designer' },
      localities: [{ name: 'DLF Phase 5' }],
    };
    expect(proMeta({ ...card, is_sample: false } as never)).toBe('Interior designer · DLF Phase 5');
    expect(proMeta({ ...card, is_sample: true } as never)).toBe(
      'Interior designer · DLF Phase 5 · Sample',
    );
  });
});

// UX-02 FR-2 and FR-7: the web Inbox bell's accessible name carries the count.
describe('Inbox bell name (UX-02)', () => {
  it('says the count, and "more than 9" past nine', async () => {
    const { inboxLabel } = await import('@/components/public/HeaderInboxBell');
    expect(inboxLabel(0)).toBe('Inbox');
    expect(inboxLabel(3)).toBe('Inbox, 3 unread');
    expect(inboxLabel(12)).toBe('Inbox, more than 9 unread');
  });
});
