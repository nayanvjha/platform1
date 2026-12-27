import { Me } from '@tatva/contracts';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { useEffect } from 'react';
import { Text } from 'react-native';
import { z } from 'zod';
import { baseMe } from '@/lib/testing/fixtures';
import { AuthProvider, RESTORE_SLOW_MS, useAuth } from './auth';
import { readCache, readLaunch, setCacheScope, writeCache, writeLaunch } from './offline-cache';

/**
 * R-06, the wiring. `offline-cache.test.ts` proves `wipeCache()` empties the cache; it does not
 * prove anything ever calls it. I checked: with the wipe deleted from `forget()` outright, all 3520
 * tests still passed, so the fix was only as good as my reading of the code. These tests fail if
 * either path that ends a session stops wiping.
 *
 * Both paths matter. `forget()` is sign-out. The other is the session-restore path, which clears
 * the token itself when the server refuses it and never calls `forget()`.
 */

const mockFiles = new Map<string, string>();
jest.mock('expo-file-system', () => {
  class File {
    name: string;
    constructor(_d: unknown, name: string) {
      this.name = name;
    }
    get exists() {
      return mockFiles.has(this.name);
    }
    create() {
      mockFiles.set(this.name, '');
    }
    write(s: string) {
      mockFiles.set(this.name, s);
    }
    text() {
      return Promise.resolve(mockFiles.get(this.name) ?? '');
    }
    delete() {
      mockFiles.delete(this.name);
    }
  }
  class Directory {
    list() {
      return [...mockFiles.keys()].map((n) => new File(null, n));
    }
  }
  return { Paths: { cache: {} }, File, Directory };
});

const stored = { token: null as string | null };
jest.mock('@/lib/session/store', () => ({
  sessionStore: {
    get: () => Promise.resolve(stored.token),
    set: (t: string) => {
      stored.token = t;
      return Promise.resolve();
    },
    clear: () => {
      stored.token = null;
      return Promise.resolve();
    },
  },
}));

jest.mock('@/lib/push', () => ({ unregisterDevice: () => Promise.resolve() }));

const meResult = {
  fail: null as string | null,
  me: null as unknown,
  /** Held until the test lets the server answer. */
  gate: null as Promise<void> | null,
  /** What each question is answered with, when it differs from `me`. */
  next: null as (() => unknown) | null,
};
/** jest allows a `mock`-prefixed name inside a factory; api.request is mocked, so this is unused. */
const mockNoContent = { parse: () => undefined };
jest.mock('@/lib/api', () => {
  class ApiError extends Error {
    code: string;
    status: number;
    details: Record<string, unknown> = {};
    constructor(code: string) {
      super(code);
      this.code = code;
      this.status = 401;
    }
  }
  class NetworkError extends Error {}
  return {
    ApiError,
    NetworkError,
    api: {
      request: async () => {
        await meResult.gate;
        if (meResult.fail === 'OFFLINE') throw new NetworkError();
        if (meResult.fail) throw new ApiError(meResult.fail);
        return meResult.next ? meResult.next() : meResult.me;
      },
    },
    NoContent: mockNoContent,
  };
});

const Snapshot = z.object({ title: z.string() });
const KEY = 'activity:00000000-0000-4000-8000-000000000001';
const B = '00000000-0000-4000-8000-00000000000b';

/** Hands the provider's own `forget` out to the test, since it only exists inside the context. */
let signOut: (() => Promise<void>) | null = null;
let change: ((me: typeof baseMe) => void) | null = null;
function Probe() {
  const { state, forget, setMe } = useAuth();
  useEffect(() => {
    signOut = forget;
    change = setMe;
  }, [forget, setMe]);
  const unreached = state.kind === 'signed_out' && state.unreached;
  return (
    <>
      <Text>{unreached ? `${state.kind} unreached` : state.kind}</Text>
      <Text testID="who">{state.kind === 'signed_in' ? state.me.name : null}</Text>
    </>
  );
}

/** A copy on disk belonging to the signed-in account, as `loadActivity` would write it. */
function writeOneCopy(userId: string) {
  setCacheScope(userId);
  const before = mockFiles.size;
  writeCache(KEY, { title: 'Kitchen and living room' });
  expect(mockFiles.size).toBe(before + 1);
}

beforeEach(() => {
  jest.mocked(Notifications.setBadgeCountAsync).mockClear();
  mockFiles.clear();
  stored.token = null;
  meResult.fail = null;
  meResult.me = baseMe;
  meResult.gate = null;
  meResult.next = null;
  setCacheScope(null);
});

describe('ending a session wipes the offline copies (R-06)', () => {
  it('sign-out empties the cache', async () => {
    stored.token = 'tok';
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    await waitFor(() => expect(screen.getByText('signed_in')).toBeTruthy());

    writeOneCopy(baseMe.id);
    await act(async () => {
      await signOut!();
    });

    // Fails if forget() stops wiping.
    expect(mockFiles.size).toBe(0);
    // INT-08 FR-9: the number on the app icon goes with the session.
    expect(Notifications.setBadgeCountAsync).toHaveBeenLastCalledWith(0);
    expect(stored.token).toBeNull();
  });

  it('a refused session empties the cache, and that path never calls forget()', async () => {
    stored.token = 'stale';
    writeOneCopy(baseMe.id);
    meResult.fail = 'SESSION_EXPIRED';

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    await waitFor(() => expect(screen.getByText('signed_out')).toBeTruthy());

    // Fails if only forget() wipes: this path clears the token on its own.
    expect(mockFiles.size).toBe(0);
    expect(Notifications.setBadgeCountAsync).toHaveBeenLastCalledWith(0);
  });

  it('signing in as someone else cannot read the first account’s copy', async () => {
    stored.token = 'tok';
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    await waitFor(() => expect(screen.getByText('signed_in')).toBeTruthy());
    writeOneCopy(baseMe.id);
    await act(async () => {
      await signOut!();
    });

    // The second account signs in on the same phone and asks for the same job.
    setCacheScope(B);
    expect(await readCache(KEY, Snapshot)).toBeNull();
  });
});

