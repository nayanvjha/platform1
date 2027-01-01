import { CREATE } from '@tatva/contracts/copy/create';
import type { IconName } from '@tatva/icons/web';
import { DESIGNER_PATH, WORKSPACE_PATH } from '@/components/ai-workspace/paths';
import type { SiteFeatures } from './site-features';

/**
 * G-03 tasks 4 to 6: the public navigation, footer and home choices as data, so a test can prove
 * that a switched-off feature is absent (never greyed) and every item leads to a working page.
 * Keys are the `site_nav_clicked` item names (events.ts).
 */
export type NavKey =
  | 'home'
  | 'ideas'
  | 'products'
  | 'professionals'
  | 'plan_studio'
  | 'redesign'
  | 'bedroom'
  | 'help'
  | 'sign_in'
  | 'start_designing'
  | 'projects'
  | 'library'
  | 'notifications'
  | 'boards'
  | 'account'
  // G-04: editorial website pages (only while `site_editorial` is on).
  | 'studio_page'
  | 'product'
  | 'ai'
  | 'pricing'
  | 'search'
  // G-07
  | 'collections'
  // SMC-16: navigation V3 (`smc_nav_v3`)
  | 'community'
  | 'create';

export interface NavItem {
  key: NavKey;
  label: string;
  href: string;
}

/** The one primary action: the six choices on the home page. */
export const START_DESIGNING: NavItem = {
  key: 'start_designing',
  label: 'Start designing',
  href: '/#start',
};

/**
 * Header links in order: only live destinations. Professionals and Help are always live. G-04: the
 * editorial pages Studio and Pricing join while `site_editorial` is on.
 */
export function navItems(f: SiteFeatures): NavItem[] {
  if (f.navV3) return navItemsV3(f);
  const items: (NavItem | false)[] = [
    f.ideas && { key: 'ideas', label: 'Ideas', href: '/ideas' },
    f.collections && { key: 'collections', label: 'Collections', href: '/collections' },
    f.products && { key: 'products', label: 'Products', href: '/products' },
    f.editorial && { key: 'studio_page', label: 'Studio', href: '/studio' },
    f.plan && { key: 'plan_studio', label: 'Plan a house', href: '/studio/plan' },
    { key: 'professionals', label: 'Professionals', href: '/professionals' },
    f.editorial && { key: 'pricing', label: 'Pricing', href: '/pricing' },
    { key: 'help', label: 'Help', href: '/help' },
  ];
  return items.filter((x): x is NavItem => Boolean(x));
}

/**
 * UX-08 member Home, as on the phone: the redesign choice leads with its photo, the rest are quiet
 * rows. With Tatva AI off there is no lead.
 */
export function homeLead(f: SiteFeatures): { lead: HomeChoice | null; rows: HomeChoice[] } {
  const all = homeChoices(f);
  return {
    lead: all.find((c) => c.key === 'redesign') ?? null,
    rows: all.filter((c) => c.key !== 'redesign'),
  };
}

/**
 * SMC-16 (doc 19 section 3a.8): the V3 header, only while `smc_nav_v3` is on. Ideas, Studio, Plan,
 * Products, Community; Help becomes a "?" icon, and Collections, Professionals and Pricing move to
 * the footer (their pages are unchanged). Each item is still data-driven, so an off one is absent.
 */
export function navItemsV3(f: SiteFeatures): NavItem[] {
  const items: (NavItem | false)[] = [
    f.ideas && { key: 'ideas', label: 'Ideas', href: '/ideas' },
    f.editorial && { key: 'studio_page', label: 'Studio', href: '/studio' },
    f.plan && { key: 'plan_studio', label: 'Plan', href: '/studio/plan' },
    f.products && { key: 'products', label: 'Products', href: '/products' },
    { key: 'community', label: 'Community', href: COMMUNITY_PATH },
  ];
  return items.filter((x): x is NavItem => Boolean(x));
}

/** SMC-16: the public Community page (S-18 first release) and its Professionals section. */
export const COMMUNITY_PATH = '/community';
export const HELP_ITEM: NavItem = { key: 'help', label: 'Help', href: '/help' };

/** G-04: the footer's product links: the header's, then How Tatva works, AI and Search. */
export function footerItems(f: SiteFeatures): NavItem[] {
  // SMC-16: with V3 on, the links that left the header stay one click away in the footer.
  const moved: (NavItem | false)[] = f.navV3
    ? [
        f.collections && { key: 'collections', label: 'Collections', href: '/collections' },
        { key: 'professionals', label: 'Professionals', href: '/professionals' },
        f.editorial && { key: 'pricing', label: 'Pricing', href: '/pricing' },
        HELP_ITEM,
      ]
    : [];
  const extra: (NavItem | false)[] = [
    ...moved,
    f.editorial && { key: 'product', label: 'How Tatva works', href: '/product' },
    f.editorial && { key: 'ai', label: 'How Tatva AI works', href: '/ai' },
    f.editorial && { key: 'search', label: 'Search', href: '/search' },
  ];
  return [...navItems(f), ...extra.filter((x): x is NavItem => Boolean(x))];
}

