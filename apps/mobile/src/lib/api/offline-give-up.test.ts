import { z } from 'zod';
import { createApiClient } from './client';

/** OX-7: a page read with no network ends within 10 s; a slow connection keeps its 12 s. */
describe('a read that hangs', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const hang = (offline: boolean, method: 'GET' | 'POST' = 'GET') => {
    const ended = jest.fn();
    const fetchImpl = ((_url: string, init?: RequestInit) =>
      new Promise((_, no) => {
        init?.signal?.addEventListener('abort', () => no(new Error('aborted')));
      })) as typeof fetch;
    const client = createApiClient({
      baseUrl: 'http://api.test',
      getToken: () => Promise.resolve(null),
      appVersion: '0',
      platform: 'android',
      fetchImpl,
      isOffline: () => Promise.resolve(offline),
    });
    client.request('/x', { schema: z.unknown(), method }).then(ended, ended);
    return ended;
  };

  it('gives up at 8 s when the phone has no connection', async () => {
    const ended = hang(true);
    await jest.advanceTimersByTimeAsync(7_900);
    expect(ended).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(200);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('waits the full time on a slow connection, and never cuts a write short', async () => {
    const slow = hang(false);
    const write = hang(true, 'POST');
    await jest.advanceTimersByTimeAsync(11_900);
    expect(slow).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(200);
    expect(slow).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledTimes(1);
  });
});
