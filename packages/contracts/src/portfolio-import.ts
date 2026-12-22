import { ProBudgetBand } from './professionals';
import { z } from './zod';

/**
 * HZ-04 (TATVA-MVP-EXPERIENCE): portfolio job facts and import from a Tatva job. Behind
 * `features.mvx_portfolio_import`; every route here answers 404 while it is off.
 *
 * New routes and new shapes only: `PortfolioProjectDetail` and the public portfolio payloads are not
 * widened, so installed apps and the older web never meet a field they do not know.
 *
 * A project imported from a job publishes only while that job's homeowner has agreed to exactly what
 * it shows (`portfolio_consent`, which waits for counsel's wording). That rule holds whatever either
 * switch says: with `portfolio_consent` off an imported draft simply cannot be published yet.
 */

const id = z.uuid();
const isoInstant = z.iso.datetime({ offset: false });

/** Scope tags a professional may put on a project (at most five). Words a homeowner reads. */
export const PortfolioScope = z.enum([
  'full_home',
  'kitchen_only',
  'single_room',
  'renovation',
  'new_build',
  'furniture_only',
  'bathroom',
  'false_ceiling',
  'painting',
  'lighting',
]);
export type PortfolioScope = z.infer<typeof PortfolioScope>;

export const PORTFOLIO_SCOPE_LABELS = {
  full_home: 'Full home',
  kitchen_only: 'Kitchen only',
  single_room: 'Single room',
  renovation: 'Renovation',
  new_build: 'New build',
  furniture_only: 'Furniture only',
  bathroom: 'Bathroom',
  false_ceiling: 'False ceiling',
  painting: 'Painting',
  lighting: 'Lighting',
} as const satisfies Record<PortfolioScope, string>;

export const PORTFOLIO_SCOPE_MAX = 5;
export const PORTFOLIO_AREA_MIN = 50;
export const PORTFOLIO_AREA_MAX = 100_000;

/** The money band of a project, in the HZ-01 codes (`ProBudgetBand`). */
export const PORTFOLIO_BUDGET_LABELS = {
  under_5l: 'Under 5 lakh',
  '5_to_15l': '5 to 15 lakh',
  '15_to_40l': '15 to 40 lakh',
  '40l_plus': '40 lakh and above',
} as const satisfies Record<ProBudgetBand, string>;

/** Where an imported project stands on the way to being shown. */
export const PortfolioConsentStage = z.enum([
  /** Not imported from a job: the professional's own rights statement decides. */
  'not_needed',
  /** Imported; the client has not been asked yet (or the last ask was taken back). */
  'not_asked',
  'waiting',
  /** The client agreed and the project still shows what they agreed to. */
  'ready',
  /** The client agreed, but the words or photos changed since: ask again. */
  'stale',
  'declined',
  /** The client withdrew: the project is hidden. */
  'withdrawn',
]);
export type PortfolioConsentStage = z.infer<typeof PortfolioConsentStage>;

/**
 * GET /professionals/me/portfolio-projects/{id}/job-facts: the HZ-04 facts of one of the caller's
 * projects. A separate read so `PortfolioProjectDetail` is not widened.
 */
export const PortfolioJobFacts = z
  .object({
    area_sqft: z.number().int().min(PORTFOLIO_AREA_MIN).max(PORTFOLIO_AREA_MAX).nullable(),
    budget_band: ProBudgetBand.nullable(),
    scope: z.array(PortfolioScope).max(PORTFOLIO_SCOPE_MAX),
    /** The job it was imported from, as the professional knows it; null for a hand-made project. */
    source_job: z
      .object({ id, title: z.string().max(80), status: z.string().max(20) })
      .strict()
      .nullable(),
    consent_stage: PortfolioConsentStage,
    /** Shown publicly as "Done on Tatva" once published (imported from a job that exists). */
    done_on_tatva: z.boolean(),
  })
  .strict();
export type PortfolioJobFacts = z.infer<typeof PortfolioJobFacts>;

