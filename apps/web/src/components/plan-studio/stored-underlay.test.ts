import { describe, expect, it, vi } from 'vitest';
import { storedUnderlayUrl } from './spatial-capture-client';

/** PS-06: on another computer, an account plan draws the picture kept on the server. */
const PLAN = '55555555-5555-4555-8555-555555555555';
const FILE = '77777777-7777-4777-8777-777777777777';
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const record = (file_id: string | null) => ({
  plan_id: PLAN,
  stored: true,
  state: {
    scaleSet: true,
    boundariesConfirmed: true,
    roomTypesConfirmed: true,
    entranceConfirmed: true,
  },
  file_id,
  updated_at: '2026-12-19T10:00:00.000Z',
});

describe('storedUnderlayUrl (PS-06)', () => {
  it('returns the signed same-origin address of the kept picture', async () => {
    const fetcher = vi.fn((url: string) =>
      Promise.resolve(
        url.includes('/spatial-capture')
          ? json(200, record(FILE))
          : json(200, {
              url: 'https://s/x',
              path: `/files/${FILE}/content?variant=original&exp=1&sig=a`,
              expires_at: 'x',
            }),
      ),
    );
    expect(await storedUnderlayUrl(PLAN, fetcher as unknown as typeof fetch)).toBe(
      `/api/v1/files/${FILE}/content?variant=original&exp=1&sig=a`,
    );
  });

  it('null when no picture is kept, and falls back to the display picture', async () => {
    const none = vi.fn(() => Promise.resolve(json(200, record(null))));
    expect(await storedUnderlayUrl(PLAN, none as unknown as typeof fetch)).toBeNull();
    const fallback = vi.fn((url: string) =>
      Promise.resolve(
        url.includes('/spatial-capture')
          ? json(200, record(FILE))
          : url.includes('variant=original')
            ? json(404, {
                error: { code: 'NOT_FOUND', message: 'x', details: {}, request_id: 'r' },
              })
            : json(200, { url: 'u', path: '/files/f/content?variant=display', expires_at: 'x' }),
      ),
    );
    expect(await storedUnderlayUrl(PLAN, fallback as unknown as typeof fetch)).toBe(
      '/api/v1/files/f/content?variant=display',
    );
  });
});
