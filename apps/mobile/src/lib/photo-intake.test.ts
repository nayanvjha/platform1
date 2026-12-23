import type * as ApiModule from '@/lib/api';
import { ApiError } from '@/lib/api';
import { Image } from 'react-native';
import { intakePhoto, intakeStart, sampleAsPicked } from './photo-intake';

// ARD 04B: the shared room photo intake (moved out of AI-02). Every file id is a TEST FIXTURE.

type UploadOpts = { onProgress?: (n: number) => void; onCreated?: (id: string) => void };
const mockUpload = jest.fn<Promise<unknown>, [unknown, unknown, UploadOpts]>();
const mockCheck = jest.fn<Promise<unknown>, unknown[]>();
const mockSet = jest.fn<Promise<unknown>, unknown[]>();
const mockDownload = jest.fn<Promise<{ uri: string }>, [string]>();
jest.mock('expo-file-system', () => ({
  Paths: { cache: 'file:///cache' },
  Directory: class {},
  File: class {
    static downloadFileAsync(url: string) {
      return mockDownload(url);
    }
  },
}));
jest.mock('./upload', () => {
  class MockUploadFailed extends Error {
    kind: string;
    constructor(message: string, kind: string) {
      super(message);
      this.kind = kind;
    }
  }
  return {
    UploadFailed: MockUploadFailed,
    uploadFile: (p: unknown, u: unknown, o: UploadOpts) => mockUpload(p, u, o),
  };
});
jest.mock('./ai', () => ({ aiApi: { checkRoomPhoto: (...a: unknown[]) => mockCheck(...a) } }));
jest.mock('./rooms', () => ({ roomsApi: { createSet: (...a: unknown[]) => mockSet(...a) } }));
jest.mock('@/lib/api', () => jest.requireActual<typeof ApiModule>('@/lib/api'));

const FILE = '00000000-0000-4000-8000-000000000003';
const SET = '00000000-0000-4000-8000-000000000002';
const picked = {
  uri: 'file:///p.jpg',
  width: 1200,
  height: 900,
  mimeType: 'image/jpeg',
  fileSize: 1000,
};

beforeEach(() => {
  mockUpload.mockReset();
  mockCheck.mockReset();
  mockSet.mockReset();
  mockUpload.mockImplementation((_p, _purpose, o: UploadOpts) => {
    o.onCreated?.(FILE);
    o.onProgress?.(0.5);
    o.onProgress?.(1);
    return Promise.resolve({ fileId: FILE });
  });
  mockSet.mockResolvedValue({ id: SET, photos: [{ warnings: [] }] });
});

