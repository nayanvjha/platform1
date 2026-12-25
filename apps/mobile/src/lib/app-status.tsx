import { AppStatus, Me } from '@tatva/contracts';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import { api, NetworkError, onApiError } from './api';
import { offlineNow } from './connection';
import { openKeptFeatures } from './features';
import { readLaunch, writeLaunch } from './offline-cache';

/** How long a launch waits for the server before it opens on this phone's last answer. */
export const STATUS_SLOW_MS = 300;

export type AppStatusState =
  | { kind: 'loading' }
  /** `kept`: this phone's last answer, used because there is no connection. */
  | { kind: 'ready'; status: AppStatus; kept?: true }
  | { kind: 'error'; error: unknown };

function fetchStatus(): Promise<AppStatusState> {
  return api.request('/app/status', { schema: AppStatus }).then(
    (status): AppStatusState => {
      writeLaunch('status', status);
      return { kind: 'ready', status };
    },
    async (error: unknown): Promise<AppStatusState> => {
      const status = await keptStatus(error);
      return status ? { kind: 'ready', status, kept: true } : { kind: 'error', error };
    },
  );
}

/**
 * The last status, for someone already signed in here who opens the app with no connection: they go
 * on to what was kept for reading, under the offline strip. The version floor and maintenance in it
 * still hold. Everyone else, and a server that does not answer, keeps the A-15 screen.
 */
async function keptStatus(error: unknown): Promise<AppStatus | null> {
  if (!(error instanceof NetworkError) || !(await offlineNow())) return null;
  return lastStatus();
}

/** This phone's last answer, only for someone already signed in here. */
const lastStatus = async (): Promise<AppStatus | null> =>
  (await readLaunch('me', Me)) ? readLaunch('status', AppStatus) : null;

interface AppStatusValue {
  state: AppStatusState;
  /** Asks again and resolves with the new state (A-15 "Try again", A-23 "Check again"). */
  refresh: () => Promise<AppStatusState>;
}

const AppStatusContext = createContext<AppStatusValue | null>(null);

/**
 * One GET /app/status on launch and on every return to the foreground (A-23; the force-update
 * floor, MVP-D-118). A 503 MAINTENANCE from any other request asks again at once, so the
 * maintenance screen opens mid-session (global-states flow "While using the app"). Screens read
 * the shared result instead of fetching again.
 */
export function AppStatusProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppStatusState>({ kind: 'loading' });
  const active = useRef(true);

  const refresh = useCallback(
    () =>
      fetchStatus().then((next) => {
        if (active.current) setState(next);
        return next;
      }),
    [],
  );

  useEffect(() => {
    active.current = true;
    void refresh();
    void openKeptFeatures();
    // QA-06: on a slow connection this answer took over a second before anything opened. The app
    // opens on the last one meanwhile; the answer on its way still closes it for an update or
    // maintenance. An old maintenance notice is never shown before the server is heard.
    const slow = setTimeout(() => {
      void Promise.all([lastStatus(), openKeptFeatures()]).then(([status]) => {
        if (!active.current || !status || status.maintenance.enabled) return;
        setState((was) => (was.kind === 'loading' ? { kind: 'ready', status } : was));
      });
    }, STATUS_SLOW_MS);
    const sub = AppState.addEventListener('change', (appState) => {
      if (appState === 'active') void refresh();
    });
    const off = onApiError((err) => {
      if (err.code === 'MAINTENANCE') void refresh();
    });
    return () => {
      active.current = false;
      clearTimeout(slow);
      sub.remove();
      off();
    };
  }, [refresh]);

  return (
    <AppStatusContext.Provider value={{ state, refresh }}>{children}</AppStatusContext.Provider>
  );
}

export function useAppStatus(): AppStatusValue {
  const value = useContext(AppStatusContext);
  if (!value) throw new Error('useAppStatus must be used inside AppStatusProvider');
  return value;
}
