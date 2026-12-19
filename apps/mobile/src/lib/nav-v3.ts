import type { UserRole } from '@tatva/contracts';
import type { IconName } from '@tatva/icons/native';
import type { Href } from 'expo-router';
import { currentFeatures, featureOn, useFeatureSnapshot, type Features } from './features';
import { startChoices, type StartChoiceId } from './start-choices';

/**
 * SMC-16 (TATVA-DOCS/50 doc 19 section 3a): navigation V3 on the phone, behind `smc_nav_v3`. With
 * the switch off every helper here answers what the app did before it, so the old bars, links and
 * fallbacks are unchanged.
 */
export const navV3On = (f: Features = currentFeatures()): boolean => featureOn(f, 'smc_nav_v3');

/** The switch as last read: the tabs layout has already asked for it. */
export function useNavV3(): boolean {
  return navV3On(useFeatureSnapshot());
}

export type DiscoverParams = { category?: string; area?: 'all' };

const PROS = '/community?segment=professionals';

/** Professional discovery (081): the Discover tab today, Community's Professionals with V3. */
export function discoverHref(): Href {
  return navV3On() ? PROS : '/';
}

/** The same with a trade or an area (H-10's doors). */
export function discoverTarget(params: DiscoverParams = {}) {
  return navV3On()
    ? { pathname: '/community' as const, params: { segment: 'professionals', ...params } }
    : { pathname: '/' as const, params };
}

/** My boards: a segment of Ideas today; with V3 in Projects, or a professional's Portfolio. */
export function boardsHref(role: UserRole | null): Href {
  if (!navV3On()) return '/canvas';
  return role === 'professional' ? '/portfolio?segment=boards' : '/projects?segment=boards';
}

export type CreateChoiceId =
  | 'redesign'
  | 'inspiration'
  | 'moodboard'
  | 'professional'
  | 'plan'
  | 'continue'
  | 'start_project'
  | 'board'
  | 'portfolio';

export interface CreateChoice {
  id: CreateChoiceId;
  icon: IconName;
  title: string;
  body: string;
  route: Href;
}

/** What the sheet may need to know besides the switches: the member's most recent project. */
export interface CreateContext {
  /** The most recently updated project hub, or null when there is none (UX-02 FR-4). */
  latestProject?: { id: string; name: string } | null;
  /** Whether the project record is on, so "Start a project" has somewhere to go. */
  projectsOn?: boolean;
}

/**
 * The Create sheet (UX-02 FR-3), one function for the sheet and for Home's intent tiles (UX-04).
 * A homeowner gets six intents in this order: Redesign my room with Tatva AI, Find inspiration,
 * Create a moodboard, Find an architect or interior designer, Plan my home or upload a plan, and
 * Continue my project (or "Start a project" while there is none). A professional gets Add a
 * project, New board, Plan a home. Every item opens a flow that works on this phone today: one
 * whose switch is off is absent, never greyed. Words are English here until the UX-09 catalogue.
 */
export function createChoices(
  f: Features,
  boards: boolean,
  role: UserRole,
  ctx: CreateContext = {},
): CreateChoice[] {
  const start = new Map(startChoices(f).map((c) => [c.id, c]));
  const out: CreateChoice[] = [];
  const add = (c: CreateChoice | null) => c && out.push(c);
  const fromStart = (
    id: StartChoiceId,
    mine: Pick<CreateChoice, 'id' | 'icon' | 'title' | 'body'>,
  ): CreateChoice | null => {
    const c = start.get(id);
    return c ? { ...mine, route: c.route as Href } : null;
  };
  if (role === 'professional') {
    add({
      id: 'portfolio',
      icon: 'gallery',
      title: 'Add a project',
      body: 'Show homeowners your finished work.',
      route: '/portfolio?add=1',
    });
    if (boards)
      add({
        id: 'board',
        icon: 'dashboard',
        title: 'New board',
        body: 'Collect photos, products and colours.',
        route: '/boards/new',
      });
    add(
      fromStart('plan', {
        id: 'plan',
        icon: 'plan-view',
        title: 'Plan a home',
        body: 'Rooms, floors and a layout for a plot.',
      }),
    );
    return out;
  }
  add(
    fromStart('redesign', {
      id: 'redesign',
      icon: 'ai',
      title: 'Redesign my room with Tatva AI',
      body: 'Start from a photo of your room.',
    }),
  );
  add(
    fromStart('ideas', {
      id: 'inspiration',
      icon: 'discover',
      title: 'Find inspiration',
      body: 'Photos of real Indian homes, saved to boards.',
    }),
  );
  if (boards)
    add({
      id: 'moodboard',
      icon: 'dashboard',
      title: 'Create a moodboard',
      body: 'Collect photos, products and colours.',
      route: '/boards/new',
    });
  add(
    fromStart('professional', {
      id: 'professional',
      icon: 'people',
      title: 'Find an architect or interior designer',
      body: 'Verified designers and contractors near you.',
    }),
  );
  add(
    fromStart('plan', {
      id: 'plan',
      icon: 'plan-view',
      title: 'Plan my home or upload a plan',
      body: 'Rooms, floors and a layout for your plot.',
    }),
  );
  if (ctx.latestProject)
    add({
      id: 'continue',
      icon: 'project',
      title: 'Continue my project',
      body: ctx.latestProject.name,
      route: { pathname: '/home-projects/[id]', params: { id: ctx.latestProject.id } },
    });
  else if (ctx.projectsOn)
    add({
      id: 'start_project',
      icon: 'project',
      title: 'Start a project',
      body: 'One place for your rooms, ideas and designers.',
      route: '/home-projects',
    });
  return out;
}