describe('photo intake (04B)', () => {
  it('checks type and size on the phone and queues offline', () => {
    expect(intakeStart({ ...picked, mimeType: 'application/pdf' }, false)).toEqual({
      kind: 'refused',
      reason: 'wrong_file',
    });
    expect(intakeStart({ ...picked, fileSize: 12_582_913 }, false)).toEqual({
      kind: 'refused',
      reason: 'too_large',
    });
    expect(intakeStart(picked, true)).toEqual({ kind: 'queued' });
    expect(intakeStart(picked, false)).toEqual({ kind: 'upload' });
  });

  it('uploads with real progress, checks and saves the room', async () => {
    mockCheck.mockResolvedValue({ result: 'ok', reasons: [] });
    const progress: number[] = [];
    const out = await intakePhoto(picked, { onProgress: (p) => progress.push(p) });
    expect(progress).toEqual([0.5, 1]);
    expect(out).toEqual({
      kind: 'checked',
      fileId: FILE,
      result: 'good',
      room: { setId: SET, lowResolution: false },
    });
  });

  it('a warning comes back as the result', async () => {
    mockCheck.mockResolvedValue({ result: 'warn', reasons: ['too_dark'] });
    const out = await intakePhoto(picked);
    expect(out).toMatchObject({ kind: 'checked', result: 'too_dark' });
  });

  it('a refusal stops with its reason', async () => {
    mockCheck.mockRejectedValue(new ApiError('AI_PHOTO_REFUSED', 422, 'r', { reason: 'person' }));
    expect(await intakePhoto(picked)).toEqual({ kind: 'refused', reason: 'person' });
    expect(mockSet).not.toHaveBeenCalled();
  });

  it('a professional on the professional side is told to switch, not that the connection failed', async () => {
    mockCheck.mockRejectedValue(
      new ApiError('ROLE_REQUIRED', 403, 'r', { required_role: 'homeowner' }),
    );
    expect(await intakePhoto(picked)).toEqual({ kind: 'needs_homeowner' });
    expect(mockSet).not.toHaveBeenCalled();
  });

  it('not set up keeps the photo in a saved room', async () => {
    mockCheck.mockRejectedValue(new ApiError('AI_DISABLED', 503, 'r', { reason: 'not_set_up' }));
    expect(await intakePhoto(picked)).toEqual({
      kind: 'saved',
      fileId: FILE,
      room: { setId: SET, lowResolution: false },
    });
  });

  it.each(['unavailable', 'paused', 'capability_off'])(
    'Tatva AI %s: the photo is kept and the check is marked unavailable, never a connection failure',
    async (reason) => {
      mockCheck.mockRejectedValue(new ApiError('AI_DISABLED', 503, 'r', { reason }));
      expect(await intakePhoto(picked)).toEqual({
        kind: 'saved',
        fileId: FILE,
        room: { setId: SET, lowResolution: false },
        checkUnavailable: true,
      });
    },
  );

  it('Tatva AI unavailable and the room cannot be saved: unavailable, not failed', async () => {
    mockCheck.mockRejectedValue(new ApiError('AI_DISABLED', 503, 'r', { reason: 'unavailable' }));
    mockSet.mockRejectedValue(new Error('down'));
    expect(await intakePhoto(picked)).toEqual({ kind: 'unavailable' });
  });

  it('a photo still being scanned is checked once more', async () => {
    mockCheck
      .mockRejectedValueOnce(
        new ApiError('AI_PHOTO_UNCLEAR', 422, 'r', { reason: 'still_checking' }),
      )
      .mockResolvedValue({ result: 'ok', reasons: [] });
    const out = await intakePhoto(picked, { retryMs: 1 });
    expect(mockCheck).toHaveBeenCalledTimes(2);
    expect(out.kind).toBe('checked');
  });

  it('Cancel aborts without a result', async () => {
    const ctrl = new AbortController();
    mockUpload.mockImplementation(() => {
      ctrl.abort();
      return Promise.reject(new Error('aborted'));
    });
    expect(await intakePhoto(picked, { signal: ctrl.signal })).toEqual({ kind: 'aborted' });
  });

  it('a transfer failure reports where it stopped', async () => {
    mockUpload.mockImplementation((_p, _u, o: UploadOpts) => {
      o.onProgress?.(0.3);
      return Promise.reject(new Error('transfer'));
    });
    expect(await intakePhoto(picked)).toEqual({ kind: 'failed', progress: 0.3 });
  });
});

describe('a sample room as a picked photo', () => {
  const asset = (uri: string) =>
    jest
      .spyOn(Image, 'resolveAssetSource')
      .mockReturnValue({ uri, width: 1400, height: 1400, scale: 1 });
  const WEB = 'https://tatva.test/wall-samples/a.jpg';
  afterEach(() => jest.restoreAllMocks());

  it('keeps its own bytes: a readable file as it is, a packed one from the web host', async () => {
    asset('file:///updates/a.jpg');
    expect(await sampleAsPicked(1, 'a.jpg', WEB)).toMatchObject({
      uri: 'file:///updates/a.jpg',
      asIs: true,
    });
    // An installed Android build names a packed picture, which cannot be read as a file.
    asset('assets_workspacesamples_a');
    mockDownload.mockResolvedValueOnce({ uri: 'file:///cache/a.jpg' });
    expect(await sampleAsPicked(1, 'a.jpg', WEB)).toMatchObject({
      uri: 'file:///cache/a.jpg',
      asIs: true,
    });
    // No connection to the web host: the packed picture, prepared as before.
    mockDownload.mockRejectedValueOnce(new Error('offline'));
    expect((await sampleAsPicked(1, 'a.jpg', WEB)).uri).toBe('assets_workspacesamples_a');
  });
});
