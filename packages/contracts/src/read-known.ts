import type { z } from './zod';

/**
 * Stored settings whose keys are names from a list that grows with each release (Tatva AI
 * capabilities, feature switches). The seeds of a new release write its names before its server is
 * up, and after a rollback the names stay. A server that does not know a name leaves it out; it must
 * not refuse the whole row, because these rows are read on most requests.
 *
 * Only these rows: in any other setting an unknown key may carry a restriction, and refusing is right.
 */
const NAME_LIST_SETTINGS: ReadonlySet<string> = new Set([
  'ai.capabilities',
  'ai.limits',
  'ai.routes',
  'ai.timeouts_ms',
  'ai.concurrency',
  'ai.reaper',
  'features.flags',
]);

/**
 * Reads one stored `settings` row. Unknown names in a name-list row are left out and reported to
 * `onUnknown`; any other fault is refused as before. Writes keep checking with the strict schema.
 */
export function readStoredSetting<T>(
  key: string,
  schema: z.ZodType<T>,
  value: unknown,
  onUnknown?: (names: string[]) => void,
): T {
  const first = schema.safeParse(value);
  if (first.success) return first.data;
  if (!NAME_LIST_SETTINGS.has(key)) throw first.error;
  const copy = structuredClone(value);
  const unknown: string[] = [];
  for (const issue of first.error.issues) {
    if (issue.code !== 'unrecognized_keys') continue;
    let at = copy as Record<PropertyKey, unknown>;
    for (const step of issue.path) at = at[step] as Record<PropertyKey, unknown>;
    for (const name of issue.keys) {
      Reflect.deleteProperty(at, name);
      unknown.push(name);
    }
  }
  const data = schema.parse(copy);
  onUnknown?.(unknown);
  return data;
}
