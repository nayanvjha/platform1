import { FEATURE_FLAGS, type AppFeatures } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { siteFeaturesFrom, type SiteFeatures } from './site-features';
import {
  createIntents,
  createItems,
  footerItems,
  homeChoices,
  homeLead,
  navItems,
  shellItems,
  accountItem,
  signInItem,
} from './site-nav';

/** G-03 tasks 4 to 7: the navigation shows only live features; an off one is absent. */
const flags = (on: string[]): AppFeatures => ({
  flags: Object.fromEntries(
    FEATURE_FLAGS.map((f) => [f.id, { state: on.includes(f.id) ? 'on' : 'off', missing: [] }]),
  ),
});

const ALL_ON: SiteFeatures = {
  ideas: true,
  products: true,
  productSearch: true,
  plan: true,
  redesign: true,
  signIn: true,
  memberShell: true,
  editorial: false,
  flagsRead: true,
  canvas: false,
  projectSpine: false,
  searchSuggest: false,
  describeSearch: false,
  journey: false,
  canvasToPlan: false,
  collections: false,
};
const ALL_OFF: SiteFeatures = {
  ideas: false,
  products: false,
  productSearch: false,
  plan: false,
  redesign: false,
  signIn: false,
  memberShell: false,
  editorial: false,
  flagsRead: false,
  canvas: false,
  projectSpine: false,
  searchSuggest: false,
  describeSearch: false,
  journey: false,
  canvasToPlan: false,
  collections: false,
};

describe('site features from the flags route and this server (G-03)', () => {
  it('reads every flagged feature as off when the flags cannot be read', () => {
    expect(siteFeaturesFrom(null, { APP_ENV: 'production' })).toEqual(ALL_OFF);
  });

  it('follows the API flags and the web switches', () => {
    const f = siteFeaturesFrom(
      flags([
        'inspiration_feed',
        'catalogue',
        'ai_workspace',
        'web_member_shell',
        'plan_generation',
      ]),
      { APP_ENV: 'production', PLAN_STUDIO: 'on', WEB_MEMBER_SIGNIN: 'on' },
    );
    expect(f).toEqual({ ...ALL_ON, productSearch: false });
  });

  it('AI-01 FR-1: with the guided flow on, every redesign door opens it', () => {
    const env = { APP_ENV: 'production', WEB_MEMBER_SIGNIN: 'on' };
    const f = siteFeaturesFrom(flags(['ai_workspace', 'mvx_ai_designer_entry']), env);
    expect(f.designer).toBe(true);
    const hrefs = [homeChoices(f), createItems(f), createIntents(f)].map(
      (list) => list.find((i) => i.key === 'redesign')?.href,
    );
    expect(hrefs).toEqual(Array(3).fill('/studio/ai/designer'));
    expect(homeLead(f).lead?.href).toBe('/studio/ai/designer');
    // Never while the workspace itself, or web sign-in, is off.
    expect(siteFeaturesFrom(flags(['mvx_ai_designer_entry']), env).designer).toBeUndefined();
  });

  it('QA-09 AC-3: Plan Studio switched off in the console leaves the website menu too', () => {
    const f = siteFeaturesFrom(flags(['inspiration_feed']), {
      APP_ENV: 'production',
      PLAN_STUDIO: 'on',
    });
    expect(f.plan).toBe(false);
  });

  it('keeps the member shell and Tatva AI Redesign off without web sign-in', () => {
    const f = siteFeaturesFrom(flags(['ai_workspace', 'web_member_shell']), {
      APP_ENV: 'production',
    });
    expect(f.memberShell).toBe(false);
    expect(f.redesign).toBe(false);
    expect(f.signIn).toBe(false);
  });
});

