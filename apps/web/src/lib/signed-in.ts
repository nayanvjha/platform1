import { MEMBER_SESSION_COOKIE } from '@tatva/contracts';
import { cookies } from 'next/headers';
import type { SiteFeatures } from './site-features';

/**
 * Whether this visitor came with a member session, for controls a public page adds for members only.
 * It decides what is drawn; the API still checks the session on every call.
 */
export async function signedIn(features: Pick<SiteFeatures, 'signIn'>): Promise<boolean> {
  return features.signIn && !!(await cookies()).get(MEMBER_SESSION_COOKIE);
}
