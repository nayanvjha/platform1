import type { PlanAssistantTurnResult, PlanDetail } from '@tatva/contracts';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type * as ApiModule from '@/lib/api';
import { ConversationSheet } from '@/components/plans/ConversationSheet';
import { HONESTY_LABELS, PLAN_APP, PLAN_ASSIST } from '@/components/plans/copy';
import { RoomList } from '@/components/plans/RoomList';
import { planUnits, roomRows } from './plan-view-model';
import { homeDetail, PLAN_ID } from './plan-test-fixtures';

/**
 * "Ask about this plan" with Tatva AI, and a room design started from the plan, on the phone
 * (16 Dec 2026): what reaches the server, what is saved and only when, and what each refusal says.
 */

type Opts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  // The switches are read in the background: never one of the answers a test queues.
  const request = (path: string, opts?: Opts) =>
    path.startsWith('/app/') ? Promise.resolve({ flags: {} }) : mockRequest(path, opts);
  return { ...actual, api: { request } };
});
const { ApiError, NetworkError } = jest.requireActual<typeof ApiModule>('@/lib/api');
jest.mock('@/lib/analytics', () => ({ track: jest.fn(), useScreenView: () => undefined }));
const mockPush = jest.fn<void, [string]>();
jest.mock('expo-router', () => ({ router: { push: (to: string) => mockPush(to) } }));

const DESIGN = '00000000-0000-4000-8000-0000000b1613';
const detail: PlanDetail = homeDetail();
const room = detail.scene.rooms[0]!;
const TURN = `/plans/${PLAN_ID}/assistant/turn`;
const RENAME = [{ type: 'update_room', id: room.id, name: 'Snug' }];
const turn = (over: Partial<PlanAssistantTurnResult> = {}): PlanAssistantTurnResult => ({
  reader: 'model',
  reply: 'I can do that.',
  proposal: null,
  ...over,
});
const proposal = (over: object = {}): PlanAssistantTurnResult['proposal'] => ({
  summary: 'Rename the room',
  commands: RENAME,
  lines: [],
  area_changes: [],
  findings_added: [],
  findings_removed: [],
  room_ids: [room.id],
  ...over,
});

const onSaved = jest.fn<void, [PlanDetail]>();
const sheet = (editable: boolean, d = detail) => (
  <ConversationSheet
    visible
    onClose={jest.fn()}
    planId={PLAN_ID}
    plan={d.scene}
    findings={[]}
    selectedRoomId={null}
    editable={editable ? { detail: d, onSaved } : undefined}
  />
);
const say = async (text: string) => {
  fireEvent.changeText(screen.getByTestId('conversation-input'), text);
  await act(async () => {
    fireEvent.press(screen.getByText(PLAN_APP.send));
    await Promise.resolve();
  });
};
const bodies = (path: string) =>
  mockRequest.mock.calls.filter(([p]) => p === path).map(([, o]) => o?.body);

beforeEach(() => {
  mockRequest.mockReset();
  mockPush.mockReset();
  onSaved.mockReset();
});

