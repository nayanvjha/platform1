import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NO_FILTERS, type Filters } from '@/lib/discovery';
import { ASK_PHOTO, ImageViewer } from '../ImageViewer';
import { ConversationLook, LookAttachment } from '../messaging/EnquiryLook';
import { DirectoryFilters, SavedSearches } from './DirectoryFilters';

/** HZ-06 filters and saved searches; INT-03 look cards and "Ask about this photo". */
const mockRequest = jest.fn<Promise<unknown>, [string, { method?: string; body?: unknown }?]>();
let mockFlags: Record<string, { state: string }> = {};
const mockStyles = jest.fn<Promise<unknown>, []>();
const mockIdea = jest.fn<Promise<unknown>, [string]>();
jest.mock('@/lib/api', () => ({
  ...jest.requireActual<object>('@/lib/api'),
  api: { request: (...a: [string, { method?: string }?]) => mockRequest(...a) },
}));
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatures: () => mockFlags,
}));
jest.mock('@/lib/ideas', () => ({
  ideasApi: { styles: () => mockStyles(), detail: (i: string) => mockIdea(i) },
}));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const on = { state: 'on' };
const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
const names = ['Warm', 'Classic', 'Coastal', 'Rustic'];
const onChange = jest.fn<void, [Filters]>();
const filters = (over: Partial<Filters> = {}, signedIn = true) => {
  const props = { visible: true, draft: { ...NO_FILTERS, ...over }, onChange, signedIn };
  return render(
    <>
      <DirectoryFilters {...props} />
      <SavedSearches {...props} />
    </>,
  );
};

beforeEach(() => {
  jest.clearAllMocks();
  mockFlags = { mvx_reviews: on, mvx_saved_searches: on, mvx_look_search: on };
  mockStyles.mockResolvedValue({ data: names.map((name, i) => ({ id: id(i + 1), name })) });
  mockRequest.mockResolvedValue({ searches: [], limit: 10 });
});

describe('DirectoryFilters', () => {
  it('takes three styles at most, and lets one go', async () => {
    const three = [id(1), id(2), id(3)];
    filters({ styleIds: three });
    await flush();
    fireEvent.press(screen.getByText('Rustic'));
    expect(onChange.mock.calls[0]![0].styleIds).toEqual(three);
    fireEvent.press(screen.getByText('Classic'));
    expect(onChange.mock.calls[1]![0].styleIds).toEqual([id(1), id(3)]);
  });

  it('offers rating only while reviews are on, and the saved parts only to a member', async () => {
    mockFlags = {};
    const view = filters();
    await flush();
    expect(screen.queryByText('Rating')).toBeNull();
    expect(screen.queryByText('Saved searches')).toBeNull();
    view.unmount();
    mockFlags = { mvx_reviews: on, mvx_saved_searches: on };
    filters({}, false);
    await flush();
    expect(screen.getByText('Rating')).toBeTruthy();
    expect(screen.queryByText('Match my saved ideas')).toBeNull();
    expect(screen.queryByText('Saved searches')).toBeNull();
  });

  it('saves a search in a body, never in the address, and deletes it', async () => {
    mockRequest.mockImplementation((path, o) =>
      Promise.resolve(
        o?.method === 'POST'
          ? { id: id(9), name: 'Near me', query: {}, created_at: '2026-12-22T00:00:00.000Z' }
          : o?.method === 'DELETE'
            ? undefined
            : { searches: [], limit: 10 },
      ),
    );
    filters({ styleIds: [id(1)] });
    await flush();
    fireEvent.changeText(screen.getByLabelText('Name this search'), 'Near me');
    fireEvent.press(screen.getByText('Save this search'));
    await flush();
    const post = mockRequest.mock.calls.find(([, o]) => o?.method === 'POST')!;
    expect(post[0]).toBe('/me/saved-searches');
    expect(post[1]!.body).toMatchObject({ name: 'Near me', query: { style_ids: [id(1)] } });
    fireEvent.press(screen.getByLabelText('Delete saved search Near me'));
    await flush();
    expect(screen.queryByText('Near me')).toBeNull();
  });
});

