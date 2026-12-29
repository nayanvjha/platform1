import { act, fireEvent, screen } from '@testing-library/react-native';
import {
  SAVE_SHARE_COPY,
  SEND_TO_PEOPLE_COPY,
  type RedesignSharing,
  type RedesignVersion,
} from '@tatva/contracts';
import { RedesignShareSheet } from '@/components/ai/RedesignShareSheet';
import { ReceivedDesignScreen } from '@/components/ai/ReceivedDesignScreen';
import { AI_REVIEW, RECEIVED, SHARE } from '@/components/ai/redesign-copy';
import type * as ApiModule from '@/lib/api';
import { ApiError } from '@/lib/api';
import { show } from '@/lib/testing/fixtures';

// EC-018 share sheet for one redesign version (spec EC-J-04, EC-J-07, EC-M-03). TEST FIXTURE data.

type RequestOpts = { method?: string; body?: unknown; idempotencyKey?: string };
const mockRequest = jest.fn<Promise<unknown>, [string, RequestOpts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return {
    ...actual,
    api: { request: (path: string, opts?: RequestOpts) => mockRequest(path, opts) },
  };
});
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
}));
jest.mock('@/lib/session/store', () => ({
  sessionStore: { get: () => Promise.resolve('token') },
}));

const PROJECT = '00000000-0000-4000-8000-0000000018d1';
const V2 = '00000000-0000-4000-8000-000000001802';
const CONV = '00000000-0000-4000-8000-0000000018c1';
const version: RedesignVersion = {
  id: V2,
  project_id: PROJECT,
  number: 2,
  kind: 'ai_redesign',
  file_id: '00000000-0000-4000-8000-0000000018f2',
  original_file_id: '00000000-0000-4000-8000-0000000018f1',
  made_with_ai: true,
  run_id: null,
  source_version_id: null,
  note: null,
  is_current: true,
  created_at: '2026-11-21T06:00:00.000Z',
};
const photo: RedesignVersion = {
  ...version,
  id: '00000000-0000-4000-8000-000000001801',
  number: 1,
  kind: 'original',
  made_with_ai: false,
  is_current: false,
};
const conversation = {
  id: CONV,
  status: 'active',
  can_send: true,
  read_only_reason: null,
  counterpart: {
    kind: 'professional',
    professional_id: '00000000-0000-4000-8000-0000000018e1',
    slug: 'test-fixture-studio',
    display_name: 'TEST FIXTURE Studio',
    is_former_member: false,
  },
};
const closed = { ...conversation, id: '00000000-0000-4000-8000-0000000018c2', status: 'closed' };

let more: unknown[] = [];

const flush = async (n = 10) => {
  await act(async () => {
    for (let i = 0; i < n; i += 1) await Promise.resolve();
  });
};
const press = async (name: string | RegExp) => {
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name }));
    await Promise.resolve();
  });
  await flush();
};
const calls = (method: string, path: string) =>
  mockRequest.mock.calls.filter(([p, o]) => (o?.method ?? 'GET') === method && p === path);

const HOME = '00000000-0000-4000-8000-0000000018b1';
const RAVI = '00000000-0000-4000-8000-0000000018b2';
const SENT = '00000000-0000-4000-8000-0000000018b3';
type PersonShare = { id: string; sent_at: string } | null;
const peopleWith = (share: PersonShare) => ({
  project: { id: HOME, name: 'TEST FIXTURE flat' },
  data: [{ user_id: RAVI, first_name: 'Ravi', role: 'viewer', share }],
});