describe('header, home choices and member rail (G-03)', () => {
  it('links only to live features, Professionals and Help always', () => {
    expect(navItems(ALL_OFF).map((i) => i.key)).toEqual(['professionals', 'help']);
    expect(navItems(ALL_ON).map((i) => i.key)).toEqual([
      'ideas',
      'products',
      'plan_studio',
      'professionals',
      'help',
    ]);
  });

  it('drops each switched-off feature without greying it', () => {
    for (const k of ['ideas', 'products', 'plan'] as const) {
      const keys = navItems({ ...ALL_ON, [k]: false }).map((i) => i.href);
      const gone = { ideas: '/ideas', products: '/products', plan: '/studio/plan' }[k];
      expect(keys).not.toContain(gone);
    }
  });

  it('shows Sign in only with web sign-in', () => {
    expect(signInItem(ALL_OFF)).toBeNull();
    expect(signInItem(ALL_ON)?.href).toBe('/sign-in');
    expect(accountItem(ALL_OFF)).toBeNull();
    expect(accountItem(ALL_ON)?.href).toBe('/account');
  });

  it('home choices reflow to the live ones and never include the phone-only room designer', () => {
    expect(homeChoices(ALL_ON).map((c) => c.key)).toEqual([
      'redesign',
      'plan_studio',
      'ideas',
      'products',
      'professionals',
    ]);
    expect(homeChoices(ALL_OFF).map((c) => c.key)).toEqual(['professionals']);
  });

  it('the member Home leads with the redesign choice and keeps every other one as a row', () => {
    const on = homeLead(ALL_ON);
    expect(on.lead?.href).toBe('/studio/ai/workspace');
    expect(on.rows.map((c) => c.key)).toEqual([
      'plan_studio',
      'ideas',
      'products',
      'professionals',
    ]);
    // Tatva AI off: no lead, and nothing else is lost.
    const off = homeLead({ ...ALL_ON, redesign: false });
    expect(off.lead).toBeNull();
    expect(off.rows).toEqual(on.rows);
  });

  it('every link is a site path (no placeholder)', () => {
    for (const i of [
      ...navItems(ALL_ON),
      ...homeChoices(ALL_ON),
      ...shellItems(ALL_ON, 'homeowner'),
    ])
      expect(i.href).toMatch(/^\/[a-z]/);
  });
});

describe('editorial website links (G-04)', () => {
  it('adds Studio and Pricing to the header, and How Tatva works, Tatva AI and Search to the footer, only when on', () => {
    expect(navItems(ALL_ON).map((i) => i.href)).not.toContain('/pricing');
    const on = { ...ALL_ON, editorial: true };
    expect(navItems(on).map((i) => i.key)).toEqual([
      'ideas',
      'products',
      'studio_page',
      'plan_studio',
      'professionals',
      'pricing',
      'help',
    ]);
    expect(
      footerItems(on)
        .map((i) => i.href)
        .slice(-3),
    ).toEqual(['/product', '/ai', '/search']);
    expect(footerItems(ALL_ON).map((i) => i.href)).not.toContain('/product');
  });

  it('reads the editorial switch from the flags route, off when unread', () => {
    expect(siteFeaturesFrom(flags(['site_editorial']), {}).editorial).toBe(true);
    expect(siteFeaturesFrom(null, {}).editorial).toBe(false);
    // `/canvas` follows `canvas_web` (in the registry since G-13): on with it, off without it.
    expect(siteFeaturesFrom(flags(FEATURE_FLAGS.map((f) => f.id)), {}).canvas).toBe(true);
    expect(siteFeaturesFrom(flags(['site_editorial']), {}).canvas).toBe(false);
  });
  it('HZ-09: the consultation pages need their switch, the member shell and web sign-in', () => {
    const on = flags(['mvx_consultation', 'web_member_shell']);
    expect(siteFeaturesFrom(on, { WEB_MEMBER_SIGNIN: 'on' }).consultation).toBe(true);
    expect(siteFeaturesFrom(on, {}).consultation).toBeUndefined();
    expect(
      siteFeaturesFrom(flags(['web_member_shell']), { WEB_MEMBER_SIGNIN: 'on' }).consultation,
    ).toBeUndefined();
    // FR-3: sharing from a project keeps its own switch, and a concept needs two more.
    const env = { WEB_MEMBER_SIGNIN: 'on' };
    const base = ['mvx_consultation', 'web_member_shell'] as const;
    expect(siteFeaturesFrom(on, env).consultationShare).toBeUndefined();
    const share = siteFeaturesFrom(flags([...base, 'enquiry_project_share', 'sharing']), env);
    expect(share.consultationShare).toBe(true);
    expect(share.consultationConcepts).toBeUndefined();
    const all = flags([...base, 'enquiry_project_share', 'sharing', 'ai_redesign']);
    expect(siteFeaturesFrom(all, env).consultationConcepts).toBe(true);
    // FR-2: the answers are filled only with the project context switch.
    expect(siteFeaturesFrom(on, env).consultationPrefill).toBeUndefined();
    expect(siteFeaturesFrom(flags([...base, 'mvx_project_context']), env).consultationPrefill).toBe(
      true,
    );
  });
});

