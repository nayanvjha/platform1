import { Me } from '@tatva/contracts';
import { z } from 'zod';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { api, ApiError, NetworkError } from './api';
import { syncAccountLocale } from './account-locale';
import { dropKeptWork } from './kept-work';
import { clearBell } from './notifications';
import { unregisterDevice } from './push';
import { forgetBoardPeople } from './board-people';
import { forgetJobHeaders } from '@/components/project-record/job-header-cache';
import { readLaunch, setCacheScope, wipeCache, writeLaunch } from './offline-cache';
import { sessionStore } from './session/store';
import { signInFlow } from './sign-in-flow';

type AuthState =
  | { kind: 'loading' }
  /** `unreached`: a session is kept on the phone but the server could not be asked about it. */
  | { kind: 'signed_out'; unreached?: true }
  | { kind: 'signed_in'; me: Me };

/** How long to wait before asking about a kept session again, then every last one. */
const RESTORE_RETRY_MS = [1_000, 3_000, 15_000] as const;

/** How long the wordmark waits for the server before the account kept on this phone opens. */
export const RESTORE_SLOW_MS = 300;

interface AuthValue {
  state: AuthState;
  /** Store a new session token from OTP verify and adopt the returned account. */
  signIn: (token: string, me: Me) => Promise<void>;
  /** Replace the cached account after a server change (consent, name, role). */
  setMe: (me: Me) => void;
  /** Ends the session on the server (best effort) and clears the keychain. */
  signOut: () => Promise<void>;
  /** Clears local state when the server says the session or account is gone. */
  forget: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

/** Restores the session from the keychain on launch by asking GET /me (MVP-D-114). */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ kind: 'loading' });

  /** True until the kept session is settled one way or the other, or the person signs in or out. */
  const restoring = useRef(true);
  /** How often the account was replaced here, so an answer asked for before a change is not used. */
  const changes = useRef(0);

  useEffect(() => {
    restoring.current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settle = (next: AuthState) => {
      if (!restoring.current) return;
      restoring.current = false;
      clearTimeout(slow);
      setState(next);
    };
    /** Opens as the account last seen on this phone; the question to the server still stands. */
    const openKept = async () => {
      const kept = await readLaunch('me', Me);
      if (!kept || refused || !restoring.current) return false;
      setCacheScope(kept.id);
      setState((was) => (was.kind === 'signed_in' ? was : { kind: 'signed_in', me: kept }));
      return true;
    };
    let slow: ReturnType<typeof setTimeout> | undefined;
    // From the moment the session is refused, a kept copy still being read must not open.
    let refused = false;
    const restore = async (attempt: number) => {
      const token = await sessionStore.get();
      if (!token) return settle({ kind: 'signed_out' });
      if (!restoring.current) return;
      // QA-06: on a slow connection this answer alone took over a second, all of it on the wordmark.
      slow ??= setTimeout(() => void openKept(), RESTORE_SLOW_MS);
      const before = changes.current;
      try {
        const me = await api.request('/me', { schema: Me });
        if (!restoring.current) return;
        // Changed while this was on its way (a new name, say): the answer is older, so ask again.
        if (changes.current !== before) return void restore(attempt);
        // R-06: the offline copies are keyed per account, so the scope is set before any read.
        setCacheScope(me.id);
        writeLaunch('me', me);
        settle({ kind: 'signed_in', me });
      } catch (err) {
        if (!restoring.current) return;
        if (
          err instanceof ApiError &&
          (err.code === 'SESSION_EXPIRED' || err.code === 'UNAUTHENTICATED')
        ) {
          refused = true;
          clearTimeout(slow);
          await sessionStore.clear();
          // R-06: a refused session ends it just as sign-out does, and this path does NOT run
          // forget(), so the copies have to be dropped here too.
          wipeCache();
          setCacheScope(null);
          forgetJobHeaders();
          forgetBoardPeople();
          clearBell();
          // A-03 / Session expired: the next sign-in screen says so once.
          if (err.code === 'SESSION_EXPIRED') signInFlow.set({ sessionExpired: true });
          return settle({ kind: 'signed_out' });
        }
        // Offline or server trouble: keep the token and ask again. One failed request must not
        // show Welcome to someone who is signed in, so the first two waits stay on the wordmark.
        const last = RESTORE_RETRY_MS.length - 1;
        // No connection at all: open as the account last seen here, so what was kept can be read.
        // The session is still asked about below, and a refusal then signs out and wipes as usual.
        const opened = err instanceof NetworkError && (await openKept());
        if (!restoring.current) return;
        if (!opened && attempt >= last) {
          // Already open from the kept copy: a server in trouble must not throw the person out.
          setState((was) =>
            was.kind === 'signed_in' ? was : { kind: 'signed_out', unreached: true },
          );
        }
        timer = setTimeout(
          () => void restore(attempt + 1),
          RESTORE_RETRY_MS[Math.min(attempt, last)],
        );
      }
    };
    void restore(0);
    return () => {
      restoring.current = false;
      clearTimeout(timer);
      clearTimeout(slow);
    };
  }, []);

  const signIn = useCallback(async (token: string, me: Me) => {
    restoring.current = false;
    await sessionStore.set(token);
    // R-06: a fresh sign-in must never read the previous account's copies, so the scope moves
    // before anything is read, and the wipe below covers a sign-in that followed a crash.
    wipeCache();
    forgetBoardPeople();
    setCacheScope(me.id);
    writeLaunch('me', me);
    setState({ kind: 'signed_in', me });
  }, []);

  const setMe = useCallback((me: Me) => {
    changes.current += 1;
    // R-06, belt and braces: every caller today refreshes the same account after a consent, name,
    // role, locality or privacy change, so the scope is already right. Setting it anyway means a
    // future caller that swaps accounts cannot leave the cache pointed at the previous one.
    setCacheScope(me.id);
    writeLaunch('me', me);
    setState({ kind: 'signed_in', me });
  }, []);

  // UX-09: the language chosen on the account comes back on a new install.
  const signedIn = state.kind === 'signed_in' ? state.me : null;
  useEffect(() => {
    if (signedIn) void syncAccountLocale(signedIn);
  }, [signedIn]);

  const current = useRef(state);
  useEffect(() => {
    current.current = state;
  }, [state]);

  const forget = useCallback(async () => {
    restoring.current = false;
    // A-02 / Deletion scheduled note: shown once on Welcome after a deletion request signs out.
    const was = current.current;
    const deletionOn = was.kind === 'signed_in' ? was.me.deletion?.execute_after : null;
    if (deletionOn) signInFlow.set({ deletionOn });
    await sessionStore.clear();
    // 104: the in-memory job headers go with the session, so a second account on this phone never
    // sees the first one's job titles in a loading bar.
    forgetJobHeaders();
    forgetBoardPeople();
    // INT-08 FR-9: nor does the first one's unread number stay on the app icon.
    clearBell();
    // R-06: the copies on disk carry job titles, milestone and snag titles, people's names and
    // dates. They must not outlive the session, so they go too, and the scope is cleared.
    wipeCache();
    // G-17, D-A4-16: so do canvases, boards, unsent messages and site visits in the documents folder.
    dropKeptWork();
    setCacheScope(null);
    setState({ kind: 'signed_out' });
  }, []);

  const signOut = useCallback(async () => {
    // This phone stops getting pushes first, even if the logout call then fails (P11).
    await unregisterDevice();
    try {
      await api.request('/auth/logout', { method: 'POST', schema: NoContent });
    } catch {
      // Clearing the device is what matters; the server session expires on its own.
    }
    await forget();
  }, [forget]);

  const value = useMemo(
    () => ({ state, signIn, setMe, signOut, forget }),
    [state, signIn, setMe, signOut, forget],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** W0.04: the signed-in account's name, or null outside a session (an approval sheet names who approves). */
export function useSignedInName(): string | null {
  const value = useContext(AuthContext);
  return value?.state.kind === 'signed_in' ? value.state.me.name?.trim() || null : null;
}

/** AI3-12: the signed-in account's active role, or null outside a session (never throws). */
export function useActiveRole(): 'homeowner' | 'professional' | null {
  const value = useContext(AuthContext);
  return value?.state.kind === 'signed_in' ? (value.state.me.active_role ?? null) : null;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}

/** 204 responses carry no body. */
export const NoContent = z.undefined();
