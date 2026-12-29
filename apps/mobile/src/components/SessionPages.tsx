import { useNavigationContainerRef } from 'expo-router';
import { useEffect, useRef } from 'react';
import { useAuth } from '@/lib/auth';

/**
 * When the member on this phone changes or signs out, every page they had open closes, and the app
 * starts again from its first page. Replacing the top page alone leaves the others under Back.
 * Signing in from a guest page changes nothing: there was no member before.
 */
export function SessionPages() {
  const { state } = useAuth();
  const nav = useNavigationContainerRef();
  const member =
    state.kind === 'signed_in' ? state.me.id : state.kind === 'signed_out' ? null : undefined;
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (member === undefined) return;
    const before = last.current;
    last.current = member;
    if (before === null || before === member) return;
    if (!nav.isReady()) return;
    // The router keeps the app's own stack inside a hidden root.
    const hidden = nav.getRootState().routes[0]?.name === '__root';
    const first = { index: 0, routes: [{ name: '(tabs)' }] };
    nav.resetRoot(hidden ? { index: 0, routes: [{ name: '__root', state: first }] } : first);
  }, [member, nav]);
  return null;
}
