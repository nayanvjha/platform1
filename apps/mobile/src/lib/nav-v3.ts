import type { MeHome, UserRole } from '@tatva/contracts';
import type { IconName } from '@tatva/icons/native';
import type { Href } from 'expo-router';
import { portfolioWords } from './portfolio-words';
import { currentFeatures, featureOn, useFeatureSnapshot, type Features } from './features';
import { startChoices, type StartChoiceId } from './start-choices';
import { SHELL } from '@/components/nav/shell-copy';
import type { LatestProject } from '@/lib/latest-project';
import { jobHref, projectHref } from '@/lib/project-routes';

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
  | 'bedroom'
  | 'inspiration'
  | 'moodboard'
  | 'professional'
  | 'plan'
  | 'upload_plan'
  | 'continue'
  | 'start_project'
  | 'board'
  | 'portfolio'
  | 'continue_job';

export interface CreateChoice {
  id: CreateChoiceId;
  icon: IconName;
  title: string;
  body: string;
  route: Href;
}

/** What the sheet may need to know besides the switches: the member's most recent project. */
export interface CreateContext {
  /** Where the member left off (INT-08), else the project that changed last; null with none. */
  latestProject?: LatestProject | null;
  /** Whether the project record is on, so "Start a project" has somewhere to go. */
  projectsOn?: boolean;
  /** A professional's most recently updated job, or null (UX-02 FR-3 "Continue a job"). */
  latestJob?: { id: string; title: string } | null;
}

/**
 * The job a professional most recently worked on, from the Home read (`GET /me/home`, the same
 * "Jobs in progress" block the professional Home draws). Null for any other face, a failed or
 * empty block, so the row is absent rather than pointing nowhere.
 */
export function latestJobFrom(
  home: MeHome | null | undefined,
): { id: string; title: string } | null {
  if (!home || home.face !== 'professional' || home.jobs.status !== 'ok') return null;
  const newest = [...home.jobs.items].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
  return newest ? { id: newest.id, title: newest.title } : null;
}

/**
 * The Create sheet (UX-02 FR-3), one function for the sheet and for Home's intent tiles (UX-04).
 * A homeowner gets six intents in this order: Redesign my room with Tatva AI, Find inspiration,
 * Create a moodboard, Find an architect or interior designer, Plan my home or upload a plan, and
 * Continue my project (or "Start a project" while there is none). A professional gets Add a
 * project, New board (or Create a moodboard), Plan a home, and Continue a job when they have one. Every item opens a flow that works on this phone today: one
 * whose switch is off is absent, never greyed. Words come from `SHELL` (UX-09: English, Hindi draft).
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
  // MB-01: with the one Moodboard entry on, the start sheet opens over the Moodboards list.
  const moodboardEntry = featureOn(f, 'mvx_moodboard_entry') && featureOn(f, 'canvas_phone');
  // PS-06 (FR-1): the upload itself is done on a computer; the choice opens that hand-over.
  const upload: CreateChoice | null =
    featureOn(f, 'mvx_plan_upload_in_project') && featureOn(f, 'plan_app_viewer')
      ? {
          id: 'upload_plan',
          icon: 'file-upload',
          title: SHELL.choices.uploadPlan.title,
          body: SHELL.choices.uploadPlan.body,
          route: '/plans/upload',
        }
      : null;
  if (role === 'professional') {
    add({
      id: 'portfolio',
      icon: 'gallery',
      title: portfolioWords(SHELL.choices.portfolio.title, featureOn(f, 'mvx_project_words')),
      body: SHELL.choices.portfolio.body,
      route: '/portfolio?add=1',
    });
    // One of the two: an old board opens as a moodboard, so both would lead to the same place.
    if (boards && !moodboardEntry)
      add({
        id: 'board',
        icon: 'dashboard',
        title: SHELL.choices.board.title,
        body: SHELL.choices.board.body,
        route: '/boards/new',
      });
    if (moodboardEntry)
      add({
        id: 'moodboard',
        icon: 'layers',
        title: SHELL.choices.moodboard.title,
        body: SHELL.choices.moodboard.body,
        route: '/moodboards?start=1',
      });
    add(
      fromStart('plan', {
        id: 'plan',
        icon: 'plan-view',
        title: SHELL.choices.planPro.title,
        body: SHELL.choices.planPro.body,
      }),
    );
    add(upload);
    if (ctx.latestJob)
      add({
        id: 'continue_job',
        icon: 'project',
        title: SHELL.choices.continueJob.title,
        body: ctx.latestJob.title,
        route: jobHref(ctx.latestJob.id),
      });
    return out;
  }
  add(
    fromStart('redesign', {
      id: 'redesign',
      icon: 'ai',
      title: SHELL.choices.redesign.title,
      body: SHELL.choices.redesign.body,
    }),
  );
  add(
    fromStart('bedroom', {
      id: 'bedroom',
      icon: 'room-bedroom',
      title: SHELL.choices.bedroom.title,
      body: SHELL.choices.bedroom.body,
    }),
  );
  add(
    fromStart('ideas', {
      id: 'inspiration',
      icon: 'discover',
      title: SHELL.choices.inspiration.title,
      body: SHELL.choices.inspiration.body,
    }),
  );
  if (boards || moodboardEntry)
    add({
      id: 'moodboard',
      icon: 'dashboard',
      title: SHELL.choices.moodboard.title,
      body: SHELL.choices.moodboard.body,
      route: moodboardEntry ? '/moodboards?start=1' : '/boards/new',
    });
  add(
    fromStart('professional', {
      id: 'professional',
      icon: 'people',
      title: SHELL.choices.professional.title,
      body: SHELL.choices.professional.body,
    }),
  );
  add(
    fromStart('plan', {
      id: 'plan',
      icon: 'plan-view',
      // "Upload a plan" is its own row when it is on, so this one does not say it too.
      title: upload ? SHELL.choices.plan.alone : SHELL.choices.plan.title,
      body: SHELL.choices.plan.body,
    }),
  );
  add(upload);
  if (ctx.latestProject)
    add({
      id: 'continue',
      icon: 'project',
      title: SHELL.choices.continue.title,
      body: ctx.latestProject.name,
      route: ctx.latestProject.jobId
        ? jobHref(ctx.latestProject.jobId)
        : projectHref(ctx.latestProject.id),
    });
  else if (ctx.projectsOn)
    add({
      id: 'start_project',
      icon: 'project',
      title: SHELL.choices.startProject.title,
      body: SHELL.choices.startProject.body,
      route: '/home-projects',
    });
  return out;
}
