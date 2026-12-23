import { z, type ZodType } from 'zod';
import { dropCache, readCache, writeCache } from '../offline-cache';

/**
 * Pages that stay readable without a connection. The last good answer of each read below is kept,
 * and the request layer hands it back only when the phone is offline, so a project, a product or a
 * job opens as it was last seen instead of blank. Reads with their own offline copy and its "Last
 * updated" line (the Home lists, boards, plans, room designs, job activity) are not listed here.
 *
 * Structured reads use the same 24-hour file copies as `offline-cache`: they belong to one account
 * and are deleted on sign-out. What people wrote to each other is kept in memory only, so it is
 * never on the phone's storage and is gone when the app closes.
 */
const ID = '[0-9a-fA-F-]{36}';
const QUERY = '(\\?.*)?';
const path = (shape: string) => new RegExp(`^${shape}${QUERY}$`);

const ON_PHONE = [
  path(
    `/home-projects/${ID}(/(people|steps|jobs|approvals|requirements|members|assets|journey|brain-panel))?`,
  ),
  // INT-05: the quotes last compared, by the same jobs in the same order.
  path(`/home-projects/${ID}/quotes/compare`),
  path(`/ideas/${ID}(/related)?`),
  path(`/catalogue/items/${ID}`),
  // MB-06: the first page of products, and what is on a moodboard, for the moodboard's own sheet.
  /^\/catalogue\/browse$/,
  // MB-05: the ready palettes work without a connection.
  path('/canvas/palettes'),
  // MB-02: the templates seen before can be looked at without a connection.
  /^\/canvas\/templates$/,
  path(`/canvas/templates/${ID}`),
  path(`/canvas/documents/${ID}/products`),
  path(
    `/projects/${ID}(/(milestones|estimates|estimates/\\d+(/document)?|start-checklist|issues|handover|closure|evidence))?`,
  ),
  path('/me/portfolio-consents'),
  // UX-03: the Projects tab's lists (HP-01), so the homes are there offline instead of an error.
  path('/me/projects'),
  path('/home-projects'),
];
const IN_MEMORY = [path(`/conversations/${ID}(/messages)?`)];

const IN_MEMORY_MAX = 40;
const memory = new Map<string, unknown>();
/** Whose words `memory` holds: another session never reads them. */
let owner: string | null = null;

const own = (token: string | null) => {
  if (token !== owner) memory.clear();
  owner = token;
};
const key = (at: string) => `kept:${at}`;

export const keptReads = {
  write(at: string, payload: unknown, token: string | null): void {
    if (!token) return;
    if (ON_PHONE.some((r) => r.test(at))) writeCache(key(at), { at, payload });
    else if (IN_MEMORY.some((r) => r.test(at))) {
      own(token);
      memory.delete(at);
      memory.set(at, payload);
      if (memory.size > IN_MEMORY_MAX) memory.delete(memory.keys().next().value!);
    }
  },
  /** The server says this is gone or no longer theirs: the copy goes too. */
  drop(at: string): void {
    memory.delete(at);
    if (ON_PHONE.some((r) => r.test(at))) dropCache(key(at));
  },
  /** The kept answer, or null when nothing was kept or it no longer fits the contract. */
  async read<T>(at: string, schema: ZodType<T>, token: string | null): Promise<T | null> {
    if (!token) return null;
    if (ON_PHONE.some((r) => r.test(at))) {
      // The path is kept inside too: two paths can never be mistaken for each other.
      const copy = await readCache(key(at), z.object({ at: z.literal(at), payload: schema }));
      return copy ? (copy.value as { payload: T }).payload : null;
    }
    own(token);
    const parsed = memory.has(at) ? schema.safeParse(memory.get(at)) : null;
    return parsed?.success ? parsed.data : null;
  },
};

export type KeptReads = typeof keptReads;
