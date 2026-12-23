import { act, fireEvent, screen } from '@testing-library/react-native';
import { ApiError } from '@/lib/api';
import type * as ApiModule from '@/lib/api';
import { wrap } from '../canvas/test-utils';
import { SharedBoardRows, SHARED_ROWS } from './SharedBoardRows';

type RequestOpts = { method?: string; body?: unknown; idempotencyKey?: string };
const mockRequest = jest.fn<Promise<unknown>, [string, RequestOpts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return {
    ...actual,
    api: { request: (path: string, opts?: RequestOpts) => mockRequest(path, opts) },
  };
});

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const row = (n: number, role: string, name: string) => ({
  board_id: id(n),
  name,
  owner_name: 'Asha Iyer',
  role,
  item_count: 2,
});
const ITEM = { kind: 'idea' as const, portfolio_image_id: id(9) };
const flush = () =>
  act(async () => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  });
const posts = () => mockRequest.mock.calls.filter(([, o]) => o?.method === 'POST');
let answer: () => Promise<unknown>;
beforeEach(() => {
  mockRequest.mockReset();
  mockRequest.mockImplementation((path, o) =>
    o?.method === 'POST'
      ? answer()
      : path === '/boards/shared-with-me'
        ? Promise.resolve({ data: [row(1, 'editor', 'Our flat'), row(2, 'viewer', 'Terrace')] })
        : Promise.reject(new Error(path)),
  );
});

describe('SharedBoardRows (PT-05 FR-1)', () => {
  it('lists only boards the member may edit and adds the idea with one tap, once', async () => {
    answer = () => Promise.resolve({ already_present: false });
    wrap(<SharedBoardRows item={ITEM} offline={false} />);
    await flush();
    expect(screen.queryByText('Terrace')).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: "Add to Our flat, Asha Iyer's board" }));
    await flush();
    expect(posts()).toHaveLength(1);
    expect(posts()[0]).toMatchObject([`/boards/${id(1)}/member-items`, { body: ITEM }]);
    fireEvent.press(screen.getByText(SHARED_ROWS.added));
    await flush();
    expect(posts()).toHaveLength(1);
  });

  it('a failed add can be tried again with the same key', async () => {
    answer = () => Promise.reject(new Error('lost'));
    wrap(<SharedBoardRows item={ITEM} offline={false} />);
    await flush();
    fireEvent.press(screen.getByText('Our flat'));
    await flush();
    answer = () => Promise.resolve({ already_present: true });
    fireEvent.press(screen.getByText(SHARED_ROWS.failed));
    await flush();
    expect(screen.getByText(SHARED_ROWS.already)).toBeTruthy();
    expect(posts()[0]![1]!.idempotencyKey).toBe(posts()[1]![1]!.idempotencyKey);
  });

  it('says so when the member may no longer edit', async () => {
    answer = () => Promise.reject(new ApiError('FORBIDDEN', 403, 'r', {}));
    wrap(<SharedBoardRows item={ITEM} offline={false} />);
    await flush();
    fireEvent.press(screen.getByText('Our flat'));
    await flush();
    expect(screen.getByText(SHARED_ROWS.gone)).toBeTruthy();
  });

  it('shows nothing without a board to add to', async () => {
    mockRequest.mockResolvedValue({ data: [] });
    wrap(<SharedBoardRows item={ITEM} offline={false} />);
    await flush();
    expect(screen.queryByText(SHARED_ROWS.title)).toBeNull();
  });
});
