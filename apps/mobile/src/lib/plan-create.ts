import {
  GeneratePlanResult,
  HomeProjectDetail,
  PlanBriefReadResult,
  PlanDetail,
  type PlanBrief,
  type PlanScene,
} from '@tatva/contracts';
import { z } from 'zod';
import { api } from './api';
import { featureState, type Features } from './features';
import { answersFromForm, briefApi } from './project-brief';

/**
 * "Plan a new house" on the phone: describe the home, check the details, pick a layout, save it.
 *
 * The founder asked on 15 Dec 2026 for a new customer to create a project and design a home from
 * the phone, which ends "view only, make one on a laptop" (D-BF-1511) the way tracker decision 3
 * ended it for editing. The same routes as the web plan studio: the words are read by
 * `POST /plans/brief/read`, layouts come from the rule-based engine (`POST /plans/generate`), and
 * nothing is stored until the person picks one.
 */

/** Creating needs the engine's routes and the viewer the new plan opens in. */
export const planOnPhoneOn = (f: Features): boolean =>
  featureState(f, 'plan_generation') === 'on' && featureState(f, 'plan_app_viewer') === 'on';

const MM_PER_FT = 304.8;
export const ftToMm = (ft: number): number => Math.round(ft * MM_PER_FT);
/** Feet for a field: whole when it is whole, else one decimal. */
export const mmToFtText = (mm: number): string => String(Math.round((mm / MM_PER_FT) * 10) / 10);
/** The plot limits of the brief (3 m to 60 m), as the person types them. */
export const PLOT_MIN_FT = 10;
export const PLOT_MAX_FT = 196;

export function readFeet(text: string): number | null {
  const n = Number(text.trim());
  return text.trim() !== '' && Number.isFinite(n) && n >= PLOT_MIN_FT && n <= PLOT_MAX_FT
    ? n
    : null;
}

/** What the form holds. Plot sides stay as typed; the rest is the engine's own brief. */
export interface PlanForm {
  widthFt: string;
  depthFt: string;
  /** One home on one floor, or on two floors with a stair inside. */
  floors: 1 | 2;
  brief: PlanBrief;
}

export const BLANK_FORM: PlanForm = {
  widthFt: '',
  depthFt: '',
  floors: 1,
  brief: {
    home: 'independent_house',
    plot_width_mm: ftToMm(30),
    plot_depth_mm: ftToMm(50),
    facing: null,
    bedrooms: 2,
    bathrooms: 2,
    kitchen: 'closed',
    extras: [],
    priorities: [],
    vastu: false,
    budget: 'unknown',
  },
};

/**
 * Cars the person asked to park. The server's reader has no field for it, so the words would be
 * lost without a trace; the form shows the number for the person to correct.
 */
export function carsIn(text: string): number {
  if (!/\b(park(ing)?|garage|car porch)\b/i.test(text) || /\bno (car )?parking\b/i.test(text))
    return 0;
  return /\b(2|two) (car|cars|vehicles)\b/i.test(text) ? 2 : 1;
}

/** The form after the words were read: a field the person did not state keeps the blank value. */
export function formFromRead(read: PlanBriefReadResult, text: string): PlanForm {
  const told = (f: keyof PlanBriefReadResult['from_words']) => read.from_words[f] !== undefined;
  const cars = carsIn(text);
  const plot = told('plot');
  return {
    widthFt: plot ? mmToFtText(read.brief.plot_width_mm) : '',
    depthFt: plot ? mmToFtText(read.brief.plot_depth_mm) : '',
    floors: 1,
    brief: {
      ...read.brief,
      home: told('home') ? read.brief.home : BLANK_FORM.brief.home,
      facing: told('facing') ? read.brief.facing : null,
      ...(cars ? { parking_cars: cars } : {}),
    },
  };
}

/** The brief to send, or null while a plot side is missing or out of range. */
export function briefOf(form: PlanForm): PlanBrief | null {
  const w = readFeet(form.widthFt);
  const d = readFeet(form.depthFt);
  if (w === null || d === null) return null;
  const b: PlanBrief = { ...form.brief, plot_width_mm: ftToMm(w), plot_depth_mm: ftToMm(d) };
  if (form.floors === 1) return b;
  // Two floors: living, kitchen, the extras, the car and one bedroom below; the rest above.
  const { parking_cars, ...rest } = b;
  const bedrooms = Math.max(2, b.bedrooms);
  const bathrooms = Math.max(2, b.bathrooms);
  return {
    ...rest,
    bedrooms,
    bathrooms,
    kind: 'duplex',
    stair: 'internal',
    floors: [
      {
        bedrooms: 1,
        bathrooms: 1,
        kitchen: b.kitchen,
        extras: b.extras.filter((e) => e !== 'balcony'),
        ...(parking_cars ? { parking_cars } : {}),
      },
      {
        bedrooms: bedrooms - 1,
        bathrooms: bathrooms - 1,
        kitchen: 'none',
        extras: b.extras.filter((e) => e === 'balcony'),
        living: true,
      },
    ],
  };
}

export const planCreateApi = {
  read: (text: string) =>
    api.request('/plans/brief/read', {
      method: 'POST',
      body: { text },
      schema: PlanBriefReadResult,
    }),
  generate: (brief: PlanBrief) =>
    api.request('/plans/generate', { method: 'POST', body: { brief }, schema: GeneratePlanResult }),
  /**
   * Saves the picked layout into the project, or into a new one with this name. A new project whose
   * plan is refused is removed again, so a failed try never leaves an empty project behind.
   */
  save: async (
    scene: PlanScene,
    into: { projectId: string } | { projectName: string },
    /** What the person asked for: the project keeps it as its brief (029), and checks the plan by it. */
    brief?: PlanBrief,
  ): Promise<PlanDetail> => {
    const made =
      'projectId' in into
        ? null
        : await api.request('/home-projects', {
            method: 'POST',
            body: {
              name: into.projectName,
              ...(brief ? { brief, requirements: answersFromForm(brief) } : {}),
            },
            schema: HomeProjectDetail,
          });
    const project_id = 'projectId' in into ? into.projectId : made!.id;
    try {
      const plan = await api.request('/plans', {
        method: 'POST',
        body: { scene: { ...scene, reviews: [] }, project_id },
        schema: PlanDetail,
      });
      // The plan is what the person asked for; a brief that could not be kept never loses it.
      if (!made && brief) await briefApi.startFrom(project_id, brief).catch(() => undefined);
      return plan;
    } catch (e) {
      if (made)
        await api
          .request(`/home-projects/${encodeURIComponent(made.id)}`, {
            method: 'DELETE',
            schema: z.undefined(),
          })
          .catch(() => undefined);
      throw e;
    }
  },
};
