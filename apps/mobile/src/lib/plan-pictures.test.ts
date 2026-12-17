import { ApiError } from './api';
import { makePlanPicture } from './plan-pictures';

// Every id below is a TEST FIXTURE. The picture itself is made on the server.
const mockRequest = jest.fn<Promise<unknown>, [string, Record<string, unknown>?]>();
const mockUpload = jest.fn<Promise<unknown>, unknown[]>();
const mockRun = jest.fn<Promise<unknown>, [string]>();
const mockFile = { write: jest.fn(), delete: jest.fn() };
jest.mock('./api', () => {
  const actual = jest.requireActual<Record<string, unknown>>('./api');
  return {
    ...actual,
    api: { request: (p: string, o?: Record<string, unknown>) => mockRequest(p, o) },
  };
});
jest.mock('./ai', () => ({ aiApi: { run: (id: string) => mockRun(id) } }));
jest.mock('./upload', () => ({ uploadFile: (...a: unknown[]) => mockUpload(...a) }));
jest.mock('expo-file-system', () => ({
  Paths: { cache: 'cache' },
  File: class {
    uri = 'file:///view.jpg';
    exists = true;
    write = (...a: unknown[]): unknown => mockFile.write(...a) as unknown;
    delete = (): unknown => mockFile.delete() as unknown;
  },
}));

const VIEW = {
  jpeg_base64: 'AAAA',
  fov_deg: 31.5,
  camera: {
    name: 'Picture',
    level_id: null,
    kind: 'orbit' as const,
    target: { x_mm: 0, y_mm: 0, z_mm: 0 },
    yaw_deg: 10,
    pitch_deg: 30,
    distance_mm: 5_000,
    eye: null,
  },
};
const notReady = () => new ApiError('INVALID_STATE', 409, '', { reason: 'render_not_ready' });

beforeEach(() => {
  jest.useFakeTimers();
  mockRequest.mockReset();
  mockUpload.mockReset().mockResolvedValue({ fileId: 'file-1' });
  mockRun.mockReset();
  mockFile.write.mockReset();
  mockFile.delete.mockReset();
});
afterEach(() => jest.useRealTimers());

it('sends the view at the one picture size, waits for the scan and for the picture', async () => {
  mockRequest
    .mockRejectedValueOnce(notReady())
    .mockResolvedValueOnce({ run_id: 'run-1', status: 'queued', replayed: false });
  mockRun.mockResolvedValueOnce({ status: 'running' }).mockResolvedValueOnce({ status: 'done' });
  const steps: string[] = [];
  const made = makePlanPicture('plan-1', 7, VIEW, (s) => steps.push(s));
  await jest.advanceTimersByTimeAsync(10_000);
  await expect(made).resolves.toBe('run-1');
  expect(steps).toEqual(['sending', 'making']);
  expect(mockUpload.mock.calls[0]).toEqual([
    { uri: 'file:///view.jpg', width: 1536, height: 1024 },
    'ai_input',
  ]);
  // The two asks are the same request: the same key and body, so one picture is made and charged.
  const [first, second] = mockRequest.mock.calls;
  expect(first![0]).toBe('/plans/plan-1/pictures');
  expect(second![1]!.idempotencyKey).toBe(first![1]!.idempotencyKey);
  expect(first![1]!.body).toEqual({
    version: 7,
    camera: VIEW.camera,
    fov_deg: 31.5,
    render_file_id: 'file-1',
  });
  // The copy of the view kept for sending does not stay on the phone.
  expect(mockFile.delete).toHaveBeenCalled();
});

it('a refusal is handed up at once and asked only once', async () => {
  mockRequest.mockRejectedValue(new ApiError('AI_LIMIT_REACHED', 429, '', {}));
  await expect(makePlanPicture('plan-1', 7, VIEW, () => undefined)).rejects.toMatchObject({
    code: 'AI_LIMIT_REACHED',
  });
  expect(mockRequest).toHaveBeenCalledTimes(1);
  expect(mockRun).not.toHaveBeenCalled();
});