/** UX-08 FR-1 and AC-1: the signed-in web navigation, in the V3 order, for both roles. */
describe('member shell navigation (UX-08)', () => {
  const V3 = { ...ALL_ON, navV3: true as const };

  it('homeowner: Home, Ideas, Create, Projects, Community, exactly', () => {
    expect(shellItems(V3, 'homeowner').map((i) => [i.label, i.href])).toEqual([
      ['Home', '/home'],
      ['Ideas', '/ideas'],
      ['Create', '/home'],
      ['Projects', '/projects'],
      ['Community', '/community'],
    ]);
  });

  it('professional: Home, Leads, Create, Portfolio, Community, exactly', () => {
    expect(shellItems(V3, 'professional').map((i) => [i.label, i.href])).toEqual([
      ['Home', '/home'],
      ['Leads', '/inbox?filter=needs_reply'],
      ['Create', '/home'],
      ['Portfolio', '/portfolio'],
      ['Community', '/community'],
    ]);
  });

  it('professional: Leads opens the leads page once it is on (HZ-10)', () => {
    const items = shellItems({ ...V3, proPipeline: true }, 'professional');
    expect(items.find((i) => i.key === 'leads')?.href).toBe('/pro');
  });

  it('leaves out a place that is switched off, never greyed', () => {
    expect(shellItems({ ...ALL_ON, ideas: false }, 'homeowner').map((i) => i.label)).toEqual([
      'Home',
      'Create',
      'Projects',
    ]);
  });

  it('Create: the six intents of the phone, in its order and words, never a dead one', () => {
    const all: SiteFeatures = { ...V3, moodboards: true, projectSpine: true };
    expect(createIntents(all).map((i) => [i.label, i.href])).toEqual([
      ['Redesign my room with Tatva AI', '/studio/ai/workspace'],
      ['Find inspiration', '/ideas'],
      ['Create a moodboard', '/canvas?start=1'],
      ['Find an architect or interior designer', '/community?segment=professionals'],
      ['Plan my home or upload a plan', '/studio/plan'],
      ['Continue my project', '/projects'],
    ]);
    // With its own row, "Upload a plan" is not said twice.
    expect(
      createIntents({ ...all, uploadPlan: true })
        .slice(4)
        .map((i) => i.label),
    ).toEqual(['Plan my home', 'Upload a plan', 'Continue my project']);
    expect(createIntents(ALL_OFF).map((i) => i.href)).toEqual(['/professionals']);
  });

  it('Create for a professional: their own list, without the homeowner rows', () => {
    const all: SiteFeatures = { ...V3, moodboards: true, projectSpine: true, uploadPlan: true };
    expect(createIntents(all, 'professional').map((i) => i.label)).toEqual([
      'Create a moodboard',
      'Plan a home',
      'Upload a plan',
    ]);
    expect(createIntents(ALL_OFF, 'professional')).toEqual([]);
  });

  it('moodboards are offered only while their page and their start sheet are both on', () => {
    const env = { APP_ENV: 'test', WEB_MEMBER_SIGNIN: 'on' };
    const read = (on: string[]) => siteFeaturesFrom(flags(['web_member_shell', ...on]), env);
    expect(read(['mvx_moodboard_entry', 'canvas_web']).moodboards).toBe(true);
    expect(read(['mvx_moodboard_entry'])).not.toHaveProperty('moodboards');
    expect(read(['canvas_web'])).not.toHaveProperty('moodboards');
  });
});
