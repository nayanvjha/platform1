import {
  type PortfolioConsentContent,
  portfolioJobFactsLine,
  type PortfolioScope,
  type ProBudgetBand,
} from '@tatva/contracts';
import { type ConsentContentFacts, consentContentSha256 } from '@tatva/db';
import { sql } from 'drizzle-orm';
import { ApiError } from '../../common/errors/api-error';
import type { LatestConsent } from './import-rules';
import type { LoadedProject, Runner } from './portfolio-views';

export { type ConsentContentFacts, consentContentSha256 };

/**
 * P2.6 design parity (screens 092 and 093): the rules shared by the consent routes and the publish
 * path. A request freezes what was asked as a hash of the words and the photos; the portfolio
 * project still matches the request while the hash of its current state is the same.
 */

/** The facts of a loaded portfolio project that a request freezes. */
export function contentFactsOf(lp: LoadedProject): ConsentContentFacts {
  return {
    title: lp.project.title,
    description: lp.project.description,
    roomType: lp.project.roomType,
    year: lp.project.year,
    localityId: lp.project.localityId,
    aiEdited: lp.project.aiEdited,
    images: lp.images.map((li) => ({ id: li.image.id, caption: li.image.caption })),
    areaSqft: lp.project.areaSqft,
    budgetBand: lp.project.jobBudgetBand,
    scope: lp.project.scope,
  };
}

/** The longest description an app built before the job facts reads (its schema is strict). */
const OLD_DESCRIPTION_MAX = 600;

type JobFactFields = Pick<PortfolioConsentContent, 'area_sqft' | 'budget_band' | 'scope'>;

/**
 * The job facts a request shows, in the shape this client reads. A client that lists
 * `consent_facts` gets the fields. An installed app from before them parses the answer strictly, so
 * it gets the same facts in words as the last line of the description: the homeowner always reads
 * everything they are asked to agree to. `complete` is false when that line does not fit, and then
 * this client may not be used to agree.
 */
export function consentFactsFor(
  readsFields: boolean,
  p: {
    description: string | null;
    areaSqft: number | null;
    jobBudgetBand: string | null;
    scope: readonly string[];
  },
): { description: string | null; fields: JobFactFields; complete: boolean } {
  const fields: JobFactFields = {
    ...(p.areaSqft !== null ? { area_sqft: p.areaSqft } : {}),
    ...(p.jobBudgetBand !== null ? { budget_band: p.jobBudgetBand as ProBudgetBand } : {}),
    ...(p.scope.length > 0 ? { scope: p.scope as PortfolioScope[] } : {}),
  };
  if (readsFields) return { description: p.description, fields, complete: true };
  const line = portfolioJobFactsLine(fields);
  if (line === null) return { description: p.description, fields: {}, complete: true };
  const words = p.description ? `${p.description}\n\n${line}` : line;
  return words.length <= OLD_DESCRIPTION_MAX
    ? { description: words, fields: {}, complete: true }
    : { description: p.description, fields: {}, complete: false };
}

/** Why a publish is refused because of a consent request, or null when nothing stands in the way. */
export type ConsentPublishBlock =
  | 'portfolio_consent_pending'
  | 'portfolio_consent_declined'
  | 'portfolio_consent_revoked'
  | 'portfolio_consent_changed';

/**
 * The latest request that was not taken back decides. No request at all: today's rule only
 * (`rights_confirmed`). Agreed: only while the project still shows what was agreed to. Applies
 * whether or not the switch is on, so turning it off never re-opens a declined or withdrawn
 * project.
 */
export async function consentPublishBlock(
  runner: Runner,
  portfolioProjectId: string,
  currentSha256: string,
): Promise<ConsentPublishBlock | null> {
  const [latest] = (await runner.execute(sql`
    SELECT status, content_sha256 FROM portfolio_consents
     WHERE portfolio_project_id = ${portfolioProjectId} AND status <> 'cancelled'
     ORDER BY requested_at DESC, id DESC
     LIMIT 1`)) as unknown as { status: string; content_sha256: string }[];
  if (!latest) return null;
  if (latest.status === 'pending') return 'portfolio_consent_pending';
  if (latest.status === 'declined') return 'portfolio_consent_declined';
  if (latest.status === 'revoked') return 'portfolio_consent_revoked';
  if (latest.content_sha256 !== currentSha256) return 'portfolio_consent_changed';
  return null;
}

/**
 * After an edit to a published portfolio project: while the homeowner's agreement stands (the
 * latest request not taken back is granted), the project may not drift from what they agreed to.
 * The edit is refused (409 `portfolio_consent_changed`) and its transaction rolls back; to change
 * the words or photos the professional moves the project to draft and asks again. A pending
 * request is not checked here: agreeing to it already needs the content to be current.
 */
export async function refuseDriftFromAgreement(runner: Runner, lp: LoadedProject): Promise<void> {
  if (lp.project.status !== 'published') return;
  const [latest] = (await runner.execute(sql`
    SELECT status, content_sha256 FROM portfolio_consents
     WHERE portfolio_project_id = ${lp.project.id} AND status <> 'cancelled'
     ORDER BY requested_at DESC, id DESC
     LIMIT 1`)) as unknown as { status: string; content_sha256: string }[];
  if (latest?.status !== 'granted') return;
  if (latest.content_sha256 === consentContentSha256(contentFactsOf(lp))) return;
  throw new ApiError('INVALID_STATE', { rule: 'portfolio_consent_changed' });
}

/** HZ-04: The latest consent request on a portfolio project that was not taken back. */
export async function latestConsent(
  runner: Runner,
  portfolioProjectId: string,
): Promise<LatestConsent | null> {
  const [row] = (await runner.execute(sql`
    SELECT status, project_id, content_sha256, declined_at FROM portfolio_consents
     WHERE portfolio_project_id = ${portfolioProjectId} AND status <> 'cancelled'
     ORDER BY requested_at DESC, id DESC
     LIMIT 1`)) as unknown as {
    status: LatestConsent['status'];
    project_id: string | null;
    content_sha256: string;
    declined_at: string | Date | null;
  }[];
  return row
    ? {
        status: row.status,
        projectId: row.project_id,
        contentSha256: row.content_sha256,
        declinedAt: row.declined_at ? new Date(row.declined_at) : null,
      }
    : null;
}