function serve() {
  let personShare: PersonShare = null;
  let state: RedesignSharing = {
    project_id: PROJECT,
    approval: null,
    links: [],
    conversations: [],
    limits: { links_per_project: 10 },
  };
  mockRequest.mockImplementation((path: string, opts?: RequestOpts) => {
    const key = `${opts?.method ?? 'GET'} ${path}`;
    if (key === `GET /rooms/projects/${PROJECT}/sharing`) return Promise.resolve(state);
    if (key.startsWith('GET /conversations'))
      return Promise.resolve({ data: [conversation, ...more, closed], next_cursor: null });
    if (key === `POST /rooms/versions/${V2}/shares`) {
      state = {
        ...state,
        links: [
          {
            id: '00000000-0000-4000-8000-0000000018a1',
            version_id: V2,
            version_number: 2,
            created_at: '2026-11-21T06:00:00.000Z',
            expires_at: '2026-11-28T06:00:00.000Z',
          },
        ],
      };
      return Promise.resolve({
        id: '00000000-0000-4000-8000-0000000018a1',
        version_id: V2,
        token: 'a'.repeat(43),
        path: `/shared/room/${'a'.repeat(43)}`,
        expires_at: '2026-11-28T06:00:00.000Z',
      });
    }
    if (key === `GET /rooms/versions/${V2}/people`) return Promise.resolve(peopleWith(personShare));
    if (key === `POST /rooms/versions/${V2}/people`) {
      const body = opts?.body as { note?: string };
      if (body.note?.includes('98765'))
        return Promise.reject(new ApiError('BLOCKED_TEXT', 422, 'x', {}));
      personShare = { id: SENT, sent_at: '2026-12-27T06:00:00.000Z' };
      return Promise.resolve(peopleWith(personShare));
    }
    if (key.startsWith(`DELETE /rooms/versions/${V2}/shares/`)) {
      if (path.endsWith(SENT)) personShare = null;
      state = { ...state, links: [] };
      return Promise.resolve(undefined);
    }
    if (key === `POST /rooms/versions/${V2}/shares/revoke-all`) {
      const revoked = state.links.length + (personShare ? 1 : 0);
      personShare = null;
      state = { ...state, links: [] };
      return Promise.resolve({ revoked });
    }
    if (key === `POST /rooms/versions/${V2}/approve`) {
      state = {
        ...state,
        approval: {
          version_id: V2,
          version_number: 2,
          approved_by_first_name: 'Meera',
          approved_by_me: true,
          approved_at: '2026-11-21T07:00:00.000Z',
        },
      };
      return Promise.resolve(state);
    }
    if (key === `POST /rooms/projects/${PROJECT}/approval/withdraw`) {
      state = { ...state, approval: null };
      return Promise.resolve(state);
    }
    if (key === `POST /rooms/versions/${V2}/send`) {
      const body = opts?.body as { note?: string };
      if (body.note?.includes('98765'))
        return Promise.reject(new ApiError('BLOCKED_TEXT', 422, 'x', {}));
      return Promise.resolve({});
    }
    return Promise.reject(new Error(`unexpected ${key}`));
  });
}

const render = async (shortLinks?: boolean) => {
  show(
    <RedesignShareSheet
      projectId={PROJECT}
      projectTitle="TEST FIXTURE bedroom"
      version={version}
      versions={[photo, version]}
      onClose={jest.fn()}
      shortLinks={shortLinks}
    />,
  );
  await flush();
};

beforeEach(() => {
  more = [];
  mockRequest.mockReset();
});