/** Sign in, only where the web has member sign-in (`WEB_MEMBER_SIGNIN=on`). */
export function signInItem(f: SiteFeatures): NavItem | null {
  return f.signIn ? { key: 'sign_in', label: 'Sign in', href: '/sign-in' } : null;
}

/** What a signed-in member gets in the place of "Sign in" (the page lives in the member shell). */
export function accountItem(f: SiteFeatures): NavItem | null {
  return f.memberShell ? { key: 'account', label: 'Account', href: '/account' } : null;
}

export interface HomeChoice extends NavItem {
  body: string;
  icon: IconName;
}

/** AI-01 FR-1: every "Redesign my room" opens the guided flow, or the workspace while it is off. */
export const redesignHref = (f: SiteFeatures): string =>
  f.designer ? DESIGNER_PATH : WORKSPACE_PATH;

/**
 * Spec 002 section 3.1: the six choices, each a working flow; a switched-off one is absent and the
 * rest reflow. "Design a room from scratch" opens the phone's room designer and has no web page
 * yet, so it is absent on the web.
 */
export function homeChoices(f: SiteFeatures): HomeChoice[] {
  const all: (HomeChoice | false)[] = [
    f.redesign && {
      key: 'redesign',
      label: 'Redesign a room I have',
      body: 'Start from a photo of your room.',
      href: redesignHref(f),
      icon: 'camera',
    },
    f.bedroom === true && {
      key: 'bedroom',
      label: C['create.bedroom.title'].en,
      body: C['create.bedroom.body'].en,
      href: '/studio/room',
      icon: 'room-bedroom',
    },
    f.plan && {
      key: 'plan_studio',
      label: 'Plan a new house',
      body: 'Draw rooms on your plot and check them.',
      href: '/studio/plan',
      icon: 'plan-view',
    },
    f.ideas && {
      key: 'ideas',
      label: 'Find ideas',
      body: 'Rooms by verified professionals.',
      href: '/ideas',
      icon: 'gallery',
    },
    f.products && {
      key: 'products',
      label: 'Find products',
      body: 'Furniture and finishes from suppliers.',
      href: '/products',
      icon: 'shop',
    },
    {
      key: 'professionals',
      label: 'Find a professional',
      body: 'People whose documents Tatva has checked.',
      href: '/professionals',
      icon: 'verified',
    },
  ];
  return all.filter((x): x is HomeChoice => Boolean(x));
}

/** A Create menu tile: a home choice, or PS-06's upload, which is no navigation place. */
export type CreateItem = Omit<HomeChoice, 'key'> & { key: NavKey | 'upload_plan' };

/**
 * SMC-16 (doc 19 section 3a.5): the web Create menu for signed-in members, built from the home
 * choices. An item whose flow is off, or has no web page yet (boards, templates, design questions,
 * search with a photo), is absent: the menu never shows a dead item.
 */
export function createItems(f: SiteFeatures): CreateItem[] {
  const byKey = new Map(homeChoices(f).map((c) => [c.key, c]));
  const pros = byKey.get('professionals');
  const all: (CreateItem | undefined)[] = [
    byKey.get('redesign'),
    byKey.get('bedroom'),
    byKey.get('plan_studio'),
    // PS-06 (FR-1, `mvx_plan_upload_in_project`): a builder's or architect's plan, one tap away.
    f.plan && f.uploadPlan
      ? {
          key: 'upload_plan',
          label: 'Upload a plan',
          body: 'Bring a plan from your builder or architect.',
          href: '/studio/plan?upload=1',
          icon: 'file-upload',
        }
      : undefined,
    pros && { ...pros, href: `${COMMUNITY_PATH}?segment=professionals` },
  ];
  return all.filter((x): x is CreateItem => Boolean(x));
}

export type MemberRole = 'homeowner' | 'professional';

/** UX-08: where a professional's Leads entry opens while the leads page (HZ-10) is off. */
export const LEADS_HREF = '/inbox?filter=needs_reply';

export interface ShellItem {
  /** `create` is a menu button, not a link. */
  key: 'home' | 'ideas' | 'leads' | 'create' | 'portfolio' | 'projects' | 'community';
  label: string;
  /** The `site_nav_clicked` item (events.ts has no `leads` or `portfolio`: `notifications` and `account`). */
  event: NavKey;
  href: string;
  icon: IconName;
}

