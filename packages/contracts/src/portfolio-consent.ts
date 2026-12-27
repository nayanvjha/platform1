import { RoomType } from './portfolio';
import { PORTFOLIO_SCOPE_MAX, PortfolioScope } from './portfolio-import';
import { ProBudgetBand } from './professionals';
import { z } from './zod';

const isoInstant = z.iso.datetime({ offset: false });
const id = z.uuid();

/**
 * P2.6 design parity (screens 092 and 093): a professional asks the homeowner of one of their jobs
 * whether a portfolio project made from that job may be shown in their Tatva portfolio. The
 * homeowner agrees or declines, and may withdraw later, which hides the project. Behind
 * `features.portfolio_consent` (off everywhere until counsel reads the wording); every route
 * answers 404 while it is off.
 *
 * A request freezes what was asked: the photos, title, description, room and year. An edit to the
 * portfolio project afterwards makes the request stale (`content_current` false): it can no longer
 * be agreed to, and publishing needs a fresh ask. Nothing here carries the homeowner's name, phone
 * number or address to anyone but the homeowner.
 */

/**
 * The version of the agreement words the app shows. DRAFT: counsel has not read them. A new
 * version is a new value; the server refuses a decision made on any other version.
 */
export const PORTFOLIO_CONSENT_WORDING_VERSION = 'draft-counsel-2026-12-13';

/** The agreement as the homeowner reads it (092: "What you are agreeing to"). DRAFT wording. */
export function portfolioConsentAgreement(professionalName: string): string {
  return (
    `I agree that ${professionalName} may show these photos and words in their Tatva portfolio. ` +
    'My name and address are not shown. I can withdraw this at any time, which hides it.'
  );
}

export const PortfolioConsentStatus = z.enum([
  'pending',
  'granted',
  'declined',
  'revoked',
  'cancelled',
]);
export type PortfolioConsentStatus = z.infer<typeof PortfolioConsentStatus>;

/** The professional asks for one of their own jobs (a `projects` row they are the professional of). */
export const PortfolioConsentRequestInput = z.object({ project_id: id }).strict();
export type PortfolioConsentRequestInput = z.infer<typeof PortfolioConsentRequestInput>;

const decidedTimes = {
  requested_at: isoInstant,
  granted_at: isoInstant.nullable(),
  declined_at: isoInstant.nullable(),
  revoked_at: isoInstant.nullable(),
  cancelled_at: isoInstant.nullable(),
};

/** One request as its professional sees it, newest first on the portfolio project. */
export const PortfolioConsentOwn = z
  .object({
    id,
    portfolio_project_id: id,
    project_id: id.nullable(),
    /** The job's title as the professional knows it; null once the job is gone. */
    project_title: z.string().max(80).nullable(),
    status: PortfolioConsentStatus,
    /** The portfolio project still shows exactly what was asked (photos and words). */
    content_current: z.boolean(),
    ...decidedTimes,
  })
  .strict();
export type PortfolioConsentOwn = z.infer<typeof PortfolioConsentOwn>;

export const PORTFOLIO_CONSENT_LIST_MAX = 50;

export const PortfolioConsentOwnList = z
  .object({ data: z.array(PortfolioConsentOwn).max(PORTFOLIO_CONSENT_LIST_MAX) })
  .strict();
export type PortfolioConsentOwnList = z.infer<typeof PortfolioConsentOwnList>;

/**
 * HZ-04 section 6: the professional's portfolio projects still waiting for the client's answer, on a
 * route of its own (the portfolio list is read strictly by installed apps). A request the project
 * no longer matches waits for nothing, so it is left out.
 */
export const PortfolioConsentWaitingList = z
  .object({
    data: z
      .array(z.object({ portfolio_project_id: id, requested_at: isoInstant }).strict())
      .max(PORTFOLIO_CONSENT_LIST_MAX),
  })
  .strict();
export type PortfolioConsentWaitingList = z.infer<typeof PortfolioConsentWaitingList>;

/** One request in the homeowner's list (Privacy, "Portfolio requests"), newest first. */
export const PortfolioConsentSummary = z
  .object({
    id,
    status: PortfolioConsentStatus,
    professional_name: z.string().min(1).max(120),
    /** The portfolio project's title; null when the professional deleted it. */
    title: z.string().max(80).nullable(),
    requested_at: isoInstant,
  })
  .strict();
export type PortfolioConsentSummary = z.infer<typeof PortfolioConsentSummary>;

export const PortfolioConsentList = z
  .object({ data: z.array(PortfolioConsentSummary).max(PORTFOLIO_CONSENT_LIST_MAX) })
  .strict();
export type PortfolioConsentList = z.infer<typeof PortfolioConsentList>;

/** A photo of the request: ready images only, a 5-minute signed link for this homeowner only. */
export const PortfolioConsentImage = z
  .object({
    id,
    thumb_url: z.string().nullable(),
    display_url: z.string().nullable(),
    caption: z.string().max(300).nullable(),
  })
  .strict();
export type PortfolioConsentImage = z.infer<typeof PortfolioConsentImage>;

/** What the professional wants to show (092's photos, title, room, year and words). */
export const PortfolioConsentContent = z
  .object({
    title: z.string().max(80),
    room_type: RoomType.nullable(),
    year: z.number().int().nullable(),
    /** The area the portfolio names publicly (a locality, never an address). */
    locality: z.string().max(120).nullable(),
    description: z.string().max(600).nullable(),
    /** The professional marked the photos as edited with Tatva AI. */
    ai_edited: z.boolean(),
    images: z.array(PortfolioConsentImage).max(20),
    /** Job facts, sent only when the project has them. */
    area_sqft: z.number().int().optional(),
    budget_band: ProBudgetBand.optional(),
    scope: z.array(PortfolioScope).min(1).max(PORTFOLIO_SCOPE_MAX).optional(),
  })
  .strict();
export type PortfolioConsentContent = z.infer<typeof PortfolioConsentContent>;

/** 092 and 093: one request as the homeowner reads it, with the agreement words and what they may do. */
export const PortfolioConsentDetail = z
  .object({
    id,
    status: PortfolioConsentStatus,
    professional_name: z.string().min(1).max(120),
    /**
     * Null when the portfolio project is gone or no longer shows what was asked (the professional
     * edited or deleted it); such a request can no longer be agreed to.
     */
    content: PortfolioConsentContent.nullable(),
    agreement: z.object({ version: z.string().min(1).max(64), text: z.string().min(1) }).strict(),
    can: z.object({ grant: z.boolean(), decline: z.boolean(), withdraw: z.boolean() }).strict(),
    ...decidedTimes,
  })
  .strict();
export type PortfolioConsentDetail = z.infer<typeof PortfolioConsentDetail>;

/**
 * The homeowner's answer. `wording_version` is the version the screen showed: a decision made on
 * words that are no longer current is refused (409 INVALID_STATE, rule `wording_changed`).
 */
export const PortfolioConsentDecision = z
  .object({
    decision: z.enum(['grant', 'decline', 'withdraw']),
    wording_version: z.string().min(1).max(64),
  })
  .strict();
export type PortfolioConsentDecision = z.infer<typeof PortfolioConsentDecision>;
