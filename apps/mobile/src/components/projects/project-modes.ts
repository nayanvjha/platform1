import type { HomeProjectJob, ProjectStatus } from '@tatva/contracts';
import type { IconName } from '@tatva/icons';
import { localised } from '@/lib/i18n';
import { inr } from '@/lib/project-record';
import { jobHref, projectHref } from '@/lib/project-routes';

/**
 * P0.3 (design parity 006, 007): the home project's mode bar, as data. Each mode names an
 * existing screen; nothing here is a new screen. A mode either renders inside the hub frame
 * (`inline`: the hub swaps its body for that mode's existing component) or opens the existing
 * route for it (`route`). A mode whose screen has nothing to open for this project resolves to
 * null and is not shown (never a placeholder).
 *
 * Adding a mode (Rooms P2.9, Activity P2.4, Brain P2.3) is one entry in `PROJECT_MODES` (plus its
 * key in `ProjectModeKey`, and, for an inline mode, its body in the hub).
 *
 * "3D" is not a mode: it is the Plan viewer's own "3D" tab (`PlanScreens.tsx` renders `PlanIso`
 * under `tab === 'iso'`), so Plan opens it.
 */
export type ProjectModeKey =
  | 'brief'
  | 'board'
  | 'plan'
  | 'rooms'
  | 'drawings'
  | 'estimate'
  | 'materials'
  | 'approvals'
  | 'files'
  | 'canvas'
  | 'execution'
  | 'brain';

export type ModeTarget = { kind: 'inline' } | { kind: 'route'; href: string };

/** What the hub already knows about the project when it draws the bar. */
export interface ProjectModeContext {
  projectId: string;
  /** The project's plans (`GET /home-projects/:id`), null while unknown. */
  planIds: string[] | null;
  /** The professional jobs linked to the project (`GET /home-projects/:id/jobs`), null while unknown. */
  jobs: HomeProjectJob[] | null;
  /**
   * The board ids saved to the project (project spine assets of kind `board`), null when the
   * spine is off or not loaded: without the spine a board is not tied to a home project.
   */
  boardIds: string[] | null;
  /** `features.project_spine`: the project's files list (HP-02) exists only with it on. */
  spine: boolean;
  /** `features.canvas_phone`: the free canvas (G-17) opens on this phone. */
  canvas?: boolean;
  /** `features.phone_plan_edit`: a plan's drawing issues open on this phone (067). */
  drawings?: boolean;
}

export interface ProjectMode {
  key: ProjectModeKey;
  label: string;
  /** The supporting line in the More sheet (007). */
  sub: (ctx: ProjectModeContext) => string;
  icon: IconName;
  /** In the bar itself, or in the More sheet. */
  placement: 'bar' | 'more';
  target: (ctx: ProjectModeContext) => ModeTarget | null;
}

const MODE_COPY_EN = {
  /** The bar's mode names (P3.1: read through getters below so a locale change shows). */
  labels: {
    board: 'Board',
    brief: 'Brief',
    plan: 'Plan',
    estimate: 'Quote',
    files: 'Files',
    execution: 'Milestones',
  },
  barLabel: 'Project modes',
  more: 'More',
  planSub: 'The plan and its 3D view',
  boardSub: 'Saved ideas for this project',
  briefSub: 'What the home needs',
  estimateSub: (name: string | null) => (name ? `From ${name}` : 'From your professional'),
  /** 007: a change the two agree on makes a new version, so this is the total up to now. */
  estimateAgreed: (amount: string) => `${amount} agreed so far`,
  filesSub: 'Uploads, designs and photos',
  executionSub: 'The stages you agreed, with dates and photos',
  canvas: 'Moodboards',
  canvasSub: 'Arrange photos, notes and text on a free page',
  brain: 'Project Brain',
  brainSub: 'What this project knows, and where each fact came from',
  rooms: 'Rooms',
  roomsSub: 'The rooms on the current plan',
  drawings: 'Drawings',
  drawingsSub: 'Sheets for the people building it',
  materials: 'Materials',
  materialsSub: 'What the plan needs, listed by material',
  approvals: 'Approvals',
  approvalsSub: 'What waits for a yes, and what was decided',
} as const;

