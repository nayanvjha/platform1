import { createHash } from 'node:crypto';
import type { SqlRunner } from './portfolio-hold';

/**
 * What a homeowner agrees to for a portfolio project, and whether that agreement still stands.
 * Every path that can make a project public reads it from here: the publish route, the public
 * proof and both staff restores.
 */

/** The parts of a portfolio project a homeowner agrees to. */
export interface ConsentContentFacts {
  title: string;
  description: string | null;
  roomType: string | null;
  year: number | null;
  localityId: string | null;
  aiEdited: boolean;
  images: { id: string; caption: string | null }[];
  areaSqft?: number | null;
  budgetBand?: string | null;
  scope?: readonly string[] | null;
}

/**
 * sha256 over a stable JSON of the facts; image and scope order do not count, captions do. Job
 * facts left empty are left out, so a request made for a project without them keeps its hash.
 */
export function consentContentSha256(f: ConsentContentFacts): string {
  const images = [...f.images]
    .map((i) => [i.id, i.caption ?? null] as const)
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const stable = JSON.stringify({
    t: f.title,
    d: f.description ?? null,
    r: f.roomType ?? null,
    y: f.year ?? null,
    l: f.localityId ?? null,
    a: f.aiEdited,
    i: images,
    ...(f.areaSqft != null ? { s: f.areaSqft } : {}),
    ...(f.budgetBand != null ? { b: f.budgetBand } : {}),
    ...(f.scope?.length ? { c: [...f.scope].sort() } : {}),
  });
  return createHash('sha256').update(stable).digest('hex');
}

/**
 * May this project be public as it stands now? A project imported from a job needs a granted
 * consent for that job and this very content. A hand-made one needs nothing unless its homeowner
 * was asked, and then the answer must be a current yes. The caller holds the project row lock when
 * it goes on to publish.
 */
export async function consentAllowsPublic(run: SqlRunner, projectId: string): Promise<boolean> {
  const [p] = await run(
    `SELECT title, description, room_type::text AS room_type, year, locality_id, ai_edited,
            area_sqft, job_budget_band, scope, source_job_id
       FROM portfolio_projects WHERE id = $1`,
    [projectId],
  );
  if (!p) return false;
  const [latest] = await run(
    `SELECT status, project_id, content_sha256 FROM portfolio_consents
      WHERE portfolio_project_id = $1 AND status <> 'cancelled'
      ORDER BY requested_at DESC, id DESC LIMIT 1`,
    [projectId],
  );
  const job = p.source_job_id as string | null;
  if (!latest) return job === null;
  if (latest.status !== 'granted' || (job !== null && latest.project_id !== job)) return false;
  const images = (await run(`SELECT id, caption FROM portfolio_images WHERE project_id = $1`, [
    projectId,
  ])) as unknown as ConsentContentFacts['images'];
  return (
    latest.content_sha256 ===
    consentContentSha256({
      title: p.title as string,
      description: p.description as string | null,
      roomType: p.room_type as string | null,
      year: p.year as number | null,
      localityId: p.locality_id as string | null,
      aiEdited: p.ai_edited as boolean,
      images,
      areaSqft: p.area_sqft as number | null,
      budgetBand: p.job_budget_band as string | null,
      scope: p.scope as string[],
    })
  );
}
