import { Me } from '@tatva/contracts';
import type { MemberRole } from './site-nav';

/**
 * UX-08: who the member shell is drawn for, read on the server with the visitor's own cookie (never
 * cached, never logged). Any failure draws the homeowner's navigation; the API still decides what
 * each page may read.
 */
export async function memberRole(cookieHeader: string): Promise<MemberRole> {
  const base = process.env.API_INTERNAL_URL;
  if (!base) return 'homeowner';
  try {
    const res = await fetch(`${base}/api/v1/me`, {
      headers: { cookie: cookieHeader, accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return 'homeowner';
    const me = Me.safeParse(await res.json());
    return me.success && me.data.active_role === 'professional' ? 'professional' : 'homeowner';
  } catch {
    return 'homeowner';
  }
}