describe('a kept session that could not be checked at launch', () => {
  const start = () =>
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
  const wait = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));
  beforeEach(() => {
    jest.useFakeTimers();
    stored.token = 'tok';
    meResult.fail = 'INTERNAL';
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('asks again and signs in, without ever saying signed out', async () => {
    start();
    await wait(500);
    expect(screen.getByText('loading')).toBeTruthy();
    meResult.fail = null;
    await wait(600);
    expect(screen.getByText('signed_in')).toBeTruthy();
    expect(stored.token).toBe('tok');
  });

  it('keeps the session and the copies while the server stays away, then signs in', async () => {
    writeOneCopy(baseMe.id);
    start();
    await wait(4_500);
    expect(screen.getByText('signed_out unreached')).toBeTruthy();
    expect(stored.token).toBe('tok');
    expect(mockFiles.size).toBe(1);
    meResult.fail = null;
    await wait(15_000);
    expect(screen.getByText('signed_in')).toBeTruthy();
  });

  it('with no connection, opens as the account last seen here, and is checked when it is back', async () => {
    writeLaunch('me', baseMe);
    meResult.fail = 'OFFLINE';
    start();
    await wait(100);
    expect(screen.getByText('signed_in')).toBeTruthy();
    // The server refuses the session once it can be asked: signed out, and nothing is left behind.
    meResult.fail = 'SESSION_EXPIRED';
    await wait(1_100);
    expect(screen.getByText('signed_out')).toBeTruthy();
    expect(stored.token).toBeNull();
    expect(mockFiles.size).toBe(0);
  });

  it('with no connection and nothing kept, never opens as anybody', async () => {
    meResult.fail = 'OFFLINE';
    start();
    await wait(4_500);
    expect(screen.getByText('signed_out unreached')).toBeTruthy();
  });

  it('stops asking once the person signs out', async () => {
    start();
    await wait(4_500);
    await act(async () => {
      await signOut!();
    });
    meResult.fail = null;
    await wait(60_000);
    expect(screen.getByText('signed_out')).toBeTruthy();
  });
});

describe('a start while the server is slow to answer (QA-06)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const wait = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));
  /** Starts the app with a kept session; the returned call lets the server answer. */
  const start = (keep: boolean) => {
    stored.token = 'tok';
    if (keep) writeLaunch('me', baseMe);
    let answer = () => {};
    meResult.gate = new Promise((r) => (answer = r));
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    return async () => {
      answer();
      await wait(0);
    };
  };

  it('opens as the account last seen here, only after a short wait', async () => {
    const answer = start(true);
    await wait(RESTORE_SLOW_MS - 50);
    expect(screen.getByText('loading')).toBeTruthy();
    await wait(100);
    expect(screen.getByText('signed_in')).toBeTruthy();
    await answer();
    expect(screen.getByText('signed_in')).toBeTruthy();
  });

  it('stays on the wordmark when nothing was kept', async () => {
    start(false);
    await wait(5000);
    expect(screen.getByText('loading')).toBeTruthy();
  });

  it('a refusal that comes later still signs out and wipes', async () => {
    const answer = start(true);
    await wait(RESTORE_SLOW_MS + 50);
    writeOneCopy(baseMe.id);
    meResult.fail = 'SESSION_EXPIRED';
    await answer();
    expect(screen.getByText('signed_out')).toBeTruthy();
    expect(stored.token).toBeNull();
    expect(mockFiles.size).toBe(0);
    // The scope is gone as well: nothing can be read for the account that was refused.
    expect(await readCache(KEY, Snapshot)).toBeNull();
  });

  it('a refusal before the wait is over never opens the kept account', async () => {
    const answer = start(true);
    await wait(100);
    meResult.fail = 'UNAUTHENTICATED';
    await answer();
    await wait(5000);
    expect(screen.getByText('signed_out')).toBeTruthy();
  });

  it('an answer asked for before a change never puts the old account back', async () => {
    const answer = start(true);
    await wait(RESTORE_SLOW_MS + 50);
    const renamed = { ...baseMe, name: 'New Name' };
    act(() => change!(renamed));
    // The first answer is the old account; the server knows the new one from then on.
    let asked = 0;
    meResult.next = () => (asked++ === 0 ? baseMe : renamed);
    await answer();
    await wait(1000);
    expect(asked).toBe(2);
    expect(screen.getByTestId('who')).toHaveTextContent('New Name');
    expect((await readLaunch('me', Me))?.name).toBe('New Name');
  });

  it('a refusal after a change still signs out and wipes', async () => {
    const answer = start(true);
    await wait(RESTORE_SLOW_MS + 50);
    act(() => change!({ ...baseMe, name: 'New Name' }));
    meResult.fail = 'SESSION_EXPIRED';
    await answer();
    expect(screen.getByText('signed_out')).toBeTruthy();
    expect(mockFiles.size).toBe(0);
  });

  it('a server in trouble does not throw out someone already in', async () => {
    const answer = start(true);
    await wait(RESTORE_SLOW_MS + 50);
    meResult.fail = 'INTERNAL';
    await answer();
    await wait(30_000);
    expect(screen.getByText('signed_in')).toBeTruthy();
  });
});
