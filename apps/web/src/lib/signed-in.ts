import { MEMBER_SESSION_COOKIE } from '@tatva/contracts';
import { cookies } from 'next/headers';
import type { ZodType } from 'zod';
import { publicRead, type PublicRead } from './public-api';
import type { SiteFeatures } from './site-features';

/**
 * Whether this visitor came with a member session, for controls a public page adds for members only.
 * It decides what is drawn; the API still checks the session on every call.
 */
export async function signedIn(features: Pick<SiteFeatures, 'signIn'>): Promise<boolean> {
  return features.signIn && !!(await cookies()).get(MEMBER_SESSION_COOKIE);
}

/**
 * PT-10 FR-3: a public list read as the member who asks, so what they reported or blocked stays out
 * of it. Only the session cookie travels, to our own API; without one it is the guest's read. Reading
 * the cookie keeps the page per request, so one member's page is never kept for another.
 */
export async function visitorRead<T>(path: string, schema: ZodType<T>): Promise<PublicRead<T>> {
  const session = (await cookies()).get(MEMBER_SESSION_COOKIE);
  return publicRead(
    path,
    schema,
    session ? { cookie: `${MEMBER_SESSION_COOKIE}=${session.value}` } : {},
  );
}