/** PATCH of the same route: any subset; null clears a value. */
export const PortfolioJobFactsPatch = z
  .object({
    area_sqft: z.number().int().min(PORTFOLIO_AREA_MIN).max(PORTFOLIO_AREA_MAX).nullable(),
    budget_band: ProBudgetBand.nullable(),
    scope: z
      .array(PortfolioScope)
      .max(PORTFOLIO_SCOPE_MAX)
      .refine((s) => new Set(s).size === s.length, 'duplicate scope'),
  })
  .partial()
  .strict()
  .refine((p) => Object.keys(p).length > 0, 'nothing to change');
export type PortfolioJobFactsPatch = z.infer<typeof PortfolioJobFactsPatch>;

/** One photo of a job that may be offered for import (never a Tatva AI concept, never auto-selected). */
export const ImportableJobPhoto = z
  .object({
    file_id: id,
    caption: z.string().max(200).nullable(),
    /** A short-lived signed thumbnail link for the picker; null while the photo is not ready. */
    thumb_url: z.url().nullable(),
    added_at: isoInstant,
  })
  .strict();
export type ImportableJobPhoto = z.infer<typeof ImportableJobPhoto>;

export const IMPORTABLE_PHOTOS_MAX = 60;

/** GET /professionals/me/importable-jobs: the caller's handed-over or closed jobs not yet imported. */
export const ImportableJob = z
  .object({
    id,
    title: z.string().max(80),
    status: z.enum(['handover', 'closed']),
    /** The job's locality name when the homeowner's home project has one; never an address. */
    city: z.string().max(80).nullable(),
    closed_at: isoInstant.nullable(),
    photo_count: z.number().int().min(0),
  })
  .strict();
export type ImportableJob = z.infer<typeof ImportableJob>;

export const ImportableJobList = z.object({ data: z.array(ImportableJob).max(100) }).strict();
export type ImportableJobList = z.infer<typeof ImportableJobList>;

/** GET /professionals/me/importable-jobs/{jobId}/photos. */
export const ImportableJobPhotoList = z
  .object({ data: z.array(ImportableJobPhoto).max(IMPORTABLE_PHOTOS_MAX) })
  .strict();
export type ImportableJobPhotoList = z.infer<typeof ImportableJobPhotoList>;

/**
 * POST /professionals/me/portfolio-projects/import: a draft from one job with the chosen photos.
 * The server copies each chosen photo into the professional's own portfolio file, so the homeowner's
 * own files and her account erasure are never tied to the portfolio.
 */
export const PortfolioImportInput = z
  .object({
    job_id: id,
    image_file_ids: z
      .array(id)
      .min(1)
      .max(20)
      .refine((s) => new Set(s).size === s.length, 'duplicate photo'),
    title: z.string().trim().min(3).max(80).optional(),
  })
  .strict();
export type PortfolioImportInput = z.infer<typeof PortfolioImportInput>;

/** The import answer: the new draft's id; the app then reads the project and its job facts. */
export const PortfolioImportResult = z
  .object({ portfolio_project_id: id, image_count: z.number().int().min(1).max(20) })
  .strict();
export type PortfolioImportResult = z.infer<typeof PortfolioImportResult>;

/**
 * GET /portfolio-projects/{id}/proof (public): "Done on Tatva" for a published project imported from
 * a job, with its year. Never a homeowner's name, phone, address or the job's title.
 */
export const PortfolioProof = z
  .object({
    done_on_tatva: z.boolean(),
    year: z.number().int().nullable(),
    area_sqft: z.number().int().nullable(),
    budget_band: ProBudgetBand.nullable(),
    scope: z.array(PortfolioScope).max(PORTFOLIO_SCOPE_MAX),
  })
  .strict();
export type PortfolioProof = z.infer<typeof PortfolioProof>;

/** The job facts in words, as the client reads them before agreeing; null when there are none. */
export function portfolioJobFactsLine(f: {
  area_sqft?: number | null;
  budget_band?: keyof typeof PORTFOLIO_BUDGET_LABELS | null;
  scope?: readonly PortfolioScope[];
}): string | null {
  const facts = [
    f.area_sqft != null ? `${f.area_sqft.toLocaleString('en-IN')} sq ft` : null,
    f.budget_band ? PORTFOLIO_BUDGET_LABELS[f.budget_band] : null,
    ...(f.scope ?? []).map((s) => PORTFOLIO_SCOPE_LABELS[s]),
  ].filter((x): x is string => x !== null);
  return facts.length > 0 ? facts.join(' · ') : null;
}
