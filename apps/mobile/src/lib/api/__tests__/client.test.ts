import { AppStatus } from '@tatva/contracts';
import { z } from 'zod';
import { ApiError, NetworkError, createApiClient } from '../client';
import type { KeptReads } from '../kept-reads';

const status = {
  maintenance: { enabled: false, message_key: null, starts_at: null, ends_at: null },
  server_time: '2026-10-01T10:00:00.000Z',
  min_supported_version: { android: null, ios: null },
  latest_version: { android: null, ios: null },
};

function json(body: unknown, init: { status?: number; headers?: Record<string, string> } = {}) {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { 'content-type': 'application/json', ...init.headers },
  });
}

function client(fetchImpl: jest.Mock, token: string | null = null) {
  return createApiClient({
    baseUrl: 'https://api.tatva.test/api/v1',
    getToken: () => Promise.resolve(token),
    appVersion: '0.1.0',
    platform: 'android',
    fetchImpl: fetchImpl,
  });
}

describe('api client', () => {
  it('keeps the address of a picture the app already shows when a page is read again', async () => {
    const at = (sig: string) =>
      `https://files.test/files/a/display.jpg?X-Amz-Date=${sig}&X-Amz-Expires=300&X-Amz-Signature=${sig}&response-content-type=image%2Fjpeg`;
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(json({ url: at('1') }))
      .mockResolvedValueOnce(json({ url: at('2') }));
    const api = client(fetchImpl);
    const schema = z.object({ url: z.string() });
    expect(await api.request('/boards', { schema })).toEqual({ url: at('1') });
    expect(await api.request('/boards', { schema })).toEqual({ url: at('1') });
  });

  it('sends a UUID request id, app headers and the bearer token, and validates the response', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(json(status));
    const result = await client(fetchImpl, 'tok').request('/app/status', { schema: AppStatus });
    expect(result).toEqual(status);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(url).toBe('https://api.tatva.test/api/v1/app/status');
    expect(headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(headers.Authorization).toBe('Bearer tok');
    expect(headers['x-tatva-platform']).toBe('android');
    // TB-3 (D-TB-31): this build draws brief cards, so the server sends them as briefs.
    // TB-11 (D-TB-104): the app draws document cards too. PR-1 (D-PR1-05): project cards.
    expect(headers['x-tatva-message-kinds']).toBe(
      'brief,document,project_event,project_share,redesign',
    );
    // TB-8 (D-TB-56): this build reads scene v2.
    expect(headers['x-tatva-scene-versions']).toBe('1,2');
    // 104 V1 (option 1), 007: this build reads both fields on a job row. Without this header the
    // server leaves the key off, which is what keeps builds that predate it parsing the jobs list.
    expect(headers['x-tatva-job-fields']).toBe('waiting_count,agreed_total_paise');
    expect(headers['x-tatva-client-features']).toBe(
      'snag_no_due,handover_waits,ai_run_project,notice_project,declared_ai,open_flags,job_photo,person_trade,idea_source,card_picture,consent_facts,ai_jobs,source_removed,moodboard_cards,ai_surfaces,ai_results,plan_label,site_basis,site_sketch,job_started,job_weekly,card_option,quote_fees,confirmed_stages,compare_accepted,ai_references,selection_facts,selection_source,concept_style,like_aspects,board_activity,look_nearby,milestone_owner,design_project,shortlist_sample,ai_run_cover,chat_standing,onboarding_answers,rights_held,ai_gate,library_references',
    );
  });

  it('sends the idempotency key and the screen id only when given', async () => {
    const fetchImpl = jest.fn().mockImplementation(() => Promise.resolve(json(status)));
    const api = client(fetchImpl);
    await api.request('/x', { schema: AppStatus, idempotencyKey: 'k1', screenId: 'P-05' });
    await api.request('/x', { schema: AppStatus });
    const headersOf = (i: number) =>
      (fetchImpl.mock.calls[i] as [string, RequestInit])[1].headers as Record<string, string>;
    expect(headersOf(0)['idempotency-key']).toBe('k1');
    expect(headersOf(0)['x-tatva-screen-id']).toBe('P-05');
    expect(headersOf(1)['idempotency-key']).toBeUndefined();
    expect(headersOf(1)['x-tatva-screen-id']).toBeUndefined();
  });

  it('shows every error response to onError before throwing it (A-23, A-17)', async () => {
    const onError = jest.fn();
    const fetchImpl = jest
      .fn()
      .mockResolvedValue(
        json(
          { error: { code: 'MAINTENANCE', message: 'm', request_id: 'r1', details: {} } },
          { status: 503 },
        ),
      );
    const api = createApiClient({
      baseUrl: 'https://api.tatva.test/api/v1',
      getToken: () => Promise.resolve(null),
      appVersion: '0.1.0',
      platform: 'android',
      fetchImpl,
      onError,
    });
    await expect(api.request('/me', { schema: AppStatus })).rejects.toBeInstanceOf(ApiError);
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'MAINTENANCE', status: 503 }),
    );
  });

  it('tells onSuccess only when the server answered well (UX-03 Last synced)', async () => {
    const onSuccess = jest.fn();
    const make = (fetchImpl: jest.Mock) =>
      createApiClient({
        baseUrl: 'https://api.tatva.test/api/v1',
        getToken: () => Promise.resolve(null),
        appVersion: '0.1.0',
        platform: 'android',
        fetchImpl,
        onSuccess,
      });
    await make(jest.fn().mockResolvedValue(json(status))).request('/app/status', {
      schema: AppStatus,
    });
    expect(onSuccess).toHaveBeenCalledTimes(1);
    const failing = jest
      .fn()
      .mockResolvedValue(
        json({ error: { code: 'X', message: 'm', request_id: 'r', details: {} } }, { status: 500 }),
      );
    await expect(make(failing).request('/me', { schema: AppStatus })).rejects.toBeInstanceOf(
      ApiError,
    );
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('omits Authorization when there is no session', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(json(status));
    await client(fetchImpl).request('/app/status', { schema: AppStatus });
    const headers = (fetchImpl.mock.calls[0] as [string, RequestInit])[1].headers as Record<
      string,
      string
    >;
    expect(headers.Authorization).toBeUndefined();
  });

  it('turns the error envelope into an ApiError with the server code and request id', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      json(
        {
          error: {
            code: 'MAINTENANCE',
            message: 'x',
            details: { ends_at: null },
            request_id: 'r-1',
          },
        },
        { status: 503 },
      ),
    );
    await expect(client(fetchImpl).request('/x', { schema: AppStatus })).rejects.toMatchObject({
      code: 'MAINTENANCE',
      status: 503,
      requestId: 'r-1',
    });
  });

  it('rejects a response that does not match the contract', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(json({ maintenance: {} }));
    await expect(
      client(fetchImpl).request('/app/status', { schema: AppStatus }),
    ).rejects.toBeInstanceOf(ApiError);
  });

  it('retries a GET once after a connection failure, keeping the same request id', async () => {
    const fetchImpl = jest
      .fn()
      .mockRejectedValueOnce(new TypeError('Network request failed'))
      .mockResolvedValue(json(status));
    await client(fetchImpl).request('/app/status', { schema: AppStatus });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const ids = fetchImpl.mock.calls.map(
      (c) => ((c as [string, RequestInit])[1].headers as Record<string, string>)['x-request-id'],
    );
    expect(ids[0]).toBe(ids[1]);
  });

  it('never retries a write', async () => {
    const fetchImpl = jest.fn().mockRejectedValue(new TypeError('Network request failed'));
    await expect(
      client(fetchImpl).request('/x', { method: 'POST', body: {}, schema: AppStatus }),
    ).rejects.toBeInstanceOf(NetworkError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  // ARD 04B: the caller's own abort, linked to the client's timeout controller.
  it('stops the fetch when the outer signal aborts, as a NetworkError marked aborted (no retry)', async () => {
    let seen: AbortSignal | undefined;
    const fetchImpl = jest.fn((_url: string, init: RequestInit) => {
      seen = init.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    });
    const outer = new AbortController();
    const pending = client(fetchImpl as unknown as jest.Mock).request('/app/status', {
      schema: AppStatus,
      signal: outer.signal,
    });
    // Abort while the fetch is in flight (after the token read).
    while (fetchImpl.mock.calls.length === 0) await Promise.resolve();
    outer.abort();
    const err = await pending.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NetworkError);
    expect((err as NetworkError).aborted).toBe(true);
    expect((err as NetworkError).timedOut).toBe(false);
    expect(seen?.aborted).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('does not call fetch at all when the signal is already aborted', async () => {
    const fetchImpl = jest.fn();
    const outer = new AbortController();
    outer.abort();
    const err = await client(fetchImpl)
      .request('/app/status', { schema: AppStatus, signal: outer.signal })
      .catch((e: unknown) => e);
    expect((err as NetworkError).aborted).toBe(true);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('keeps the old behaviour for callers without a signal (aborted stays false)', async () => {
    const fetchImpl = jest.fn().mockRejectedValue(new TypeError('Network request failed'));
    const err = await client(fetchImpl)
      .request('/x', { method: 'POST', body: {}, schema: AppStatus })
      .catch((e: unknown) => e);
    expect((err as NetworkError).aborted).toBe(false);
  });

  describe('pages that stay readable without a connection', () => {
    const HOME = '/home-projects/00000000-0000-4000-8000-000000003001';
    const schema = z.object({ name: z.string() });
    const set = (offline: boolean) => {
      const store = new Map<string, unknown>();
      const kept = {
        write: jest.fn((at: string, payload: unknown) => void store.set(at, payload)),
        drop: jest.fn((at: string) => void store.delete(at)),
        read: jest.fn((at: string) => Promise.resolve(store.get(at) ?? null)),
      };
      const fetchImpl = jest.fn().mockResolvedValueOnce(json({ name: 'Rao residence' }));
      const c = createApiClient({
        baseUrl: 'https://api.tatva.test/api/v1',
        getToken: () => Promise.resolve('tok'),
        appVersion: '0.1.0',
        platform: 'android',
        fetchImpl,
        kept: kept as unknown as KeptReads,
        isOffline: () => Promise.resolve(offline),
      });
      return { c, fetchImpl, kept };
    };

    it('hands back what was last loaded while the phone is offline', async () => {
      const { c, fetchImpl } = set(true);
      await c.request(HOME, { schema });
      fetchImpl.mockRejectedValue(new TypeError('Network request failed'));
      await expect(c.request(HOME, { schema })).resolves.toEqual({ name: 'Rao residence' });
    });

    it('says so when the server cannot be reached but the phone is online', async () => {
      const { c, fetchImpl } = set(false);
      await c.request(HOME, { schema });
      fetchImpl.mockRejectedValue(new TypeError('Network request failed'));
      await expect(c.request(HOME, { schema })).rejects.toBeInstanceOf(NetworkError);
    });

    it('never answers a write from a kept copy, and forgets what is no longer theirs', async () => {
      const { c, fetchImpl, kept } = set(true);
      await c.request(HOME, { schema });
      fetchImpl.mockResolvedValueOnce(json({}, { status: 404 }));
      await expect(c.request(HOME, { schema })).rejects.toBeInstanceOf(ApiError);
      expect(kept.drop).toHaveBeenCalledWith(HOME);
      fetchImpl.mockRejectedValue(new TypeError('Network request failed'));
      await expect(c.request(HOME, { method: 'PATCH', body: {}, schema })).rejects.toBeInstanceOf(
        NetworkError,
      );
      expect(kept.read).not.toHaveBeenCalled();
    });
  });
});
