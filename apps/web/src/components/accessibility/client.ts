import { AccessibilityPrefs } from '@tatva/contracts';
import { forgetAccessibility, keepAccessibility, readKeptAccessibility } from '@/lib/accessibility';
import { memberFetch, type MemberResult } from '@/lib/member-api';

const PATH = '/me/accessibility-preferences';

export const saveAccessibility = (prefs: AccessibilityPrefs) =>
  memberFetch(PATH, AccessibilityPrefs, { method: 'PUT', body: prefs });

/**
 * SMC-29: brings this browser and the account together. A choice that never reached the account is
 * sent first; otherwise the account's record wins, so a change made on the phone arrives here.
 */
export async function syncAccessibility(): Promise<MemberResult<AccessibilityPrefs>> {
  const kept = readKeptAccessibility();
  const r = kept?.pending
    ? await saveAccessibility(kept.prefs)
    : await memberFetch(PATH, AccessibilityPrefs);
  // A slow answer never undoes a choice made, or a sign-out, while it was on its way.
  if (JSON.stringify(readKeptAccessibility()) !== JSON.stringify(kept)) return r;
  if (r.ok) keepAccessibility({ prefs: r.data, pending: false });
  else if (r.status === 401 || r.status === 404) forgetAccessibility();
  return r;
}