describe('a saved search for a project (HZ-06 FR-7)', () => {
  it("offers the member's own projects only, sends the one chosen, and shows it on the search", async () => {
    const project = (n: number, name: string, role: string) => ({
      id: id(n),
      name,
      role,
      invite_id: null,
    });
    mockRequest.mockImplementation((path, o) =>
      Promise.resolve(
        path === '/me/projects'
          ? { data: [project(20, 'Our flat', 'owner'), project(21, 'Shared home', 'editor')] }
          : o?.method === 'POST'
            ? {
                id: id(9),
                name: 'Near me',
                query: {},
                created_at: '2026-12-22T00:00:00.000Z',
                home_project: { id: id(20), name: 'Our flat' },
              }
            : { searches: [], limit: 10 },
      ),
    );
    filters();
    await flush();
    expect(mockRequest.mock.calls.map(([p]) => p)).toContain('/me/saved-searches?include=project');
    expect(screen.queryByText('Shared home')).toBeNull();
    fireEvent.press(screen.getByText('Our flat'));
    fireEvent.changeText(screen.getByLabelText('Name this search'), 'Near me');
    fireEvent.press(screen.getByText('Save this search'));
    await flush();
    const post = mockRequest.mock.calls.find(([, o]) => o?.method === 'POST')!;
    expect(post[1]!.body).toMatchObject({ name: 'Near me', home_project_id: id(20) });
    expect(screen.getByText('For Our flat')).toBeTruthy();
    expect(screen.getByLabelText('Use saved search Near me, for Our flat')).toBeTruthy();
  });
});

describe('the look on a message', () => {
  it('shows what will be sent and can be taken off', async () => {
    mockIdea.mockRejectedValue(new Error('gone'));
    const onRemove = jest.fn();
    render(
      <LookAttachment
        look={{ source: 'idea', portfolio_image_id: id(5), style_ids: [id(2)] }}
        onRemove={onRemove}
      />,
    );
    await flush();
    expect(screen.getByText('Classic')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Remove the look from this message'));
    expect(onRemove).toHaveBeenCalled();
  });

  it('is on the conversation only while the switch is on', async () => {
    mockRequest.mockResolvedValue({
      source: 'idea',
      styles: ['Warm'],
      image: null,
      credit: 'Photo: TEST Pro',
    });
    const view = render(<ConversationLook conversationId={id(6)} />);
    await flush();
    expect(screen.getByText('Photo: TEST Pro')).toBeTruthy();
    view.unmount();
    mockRequest.mockClear();
    mockFlags = {};
    render(<ConversationLook conversationId={id(6)} />);
    await flush();
    expect(mockRequest).not.toHaveBeenCalled();
    expect(screen.queryByTestId('look-card')).toBeNull();
  });
});

describe(ASK_PHOTO, () => {
  const images = [1, 2].map((n) => ({ key: `${n}`, uri: 'file:///p.jpg', alt: `Photo ${n}` }));
  const viewer = (onAsk?: (i: number) => void) =>
    render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}
      >
        <ImageViewer visible images={images} index={0} onClose={jest.fn()} onAsk={onAsk} />
      </SafeAreaProvider>,
    );
  it('asks about the photo on screen, and is absent without a handler', () => {
    const onAsk = jest.fn();
    const view = viewer(onAsk);
    fireEvent.press(screen.getByRole('button', { name: 'Next photo' }));
    fireEvent.press(screen.getByRole('button', { name: ASK_PHOTO }));
    expect(onAsk).toHaveBeenCalledWith(1);
    view.unmount();
    viewer();
    expect(screen.queryByRole('button', { name: ASK_PHOTO })).toBeNull();
  });
});