describe('EC-018 share this version', () => {
  it('says what people will see, and lists only conversations that can take it', async () => {
    serve();
    await render();
    expect(screen.getByText(SHARE.lede)).toBeTruthy();
    expect(screen.getAllByRole('radio', { name: /TEST FIXTURE Studio/ })).toHaveLength(1);
  });

  it('approval is confirmed first, then shows with the date, and can be withdrawn', async () => {
    serve();
    await render();
    await press(SHARE.approve);
    expect(calls('POST', `/rooms/versions/${V2}/approve`)).toHaveLength(0);
    expect(screen.getByText(SHARE.approveBody)).toBeTruthy();
    // The photo is stored as number 1; members call the first design Version 1 (RR-6).
    expect(screen.getByTestId('approval-facts').props.accessibilityLabel).toContain('Version: 1.');
    await press(SHARE.approveConfirm);
    expect(calls('POST', `/rooms/versions/${V2}/approve`)[0]![1]!.body).toEqual({ confirm: true });
    expect(screen.getByText(/Version 2 has your approval, given on/)).toBeTruthy();
    await press(SHARE.withdraw);
    expect(screen.getByText(SHARE.withdrawn)).toBeTruthy();
  });

  it('makes a 7-day link, shows when it ends, and stops it', async () => {
    serve();
    await render();
    await act(async () => {
      fireEvent.press(screen.getByRole('radio', { name: SHARE.days7 }));
      await Promise.resolve();
    });
    await press(SHARE.makeLink);
    expect(calls('POST', `/rooms/versions/${V2}/shares`)[0]![1]!.body).toEqual({
      expiry: '7_days',
    });
    expect(screen.getByText(/Works until/)).toBeTruthy();
    await press(SHARE.stop);
    expect(screen.getByText(SHARE.stopped)).toBeTruthy();
    expect(screen.queryByText(/Works until/)).toBeNull();
  });

  it('sends to the chosen professional; a note with a number is refused in words', async () => {
    serve();
    await render();
    await act(async () => {
      fireEvent.press(screen.getByRole('radio', { name: /TEST FIXTURE Studio/ }));
      await Promise.resolve();
    });
    fireEvent.changeText(screen.getByLabelText(SHARE.note), 'Call 98765 43210');
    await press(SHARE.send);
    expect(screen.getByText(SHARE.sendBlocked)).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText(SHARE.note), 'What do you think?');
    await press(SHARE.send);
    const sent = calls('POST', `/rooms/versions/${V2}/send`);
    expect(sent.at(-1)![1]!.body).toEqual({ conversation_id: CONV, note: 'What do you think?' });
    expect(screen.getByText(SHARE.sent('TEST FIXTURE Studio'))).toBeTruthy();
  });
  it('opens Send under the person chosen, and says there that it was sent', async () => {
    more = [
      {
        ...conversation,
        id: '00000000-0000-4000-8000-0000000018c3',
        counterpart: { ...conversation.counterpart, display_name: 'TEST FIXTURE Second' },
      },
    ];
    serve();
    await render();
    const order = () => {
      const all = JSON.stringify(screen.toJSON());
      return [all.indexOf('TEST FIXTURE Studio'), all.lastIndexOf('TEST FIXTURE Second')] as const;
    };
    await act(async () => {
      fireEvent.press(screen.getByRole('radio', { name: /TEST FIXTURE Studio/ }));
      await Promise.resolve();
    });
    const at = JSON.stringify(screen.toJSON()).indexOf(SHARE.note);
    expect(at).toBeGreaterThan(order()[0]);
    expect(at).toBeLessThan(order()[1]);
    await press(SHARE.send);
    const said = JSON.stringify(screen.toJSON()).indexOf(SHARE.sent('TEST FIXTURE Studio'));
    expect(said).toBeGreaterThan(order()[0]);
    expect(said).toBeLessThan(order()[1]);
  });

  it('ARD 13: an image still being checked cannot be shared or sent yet, said in words', async () => {
    serve();
    const base = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation((path: string, opts?: RequestOpts) =>
      (opts?.method ?? 'GET') === 'POST' &&
      (path === `/rooms/versions/${V2}/shares` || path === `/rooms/versions/${V2}/send`)
        ? Promise.reject(new ApiError('AI_OUTPUT_UNDER_REVIEW', 409, 'x', { state: 'checking' }))
        : base(path, opts),
    );
    await render();
    await press(SHARE.makeLink);
    expect(screen.getByText(AI_REVIEW.checking)).toBeTruthy();
    expect(screen.queryByText(/Works until/)).toBeNull();
  });
});

describe('AI-12 Save and share: short links and one stop for all', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    serve();
  });
  it('makes a 14-day link unless another life is picked, then stops them all and says what stays', async () => {
    await render(true);
    expect(screen.queryByText(SHARE.days30)).toBeNull();
    await press(SHARE.makeLink);
    fireEvent.press(screen.getByLabelText(SAVE_SHARE_COPY.days[1]));
    await press(SHARE.makeLink);
    expect(calls('POST', `/rooms/versions/${V2}/shares`).map(([, o]) => o?.body)).toEqual([
      { expires_in_days: 14 },
      { expires_in_days: 1 },
    ]);
    await press(SAVE_SHARE_COPY.stopAll);
    expect(calls('POST', `/rooms/versions/${V2}/shares/revoke-all`)).toHaveLength(1);
    expect(
      screen.getByText(`${SAVE_SHARE_COPY.stoppedAll} ${SAVE_SHARE_COPY.copiesStay}`),
    ).toBeTruthy();
    expect(screen.queryByTestId('share-stop-all')).toBeNull();
  });
  it('with the switch off nothing changes: 30 or 7 days, no "stop all"', async () => {
    await render();
    await press(SHARE.makeLink);
    expect(calls('POST', `/rooms/versions/${V2}/shares`)[0]![1]!.body).toEqual({
      expiry: '30_days',
    });
    expect(screen.queryByTestId('share-stop-all')).toBeNull();
  });
});

