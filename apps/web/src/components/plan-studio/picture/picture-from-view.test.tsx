// @vitest-environment jsdom
import type { PlanCamera } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cropFrame, PICTURE_COPY, pictureError, runFinished, viewFov } from './picture-capture';
import { PictureFromView, type View3DPicture } from './PictureFromView';

/**
 * AHS-P07.1: "Picture from this view". The crop keeps the 3D view's vertical field of view (or
 * narrows it when the view is taller than 3:2); the press saves first when needed, uploads the
 * capture, posts the picture request with an Idempotency-Key, waits for the run and shows the
 * result labelled "Tatva AI visual idea"; errors are words.
 */
const upload = vi.fn<(...a: unknown[]) => unknown>();
const readRun = vi.fn<(...a: unknown[]) => unknown>();
vi.mock('@/components/ai-helpers/ai-client', () => ({
  uploadRoomPhoto: (...a: unknown[]) => upload(...a),
  readRun: (...a: unknown[]) => readRun(...a),
}));

const PLAN = '44444444-4444-4444-8444-444444444444';
const RUN = '66666666-6666-4666-8666-666666666666';
const FILE = '77777777-7777-4777-8777-777777777777';
const OUT = '88888888-8888-4888-8888-888888888888';
const CAMERA: PlanCamera = {
  name: 'Picture',
  level_id: null,
  kind: 'orbit',
  target: { x_mm: 1, y_mm: 2, z_mm: 0 },
  yaw_deg: 30,
  pitch_deg: 35,
  distance_mm: 9_000,
  eye: null,
};

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  upload.mockReset();
  readRun.mockReset();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) =>
    cb(new Blob(['png'], { type: 'image/png' })),
  );
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const apiError = (status: number, code: string, details: Record<string, unknown> = {}) =>
  reply(status, { error: { code, message: 'x', details, request_id: 'r' } });

function view(): { canvas: HTMLCanvasElement; camera: PlanCamera; fov_deg: number } {
  const canvas = document.createElement('canvas');
  canvas.width = 1800;
  canvas.height = 1000;
  return { canvas, camera: CAMERA, fov_deg: 45 };
}

const flush = async (n = 12) => {
  for (let i = 0; i < n; i++) await act(async () => Promise.resolve());
};