describe('asking for a change', () => {
  it('shows the change first, saves it only when chosen, and takes it back', async () => {
    const saved = (version: number) => ({ ...detail, current_version: version });
    mockRequest.mockResolvedValueOnce(turn({ proposal: proposal() }));
    const { rerender } = render(sheet(true));
    await say('make the first room 1 ft wider');
    await waitFor(() => screen.getByText(PLAN_ASSIST.make));
    expect(screen.getByText(HONESTY_LABELS.model)).toBeTruthy();
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(bodies(TURN)[0]).toMatchObject({ version: detail.current_version, selection: [] });

    mockRequest.mockResolvedValueOnce(saved(detail.current_version + 1));
    fireEvent.press(screen.getByText(PLAN_ASSIST.make));
    await waitFor(() => screen.getByText(PLAN_ASSIST.made(detail.current_version + 1)));
    const made = bodies(`/plans/${PLAN_ID}`)[0] as {
      base_version: number;
      scene: PlanDetail['scene'];
    };
    expect(made.base_version).toBe(detail.current_version);
    expect(made.scene.rooms.find((r) => r.id === room.id)!.name).toBe('Snug');
    expect(onSaved).toHaveBeenCalledWith(saved(detail.current_version + 1));

    rerender(sheet(true, saved(detail.current_version + 1)));
    mockRequest.mockResolvedValueOnce(saved(detail.current_version + 2));
    fireEvent.press(screen.getByText(PLAN_ASSIST.undo));
    await waitFor(() => screen.getByText(PLAN_ASSIST.undone(detail.current_version + 2)));
    expect(bodies(`/plans/${PLAN_ID}`)[1]).toMatchObject({
      base_version: detail.current_version + 1,
      scene: detail.scene,
    });
  });

  it('offers no "Make this change" when the server says a kept lock stops it', async () => {
    mockRequest.mockResolvedValueOnce(
      turn({ proposal: proposal({ apply_blocked: 'You asked to keep this room.' }) }),
    );
    render(sheet(true));
    await say('make the first room 1 ft wider');
    await waitFor(() => screen.getByText('You asked to keep this room.'));
    expect(screen.queryByText(PLAN_ASSIST.make)).toBeNull();
  });

  it('sends the request again with the answer when Tatva asks something back', async () => {
    mockRequest.mockResolvedValueOnce(
      turn({ reply: 'Which side?', ask: { text: 'Which side?', options: ['west', 'east'] } }),
    );
    render(sheet(true));
    await say('make the first room 1 ft wider');
    await waitFor(() => screen.getByText('west'));
    mockRequest.mockResolvedValueOnce(turn());
    await act(async () => {
      fireEvent.press(screen.getByText('west'));
      await Promise.resolve();
    });
    expect(bodies(TURN)[1]).toMatchObject({ text: 'make the first room 1 ft wider. west' });
  });

  it('says what went wrong, and where to allow Tatva AI', async () => {
    render(sheet(true));
    mockRequest.mockRejectedValueOnce(new NetworkError('r', false));
    await say('make the first room 1 ft wider');
    await waitFor(() => screen.getByText(PLAN_ASSIST.offline));
    mockRequest.mockRejectedValueOnce(new ApiError('DESIGN_VERSION_CONFLICT', 409, 'r'));
    await say('make the first room 1 ft wider');
    await waitFor(() => screen.getByText(PLAN_ASSIST.moved));
    mockRequest.mockResolvedValueOnce(
      turn({ reader: 'grammar', fallback_reason: 'consent_required' }),
    );
    await say('make the first room 1 ft wider');
    await waitFor(() => screen.getByText(PLAN_ASSIST.consent));
    fireEvent.press(screen.getByText(PLAN_ASSIST.consent));
    expect(mockPush).toHaveBeenCalledWith('/account/privacy');
  });

  it('stays in the app for someone who may only view', async () => {
    render(sheet(false));
    await say('make the first room 1 ft wider');
    expect(screen.getByText(PLAN_APP.changeOnLaptop)).toBeTruthy();
    expect(mockRequest).not.toHaveBeenCalled();
  });
});

describe('a room design from the plan', () => {
  const rows = roomRows(detail.scene, planUnits(detail.scene));
  const list = (planId?: string) => (
    <RoomList rows={rows} selectedRoomId={null} onSelectRoom={jest.fn()} planId={planId} />
  );
  const path = `/plans/${PLAN_ID}/rooms/${room.id}/design-project`;

  it('makes the design and opens it', async () => {
    mockRequest.mockResolvedValueOnce({ design_project_id: DESIGN });
    render(list(PLAN_ID));
    fireEvent.press(screen.getByTestId(`design-room-${room.id}`));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(`/design/${DESIGN}`));
    expect(mockRequest).toHaveBeenCalledWith(path, expect.objectContaining({ method: 'POST' }));
  });

  it('opens the one the room already has', async () => {
    mockRequest.mockRejectedValueOnce(
      new ApiError('ROOM_ALREADY_LINKED', 409, 'r', { design_project_id: DESIGN }),
    );
    render(list(PLAN_ID));
    fireEvent.press(screen.getByTestId(`design-room-${room.id}`));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(`/design/${DESIGN}`));
  });

  it('says why a room cannot be opened yet', async () => {
    mockRequest.mockRejectedValueOnce(
      new ApiError('ROOM_NOT_PROJECTABLE', 422, 'r', { message: 'The room is not closed.' }),
    );
    render(list(PLAN_ID));
    fireEvent.press(screen.getByTestId(`design-room-${room.id}`));
    await waitFor(() => screen.getByText('The room is not closed.'));
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('offers nothing to someone who is not the owner', () => {
    render(list());
    expect(screen.queryByText(PLAN_APP.designRoom)).toBeNull();
    expect(screen.getAllByText(PLAN_APP.notLinked)).toHaveLength(rows.length);
  });
});