/** P3.1 (115): Hindi needs a native speaker's review before it is switched on (TODO(P3.1-hi-review)). */
export const MODE_COPY = localised({
  en: MODE_COPY_EN,
  hi: {
    labels: {
      board: 'बोर्ड',
      brief: 'ज़रूरतें',
      plan: 'नक्शा',
      estimate: 'अनुमान',
      files: 'फ़ाइलें',
      execution: 'काम के चरण',
    },
    barLabel: 'प्रोजेक्ट के हिस्से',
    more: 'और',
    planSub: 'नक्शा और उसका 3D रूप',
    boardSub: 'इस प्रोजेक्ट के लिए सहेजे गए आइडिया',
    briefSub: 'घर को क्या चाहिए',
    estimateSub: (name: string | null) => (name ? `${name} से` : 'आपके प्रोफ़ेशनल से'),
    estimateAgreed: (amount: string) => `अब तक ${amount} पर सहमति`,
    filesSub: 'अपलोड, डिज़ाइन और फ़ोटो',
    executionSub: 'तय किए गए चरण, तारीख़ों और फ़ोटो के साथ',
    canvas: 'मूडबोर्ड',
    canvasSub: 'फ़ोटो, नोट और शब्द एक खुले पन्ने पर सजाएँ',
    brainSub: 'यह प्रोजेक्ट क्या जानता है, और हर बात कहाँ से आई',
    rooms: 'कमरे',
    roomsSub: 'मौजूदा नक्शे के कमरे',
    drawings: 'ड्रॉइंग',
    drawingsSub: 'बनाने वालों के लिए शीट',
    materials: 'सामग्री',
    materialsSub: 'नक्शे में क्या-क्या लगेगा, सामग्री के हिसाब से',
    approvals: 'मंज़ूरियाँ',
    approvalsSub: 'किसकी मंज़ूरी बाकी है और क्या तय हुआ',
  },
});

const STATUS_RANK: Record<ProjectStatus, number> = {
  active: 0,
  handover: 1,
  proposed: 2,
  closed: 3,
  cancelled: 4,
};

/** The job the Estimate mode opens: the live one first, then the most recently changed. */
export function primaryJob(
  jobs: HomeProjectJob[] | null,
  needAccepted = false,
): HomeProjectJob | null {
  const list = (jobs ?? []).filter((j) => !needAccepted || j.accepted_estimate_version !== null);
  if (list.length === 0) return null;
  return [...list].sort(
    (a, b) =>
      STATUS_RANK[a.status] - STATUS_RANK[b.status] || b.updated_at.localeCompare(a.updated_at),
  )[0]!;
}

const enc = encodeURIComponent;

