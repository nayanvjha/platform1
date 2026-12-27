/**
 * UX-07: the one place that builds a link to a Project, a Job, a Room design or Portfolio work.
 * The route folders keep their old names (`home-projects`, `record`, `projects`), so installed
 * links and pushes still open; only this file knows them. `project-routes.test.ts` fails on a link
 * built by hand anywhere else.
 *
 * - Project: the home (`home_projects`).
 * - Job: work with a professional (`projects`).
 * - Room design: one room's design (`design_projects`).
 * - Portfolio work: a professional's past work (`portfolio_projects`).
 */
type Query = Record<string, string | number | null | undefined>;

const enc = encodeURIComponent;

function qs(query?: Query): string {
  const pairs = Object.entries(query ?? {}).filter(([, v]) => v !== undefined && v !== null);
  return pairs.length ? `?${pairs.map(([k, v]) => `${enc(k)}=${enc(String(v))}`).join('&')}` : '';
}

/** The Project hub; `view` opens it on a section, as `{ view: 'files' }`. */
export const projectHref = (id: string, query?: Query): `/home-projects/${string}` =>
  `/home-projects/${enc(id)}${qs(query)}`;

/** The quotes of a Project beside each other; `jobId` starts with one chosen. */
export const quotesHref = (id: string, jobId?: string): `/home-projects/quotes/${string}` =>
  `/home-projects/quotes/${enc(id)}${qs({ job: jobId })}`;

/** What happened on a Project; `name` titles the screen before the Project loads. */
export const projectActivityHref = (
  id: string,
  query?: Query,
): `/home-projects/activity/${string}` => `/home-projects/activity/${enc(id)}${qs(query)}`;

/** One saved thing on a Project. */
export const projectItemHref = (
  assetId: string,
  projectId: string,
): `/home-projects/item/${string}` =>
  `/home-projects/item/${enc(assetId)}?project=${enc(projectId)}`;

/** A Job, or one of its screens: `jobHref(id, ['milestones', milestoneId])`. */
export const jobHref = (
  id: string,
  screen: readonly (string | number)[] = [],
  query?: Query,
): `/record/${string}` =>
  `/record/${[id, ...screen].map((p) => enc(String(p))).join('/')}${qs(query)}`;

/**
 * The pages an alert opens, in order. A Job's page is told it came from an alert, so Back goes to
 * its Project; one of its screens (a stage, an issue) opens over the Job.
 */
export function alertPages(path: string): string[] {
  const m = /^\/record\/([0-9a-f-]{36})(\/[^?]+)?(?:\?(.*))?$/.exec(path);
  if (!m) return [path];
  if (m[2]) return [jobHref(m[1]!, [], { from: 'alert' }), path];
  return [`${path}${m[3] ? '&' : '?'}from=alert`];
}

/** Starting a Job from a conversation. */
export const startJobHref = (conversationId: string): `/record/new/${string}` =>
  `/record/new/${enc(conversationId)}`;

/** A room design. */
export const roomDesignHref = (id: string): `/design/${string}` => `/design/${enc(id)}`;

/** A professional's past work, by id; `image` opens it at a photo. */
export const portfolioWorkHref = (id: string, query?: Query): `/portfolio-projects/${string}` =>
  `/portfolio-projects/${enc(id)}${qs(query)}`;
