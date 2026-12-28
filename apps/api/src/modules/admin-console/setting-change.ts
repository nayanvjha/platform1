/**
 * QA-09 section 6: what one settings change did, in a line for the audit page: "mvx_pro_claims: off
 * to on" for the feature switches, and only the setting's name for anything else (its values can be
 * long, and some are limits staff read on their own pages).
 */
type Stored = { key?: unknown; value?: unknown } | null;

const FLAGS_KEY = 'features.flags';
const overridesOf = (s: Stored): Record<string, unknown> =>
  (s?.value as { overrides?: Record<string, unknown> } | null | undefined)?.overrides ?? {};
const word = (v: unknown) => (v === true ? 'on' : v === false ? 'off' : 'not set');

export function settingChange(before: Stored, after: Stored): string | null {
  const key = typeof after?.key === 'string' ? after.key : null;
  if (!key) return null;
  if (key !== FLAGS_KEY) {
    const [a, b] = [before?.value, after?.value];
    return typeof a === 'boolean' && typeof b === 'boolean'
      ? `${key}: ${word(a)} to ${word(b)}`
      : key;
  }
  const [was, now] = [overridesOf(before), overridesOf(after)];
  const changed = [...new Set([...Object.keys(was), ...Object.keys(now)])]
    .filter((id) => was[id] !== now[id])
    .sort()
    .map((id) => `${id}: ${word(was[id])} to ${word(now[id])}`);
  return changed.length > 0 ? changed.join(', ') : key;
}
