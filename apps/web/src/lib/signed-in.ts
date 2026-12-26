import { CSRF_COOKIE, CSRF_HEADER, MEMBER_SESSION_COOKIE } from '@tatva/contracts';
import { cookies } from 'next/headers';
import type { ZodType } from 'zod';
import { publicOrigin, publicPost, publicRead, type PublicRead } from './public-api';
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

/**
 * The same for the searches whose text travels in the body. The API checks a cookie request that is
 * not a GET for its origin and its CSRF pair, so this site's origin and the member's own pair go
 * with it. Without the pair, or when the API refuses it, the search is the guest's. Searches only:
 * nothing that changes data is sent this way.
 */
export async function visitorPost<T>(
  path: '/studio/search' | '/professionals/search' | '/professionals/directory',
  body: unknown,
  schema: ZodType<T>,
): Promise<PublicRead<T>> {
  const jar = await cookies();
  const session = jar.get(MEMBER_SESSION_COOKIE)?.value;
  const csrf = jar.get(CSRF_COOKIE)?.value;
  if (!session || !csrf) return publicPost(path, body, schema);
  const res = await publicPost(path, body, schema, {
    cookie: `${MEMBER_SESSION_COOKIE}=${session}; ${CSRF_COOKIE}=${csrf}`,
    [CSRF_HEADER]: csrf,
    origin: publicOrigin(),
  });
  return res.kind === 'failed' && res.status === 403 ? publicPost(path, body, schema) : res;
}