describe('AI-12 FR-5: send to a person on the home project', () => {
  beforeEach(serve);
  const pick = async () => {
    fireEvent.press(screen.getByRole('radio', { name: 'Ravi, can view' }));
    await flush();
  };

  it('sends this version with a note, shows who has it, and stops it', async () => {
    await render(true);
    expect(screen.getByText(/Family and professionals on TEST FIXTURE flat/)).toBeTruthy();
    expect(screen.queryByTestId('send-to-person')).toBeNull();
    await pick();
    fireEvent.changeText(screen.getByLabelText(SEND_TO_PEOPLE_COPY.note), 'Call 98765 43210');
    await press('Send, Ravi');
    expect(screen.getByText(SHARE.sendBlocked)).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText(SEND_TO_PEOPLE_COPY.note), 'Do you like it?');
    await press('Send, Ravi');
    expect(calls('POST', `/rooms/versions/${V2}/people`).at(-1)![1]!.body).toEqual({
      user_id: RAVI,
      note: 'Do you like it?',
    });
    expect(screen.getByText('Sent to Ravi.')).toBeTruthy();
    expect(screen.getByText('Sent to Ravi')).toBeTruthy();
    await press('Stop sharing, Ravi');
    expect(calls('DELETE', `/rooms/versions/${V2}/shares/${SENT}`)).toHaveLength(1);
    expect(screen.getByText(SHARE.stoppedSend)).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Ravi, can view' })).toBeTruthy();
  });

  it('the one button that stops all covers a person, and the list is read again', async () => {
    await render(true);
    expect(screen.queryByTestId('share-stop-all')).toBeNull();
    await pick();
    await press('Send, Ravi');
    await press(SAVE_SHARE_COPY.stopAll);
    expect(screen.getByRole('radio', { name: 'Ravi, can view' })).toBeTruthy();
    expect(screen.queryByTestId('share-stop-all')).toBeNull();
  });

  it('is not there while the save and share step is off', async () => {
    await render();
    expect(screen.queryByTestId('send-to-people')).toBeNull();
    expect(calls('GET', `/rooms/versions/${V2}/people`)).toHaveLength(0);
  });
});

describe('AI-12 FR-5: opening a design somebody sent', () => {
  const received = {
    project_title: 'TEST FIXTURE bedroom',
    version_number: 1,
    kind: 'ai_redesign',
    made_with_ai: true,
    image_url: 'https://files.test/after.jpg',
    before_url: 'https://files.test/before.jpg',
    urls_expire_at: '2099-01-01T00:00:00.000Z',
    created_at: '2026-12-19T10:00:00.000Z',
    approved: false,
    output_level: 1,
    output_level_reason: null,
    style: 'Japandi',
    sent_at: '2026-12-20T10:00:00.000Z',
  };
  const open = async (conversationId?: string) => {
    show(<ReceivedDesignScreen shareId={SENT} conversationId={conversationId} />);
    await flush();
  };

  it('from a person: who, the label with its date, the style and the note', async () => {
    mockRequest.mockResolvedValue({
      ...received,
      from_first_name: 'Meera',
      note: 'Do you like it?',
    });
    await open();
    expect(mockRequest.mock.calls[0]![0]).toBe(`/rooms/sent-to-me/${SENT}`);
    // The picture is read once, not over and over, while its address is still good.
    await flush();
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(screen.getByText('From Meera, a Tatva AI concept')).toBeTruthy();
    expect(screen.getByTestId('received-design-label')).toHaveTextContent(
      'Tatva AI concept, not measured. Not to scale. 19 Dec 2026',
    );
    expect(screen.getByTestId('output-level-1')).toBeTruthy();
    expect(screen.getByText('Style: Japandi')).toBeTruthy();
    expect(screen.getByText('Do you like it?')).toBeTruthy();
    expect(screen.getByTestId('before-after-frame')).toBeTruthy();
    // The photo is the sender's, not the reader's.
    expect(screen.getAllByLabelText(/^Their photo/).length).toBeGreaterThan(0);
    expect(screen.queryAllByLabelText(/Your photo/)).toHaveLength(0);
  });

  it('from a conversation it reads the conversation share', async () => {
    mockRequest.mockResolvedValue({ ...received, homeowner_first_name: 'Meera' });
    await open(CONV);
    expect(mockRequest.mock.calls[0]![0]).toBe(`/rooms/received/${CONV}/${SENT}`);
    expect(screen.getByText('From Meera, a Tatva AI concept')).toBeTruthy();
  });

  it('says it is no longer shared, and offers another try when the read fails', async () => {
    mockRequest.mockRejectedValue(new ApiError('NOT_FOUND', 404, 'x', {}));
    await open();
    expect(screen.getByText('This design is no longer shared.')).toBeTruthy();
    screen.unmount();
    mockRequest.mockRejectedValueOnce(new ApiError('INTERNAL_ERROR', 500, 'x', {}));
    mockRequest.mockResolvedValue({ ...received, from_first_name: null, note: null });
    await open();
    expect(screen.getByText(RECEIVED.failed)).toBeTruthy();
    await press('Try again');
    expect(screen.getByText('From Someone, a Tatva AI concept')).toBeTruthy();
  });
});