export const PROJECT_MODES: readonly ProjectMode[] = [
  {
    key: 'board',
    get label() {
      return MODE_COPY.labels.board;
    },
    icon: 'dashboard',
    placement: 'bar',
    sub: () => MODE_COPY.boardSub,
    target: (c) => {
      if (!c.boardIds || c.boardIds.length === 0) return null;
      return {
        kind: 'route',
        href: c.boardIds.length === 1 ? `/boards/${enc(c.boardIds[0]!)}` : '/boards',
      };
    },
  },
  {
    key: 'brief',
    get label() {
      return MODE_COPY.labels.brief;
    },
    icon: 'document',
    placement: 'bar',
    sub: () => MODE_COPY.briefSub,
    target: () => ({ kind: 'inline' }),
  },
  {
    key: 'plan',
    get label() {
      return MODE_COPY.labels.plan;
    },
    icon: 'plan-view',
    placement: 'bar',
    sub: () => MODE_COPY.planSub,
    // One plan opens its viewer; none or several open "Your home plans", grouped by project, with
    // its own empty state.
    target: (c) => ({
      kind: 'route',
      href: c.planIds?.length === 1 ? `/plans/${enc(c.planIds[0]!)}` : '/plans',
    }),
  },
  {
    // P2.9 (004, 005, 008 to 010, 014): the current plan's rooms, inside the hub. Offered once the
    // project's plans are known; a project with no plan shows the Rooms view's own empty state.
    key: 'rooms',
    get label() {
      return MODE_COPY.rooms;
    },
    icon: 'room-boundary',
    placement: 'bar',
    sub: () => MODE_COPY.roomsSub,
    target: (c) => (c.planIds === null ? null : { kind: 'inline' }),
  },
  {
    // 007 V4, 067: the one plan's drawing issues. With several plans the drawings are reached from
    // the plan itself, so this never opens the wrong one.
    key: 'drawings',
    get label() {
      return MODE_COPY.drawings;
    },
    icon: 'drawing-set',
    placement: 'more',
    sub: () => MODE_COPY.drawingsSub,
    target: (c) =>
      c.drawings && c.planIds?.length === 1
        ? { kind: 'route', href: `/plans/drawings/${enc(c.planIds[0]!)}` }
        : null,
  },
  {
    key: 'estimate',
    get label() {
      return MODE_COPY.labels.estimate;
    },
    icon: 'estimate',
    placement: 'more',
    sub: (c) => {
      const j = primaryJob(c.jobs);
      // Null for anyone who is not party to the job, and before anything is accepted.
      return j?.agreed_total_paise
        ? MODE_COPY.estimateAgreed(inr(j.agreed_total_paise))
        : MODE_COPY.estimateSub(j?.professional_name ?? null);
    },
    target: (c) => {
      const j = primaryJob(c.jobs);
      return j ? { kind: 'route', href: jobHref(j.id) } : null;
    },
  },
  {
    // 007: the materials the one plan counts, on that plan's own By material list. With several
    // plans they are reached from each plan, so this never opens the wrong one.
    key: 'materials',
    get label() {
      return MODE_COPY.materials;
    },
    icon: 'material-masonry',
    placement: 'more',
    sub: () => MODE_COPY.materialsSub,
    target: (c) =>
      c.planIds?.length === 1
        ? { kind: 'route', href: `/plans/${enc(c.planIds[0]!)}?tab=estimate&by=material` }
        : null,
  },
  {
    // 007 V6: the approvals inbox. No count here: a job's `waiting_count` also holds fixed snags,
    // which the inbox does not list, so the two numbers would disagree.
    key: 'approvals',
    get label() {
      return MODE_COPY.approvals;
    },
    icon: 'check',
    placement: 'more',
    sub: () => MODE_COPY.approvalsSub,
    target: (c) => (primaryJob(c.jobs) ? { kind: 'route', href: '/approvals' } : null),
  },
  {
    key: 'files',
    get label() {
      return MODE_COPY.labels.files;
    },
    icon: 'library',
    placement: 'more',
    sub: () => MODE_COPY.filesSub,
    target: (c) =>
      c.spine ? { kind: 'route', href: projectHref(c.projectId, { view: 'files' }) } : null,
  },
  {
    // G-17: the project's free canvases. The phone could open one, but nothing here led to one.
    key: 'canvas',
    get label() {
      return MODE_COPY.canvas;
    },
    icon: 'layers',
    placement: 'more',
    sub: () => MODE_COPY.canvasSub,
    target: (c) =>
      c.canvas ? { kind: 'route', href: `/canvases?project=${enc(c.projectId)}` } : null,
  },
  {
    key: 'execution',
    get label() {
      return MODE_COPY.labels.execution;
    },
    icon: 'checklist',
    placement: 'more',
    sub: () => MODE_COPY.executionSub,
    target: (c) => {
      const j = primaryJob(c.jobs, true);
      return j ? { kind: 'route', href: jobHref(j.id, ['milestones']) } : null;
    },
  },
  {
    // P2.3 (027): a sheet over the hub, read by every member; always offered (a project with
    // nothing yet shows the Brain's own empty state).
    key: 'brain',
    get label() {
      return MODE_COPY.brain;
    },
    icon: 'project',
    placement: 'more',
    sub: () => MODE_COPY.brainSub,
    target: () => ({ kind: 'inline' }),
  },
];

export interface ResolvedMode {
  mode: ProjectMode;
  target: ModeTarget;
}

/** The modes this project can open, split into the bar and the More sheet, in list order. */
export function resolveModes(
  ctx: ProjectModeContext,
  modes: readonly ProjectMode[] = PROJECT_MODES,
): { bar: ResolvedMode[]; more: ResolvedMode[] } {
  const bar: ResolvedMode[] = [];
  const more: ResolvedMode[] = [];
  for (const mode of modes) {
    const target = mode.target(ctx);
    if (!target) continue;
    (mode.placement === 'bar' ? bar : more).push({ mode, target });
  }
  return { bar, more };
}