/**
 * UX-08 FR-1: the member rail (and, below 768 px, the bottom bar) in the V3 order. Homeowner: Home,
 * Ideas, Create, Projects, Community. Professional: Home, Leads, Create, Portfolio, Community.
 * An item whose flow is off is absent.
 */
export function shellItems(f: SiteFeatures, role: MemberRole): ShellItem[] {
  const home: ShellItem = {
    key: 'home',
    label: 'Home',
    event: 'home',
    href: '/home',
    icon: 'home',
  };
  const create: ShellItem = {
    key: 'create',
    label: 'Create',
    event: 'create',
    href: '/home',
    icon: 'add',
  };
  const community: ShellItem | false = f.navV3 === true && {
    key: 'community',
    label: 'Community',
    event: 'community',
    href: COMMUNITY_PATH,
    icon: 'people',
  };
  const all: (ShellItem | false)[] =
    role === 'professional'
      ? [
          home,
          {
            key: 'leads',
            label: 'Leads',
            event: 'notifications',
            href: f.proPipeline ? '/pro' : LEADS_HREF,
            icon: 'inbox',
          },
          create,
          {
            key: 'portfolio',
            label: 'Portfolio',
            event: 'account',
            href: '/portfolio',
            icon: 'gallery',
          },
          community,
        ]
      : [
          home,
          f.ideas && {
            key: 'ideas',
            label: 'Ideas',
            event: 'ideas',
            href: '/ideas',
            icon: 'gallery',
          },
          create,
          {
            key: 'projects',
            label: 'Projects',
            event: 'projects',
            href: '/projects',
            icon: 'project',
          },
          community,
        ];
  return all.filter((x): x is ShellItem => Boolean(x));
}

/** The Create menu's places that are no navigation item of their own. */
export type CreateIntentKey = NavKey | 'upload_plan' | 'moodboard' | 'continue';
export type CreateIntent = Omit<HomeChoice, 'key'> & { key: CreateIntentKey };

const C = CREATE;
/** "Continue my project" reads which one when the menu is opened; with none it starts one. */
export const START_PROJECT = C['create.start_project.title'].en;

/**
 * UX-08 FR-1: the Create menu, the phone's own list, order and words (UX-02, `nav-v3.ts`). A
 * homeowner gets six intents; a professional a moodboard and a plan ("Add a project" is in the app).
 * A switched-off one is absent. Professionals are a Community segment while that page exists, else
 * the public directory.
 */
export function createIntents(f: SiteFeatures, role: MemberRole = 'homeowner'): CreateIntent[] {
  const pro = role === 'professional';
  const upload = f.plan && f.uploadPlan === true;
  const all: (CreateIntent | false)[] = [
    !pro &&
      f.redesign && {
        key: 'redesign',
        label: C['create.redesign.title'].en,
        body: C['create.redesign.body'].en,
        href: redesignHref(f),
        icon: 'ai',
      },
    !pro &&
      f.bedroom === true && {
        key: 'bedroom',
        label: C['create.bedroom.title'].en,
        body: C['create.bedroom.body'].en,
        href: '/studio/room',
        icon: 'room-bedroom',
      },
    !pro &&
      f.ideas && {
        key: 'ideas',
        label: C['create.inspiration.title'].en,
        body: C['create.inspiration.body'].en,
        href: '/ideas',
        icon: 'gallery',
      },
    f.moodboards === true && {
      key: 'moodboard',
      label: C['create.moodboard.title'].en,
      body: C['create.moodboard.body'].en,
      href: '/canvas?start=1',
      icon: 'dashboard',
    },
    !pro && {
      key: 'professionals',
      label: C['create.professional.title'].en,
      body: C['create.professional.body'].en,
      href: f.navV3 === true ? `${COMMUNITY_PATH}?segment=professionals` : '/professionals',
      icon: 'people',
    },
    f.plan && {
      key: 'plan_studio',
      // "Upload a plan" is its own row when it is on, so this one does not say it too.
      label: pro
        ? C['create.plan_pro.title'].en
        : upload
          ? C['create.plan.title_alone'].en
          : C['create.plan.title'].en,
      body: pro ? C['create.plan_pro.body'].en : C['create.plan.body'].en,
      href: '/studio/plan',
      icon: 'plan-view',
    },
    upload && {
      key: 'upload_plan',
      label: C['create.upload_plan.title'].en,
      body: C['create.upload_plan.body'].en,
      href: '/studio/plan?upload=1',
      icon: 'file-upload',
    },
    !pro &&
      f.projectSpine && {
        key: 'continue',
        label: C['create.continue.title'].en,
        body: C['create.start_project.body'].en,
        href: '/projects',
        icon: 'project',
      },
  ];
  return all.filter((x): x is CreateIntent => Boolean(x));
}