function mount(p: Partial<View3DPicture>, fetcher: typeof fetch, goTo?: (c: PlanCamera) => void) {
  const picture: View3DPicture = {
    planId: PLAN,
    savedVersion: () => 3,
    unsaved: false,
    saveNow: vi.fn(),
    fetcher,
    pollMs: 0,
    ...p,
  };
  act(() => root.render(<PictureFromView picture={picture} capture={view} goTo={goTo} />));
  return picture;
}
const press = () => {
  act(() => {
    host
      .querySelector<HTMLButtonElement>('button')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
};

describe('cropFrame and the words', () => {
  it('a wide view keeps its height and field of view; a tall one narrows the field of view', () => {
    const wide = cropFrame(1800, 1000, 45);
    expect(wide).toEqual({ sx: 150, sy: 0, sw: 1500, sh: 1000, fov_deg: 45 });
    const tall = cropFrame(768, 1000, 45);
    expect(tall.sw).toBe(768);
    expect(tall.sh).toBeCloseTo(512, 6);
    expect(tall.sy).toBeCloseTo(244, 6);
    const expected = (2 * Math.atan(Math.tan((45 * Math.PI) / 360) * (512 / 1000)) * 180) / Math.PI;
    expect(tall.fov_deg).toBeCloseTo(expected, 2);
    expect(tall.fov_deg).toBeLessThan(45);
    expect(viewFov('walk')).toBe(70);
    expect(viewFov('orbit')).toBe(45);
  });

  it('maps errors to words and says Tatva AI, never bare AI', () => {
    expect(pictureError('INVALID_STATE', 'not_current_version')).toBe(
      PICTURE_COPY.errors.old_version,
    );
    expect(pictureError('AI_LIMIT_REACHED')).toBe(PICTURE_COPY.errors.limit);
    expect(pictureError('WHATEVER')).toBe(PICTURE_COPY.errors.generic);
    expect(runFinished('done')).toBe(true);
    expect(runFinished('running')).toBe(false);
    for (const text of JSON.stringify(PICTURE_COPY).match(/\bAI\b/g) ?? []) expect(text).toBe('AI');
    expect(JSON.stringify(PICTURE_COPY)).not.toMatch(/(?<!Tatva )\bAI\b/);
    expect(PICTURE_COPY.label).toBe('Tatva AI visual idea');
  });
});

describe('PictureFromView', () => {
  it('uploads the view, asks once with a key, waits and shows the labelled result', async () => {
    upload.mockResolvedValue({ ok: true, fileId: FILE });
    readRun
      .mockResolvedValueOnce({ ok: true, data: { status: 'running', outputs: [] } })
      .mockResolvedValueOnce({
        ok: true,
        data: { status: 'done', outputs: [{ file_id: OUT }] },
      });
    const calls: { url: string; init: RequestInit }[] = [];
    const fetcher = vi.fn((url: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: url as string, init: init ?? {} });
      return Promise.resolve(reply(201, { run_id: RUN, status: 'queued', replayed: false }));
    }) as unknown as typeof fetch;
    mount({}, fetcher);
    expect(host.querySelector('button')!.textContent).toBe(PICTURE_COPY.button);
    press();
    await flush();
    expect(upload).toHaveBeenCalledTimes(1);
    const file = upload.mock.calls[0]![0] as File;
    expect(file.type).toBe('image/png');
    expect(upload.mock.calls[0]![2]).toEqual({ purpose: 'ai_input' });
    // The POST, then (AHS-P07.3) one read of the picture list for drift and staleness.
    expect(calls.filter((c) => c.init.method === 'POST')).toHaveLength(1);
    expect(calls[0]!.url).toBe(`/api/v1/plans/${PLAN}/pictures`);
    const body = JSON.parse(calls[0]!.init.body as string) as Record<string, unknown>;
    expect(body).toEqual({ version: 3, camera: CAMERA, fov_deg: 45, render_file_id: FILE });
    const headers = new Headers(calls[0]!.init.headers);
    expect(headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
    const result = host.querySelector('[data-testid="picture-result"]')!;
    expect(result).not.toBeNull();
    expect(result.textContent).toContain('Tatva AI visual idea');
    expect(result.querySelector('img')!.getAttribute('src')).toBe(
      `/api/v1/files/${OUT}?variant=display`,
    );
  });

  it('saves first when a change is waiting, and sends nothing yet', async () => {
    const fetcher = vi.fn() as unknown as typeof fetch;
    const p = mount({ unsaved: true }, fetcher);
    press();
    await flush(3);
    expect(p.saveNow).toHaveBeenCalledTimes(1);
    expect(upload).not.toHaveBeenCalled();
    expect(host.querySelector('[role="status"]')!.textContent).toBe(PICTURE_COPY.saving);
  });

  it('an old version answers in words, with no result', async () => {
    upload.mockResolvedValue({ ok: true, fileId: FILE });
    const fetcher = vi.fn(() =>
      Promise.resolve(apiError(409, 'INVALID_STATE', { reason: 'not_current_version' })),
    ) as unknown as typeof fetch;
    mount({}, fetcher);
    press();
    await flush();
    expect(host.querySelector('[role="alert"]')!.textContent).toContain(
      PICTURE_COPY.errors.old_version,
    );
    expect(host.querySelector('[data-testid="picture-result"]')).toBeNull();
    expect(readRun).not.toHaveBeenCalled();
  });

  it('AHS-P07.3: adds "loose interpretation" and the out-of-date line, and makes it again from the view', async () => {
    upload.mockResolvedValue({ ok: true, fileId: FILE });
    readRun.mockResolvedValue({ ok: true, data: { status: 'done', outputs: [{ file_id: OUT }] } });
    const item = (staleness: string, verdict: string) => ({
      current_version: 4,
      items: [
        {
          run_id: RUN,
          status: 'done',
          created_at: '2026-12-13T00:00:00.000Z',
          file_id: OUT,
          plan_version: 3,
          camera: CAMERA,
          label: 'Tatva AI visual idea',
          render_delivered: true,
          drift: { verdict, gap: -0.02, method: 'line_align_v2', threshold_version: 'p' },
          staleness,
        },
      ],
    });
    let posts = 0;
    let listed: ReturnType<typeof item> = item('stale_piece', 'loose');
    const fetcher = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') {
        posts++;
        return Promise.resolve(reply(201, { run_id: RUN, status: 'queued', replayed: false }));
      }
      return Promise.resolve(reply(200, listed));
    }) as unknown as typeof fetch;
    const goTo = vi.fn();
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 0;
    });
    mount({}, fetcher, goTo);
    press();
    await flush();
    const result = host.querySelector('[data-testid="picture-result"]')!;
    expect(result.textContent).toContain('Tatva AI visual idea');
    expect(result.textContent).toContain(PICTURE_COPY.loose);
    const stale = host.querySelector('[data-testid="picture-stale"]')!;
    expect(stale.textContent).toContain(PICTURE_COPY.stale);
    const remake = [...stale.querySelectorAll('button')].find(
      (b) => b.textContent === PICTURE_COPY.remake,
    )!;
    listed = item('current', 'close');
    act(() => {
      remake.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await flush();
    expect(goTo).toHaveBeenCalledWith(CAMERA);
    expect(posts).toBe(2);
    expect(host.querySelector('[data-testid="picture-stale"]')).toBeNull();
    expect(host.querySelector('[data-testid="picture-result"]')!.textContent).not.toContain(
      PICTURE_COPY.loose,
    );
  });

  it('AHS-P07.3: a close, current picture shows the label only', async () => {
    upload.mockResolvedValue({ ok: true, fileId: FILE });
    readRun.mockResolvedValue({ ok: true, data: { status: 'done', outputs: [{ file_id: OUT }] } });
    const fetcher = vi.fn((_url: RequestInfo | URL, init?: RequestInit) =>
      Promise.resolve(
        init?.method === 'POST'
          ? reply(201, { run_id: RUN, status: 'queued', replayed: false })
          : reply(200, { current_version: 3, items: [] }),
      ),
    ) as unknown as typeof fetch;
    mount({}, fetcher);
    press();
    await flush();
    const result = host.querySelector('[data-testid="picture-result"]')!;
    expect(result.textContent).toContain('Tatva AI visual idea');
    expect(result.textContent).not.toContain(PICTURE_COPY.loose);
    expect(host.querySelector('[data-testid="picture-stale"]')).toBeNull();
  });
});
