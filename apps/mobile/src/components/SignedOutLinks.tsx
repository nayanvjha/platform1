import { router, usePathname, useSegments } from 'expo-router';
import { useEffect } from 'react';
import { useAuth } from '@/lib/auth';
import { signInFlow } from '@/lib/sign-in-flow';

/**
 * Route groups that hold only a member's own work. Pages a guest may browse (professionals, ideas,
 * products, shared boards and plans) are not here, and neither are groups with their own sign-in rule.
 */
const MEMBER_ONLY = new Set(['record', 'home-projects', 'notifications', 'approvals']);

/** Where to come back to after sign-in, or null when this page needs no session. */
export function signInReturn(segments: readonly string[], path: string): string | null {
  return MEMBER_ONLY.has(segments[0] ?? '') ? path : null;
}

/**
 * A link to a member's own page, opened while signed out or after the session ended, goes to sign-in
 * and then to that page, as a tapped notification already does. Without this the page reads
 * "Check your connection", which is not what is wrong.
 */
export function SignedOutLinks() {
  const { state } = useAuth();
  const to = signInReturn(useSegments(), usePathname());
  // A kept session the server could not be asked about is a connection problem, so the page says so.
  const signedOut = state.kind === 'signed_out' && !state.unreached;
  useEffect(() => {
    if (!signedOut || !to) return;
    signInFlow.startGated('Sign in', to);
    router.replace('/sign-in');
  }, [signedOut, to]);
  return null;
}
