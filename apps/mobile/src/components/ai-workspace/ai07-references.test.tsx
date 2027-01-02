import type { IdeaDetail, WorkspaceProject, WorkspaceReference } from '@tatva/contracts';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError } from '@/lib/api';
import { MoodboardPieces } from './MoodboardPieces';
import { BasedOn, LibraryFirst, LookReferences, ReferenceWords } from './ReferenceTools';

// AI-07 on the phone. Every value here is a TEST FIXTURE.
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/components/ai/PrivateImage', () => ({ PrivateImage: () => null }));
const mockPieces = jest.fn<Promise<unknown>, [string]>();
jest.mock('@/lib/canvas/moodboard-products', () => ({
  productsApi: { list: (id: string) => mockPieces(id) },
}));
let mockAllowed = true;
jest.mock('@/lib/api', () => {
  const real = jest.requireActual<{ api: object }>('@/lib/api');
  return {
    ...real,
    api: {
      ...real.api,
      request: (path: string) =>
        Promise.resolve(
          path.startsWith('/collections/items/')
            ? {
                item: {
                  id: '00000000-0000-4000-8000-000000000008',
                  title: 'TEST Oak kitchen',
                  credit: 'Photo: TEST Person',
                },
                ...(mockAllowed ? { ai_reference: true } : {}),
              }
            : mockAllowed
              ? { allowed: true }
              : { allowed: false, reason: 'not_allowed' },
        ),
    },
  };
});

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const wrap = (node: ReactNode) =>
  render(<SafeAreaProvider initialMetrics={metrics}>{node}</SafeAreaProvider>);
const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
  });
};
const ref = (over: Partial<WorkspaceReference> = {}): WorkspaceReference => ({
  id: ID(1),
  file_id: ID(2),
  role: 'style',
  status: 'ready',
  analysis: {
    palette: ['#aa8866', '#ffffff'],
    materials: ['oak'],
    furniture: [],
    lighting: [],
    style_words: ['warm-timber', 'white-walls'],
    style_match: null,
    composition: { view: 'wide', height: 'eye_level' },
    mood: [],
    contains_people: false,
    contains_text: false,
    contains_logo_or_brand: false,
    refusal: null,
    notes: [],
    flags: { injection_suspected: false },
  },
  created_at: '2026-12-20T10:00:00.000Z',
  ...over,
});
const project = (references: WorkspaceReference[]) =>
  ({
    id: ID(9),
    references,
    references_state: 'on',
    limits: { max_references: 3 },
  }) as unknown as WorkspaceProject;
const look = (p: WorkspaceProject, over: object = {}) => {
  const addReference = jest.fn(() =>
    Promise.resolve({
      ok: false,
      status: 403,
      code: 'FORBIDDEN',
      details: { reason: 'reference_rights' },
    }),
  );
  const addMoodboardReferences = jest.fn(() => Promise.resolve({ ok: true, data: p }));
  const props = {
    project: p,
    idea: null,
    moodboardId: null,
    offline: false,
    withConsent: (run: () => void) => run(),
    addReference,
    addMoodboardReferences,
    patchReference: jest.fn(),
    removeReference: jest.fn(),
    ...over,
  };
  return {
    addReference,
    addMoodboardReferences,
    node: <LookReferences {...(props as unknown as Parameters<typeof LookReferences>[0])} />,
  };
};
const idea = { id: ID(5) } as unknown as IdeaDetail;

describe('AI-07 references on the look step', () => {
  beforeEach(() => {
    mockAllowed = true;
  });
  it('sends an idea with the first free part, and says why it was refused', async () => {
    const v = look(project([ref(), ref({ id: ID(3) })]), { idea });
    wrap(v.node);
    await flush();
    fireEvent.press(screen.getByTestId('look-idea-add'));
    await flush();
    expect(v.addReference).toHaveBeenCalledWith({
      source: { kind: 'idea', id: ID(5) },
      role: 'colour',
    });
    expect(screen.getByTestId('look-references-error')).toHaveTextContent(
      'The owner has not allowed this image as a reference.',
    );
  });
  it('offers no button for an idea that may not be used', async () => {
    mockAllowed = false;
    wrap(look(project([]), { idea }).node);
    await flush();
    expect(screen.queryByTestId('look-idea-add')).toBeNull();
    expect(screen.getByTestId('look-idea-refused')).toBeTruthy();
  });
  it('offers a library picture with its credit, and sends it on the press only', async () => {
    const v = look(project([ref()]), { libraryId: ID(8) });
    wrap(v.node);
    await flush();
    expect(screen.getByText('From the Design Library: TEST Oak kitchen')).toBeTruthy();
    expect(screen.getByText(/^Photo: TEST Person\. /)).toBeTruthy();
    expect(v.addReference).not.toHaveBeenCalled();
    fireEvent.press(screen.getByTestId('look-library-add'));
    await flush();
    expect(v.addReference).toHaveBeenCalledWith({
      source: { kind: 'collection_item', id: ID(8) },
      role: 'style',
    });
  });
  it('offers no button for a library picture Tatva AI may not use', async () => {
    mockAllowed = false;
    const view = wrap(look(project([]), { libraryId: ID(8) }).node);
    await flush();
    expect(screen.queryByTestId('look-library-add')).toBeNull();
    expect(screen.getByText(/This library picture cannot be used in Tatva AI\./)).toBeTruthy();
    view.unmount();
    wrap(<LibraryFirst itemId={ID(8)} />);
    await flush();
    expect(screen.queryByTestId('designer-library')).toBeNull();
  });
  it('says on the photo step that the library picture waits for the Look step', async () => {
    wrap(<LibraryFirst itemId={ID(8)} />);
    await flush();
    expect(screen.getByText(/Add a photo of your room first\./)).toBeTruthy();
  });
  it('adds a moodboard once, on the press only, and not offline', async () => {
    const v = look(project([]), { moodboardId: ID(6) });
    const view = wrap(v.node);
    await flush();
    expect(v.addMoodboardReferences).not.toHaveBeenCalled();
    const b = screen.getByTestId('look-moodboard-add');
    fireEvent.press(b);
    fireEvent.press(b);
    await flush();
    expect(v.addMoodboardReferences).toHaveBeenCalledTimes(1);
    view.unmount();
    const off = look(project([]), { moodboardId: ID(6), offline: true });
    wrap(off.node);
    fireEvent.press(screen.getByTestId('look-moodboard-add'));
    expect(off.addMoodboardReferences).not.toHaveBeenCalled();
  });
});

describe('AI-07 the reading line', () => {
  it('is shown in words and can be changed', async () => {
    const onSave = jest.fn(() => Promise.resolve(true));
    wrap(<ReferenceWords reference={ref()} busy={false} onSave={onSave} />);
    expect(screen.getByText('Taking: Warm timber, white walls')).toBeTruthy();
    fireEvent.press(screen.getByTestId(`ws-ref-words-edit-${ID(1)}`));
    fireEvent.changeText(screen.getByTestId(`ws-ref-input-${ID(1)}`), 'Dark oak, linen');
    fireEvent.press(screen.getByTestId(`ws-ref-save-${ID(1)}`));
    await flush();
    expect(onSave).toHaveBeenCalledWith(['Dark oak', 'linen']);
  });
});

describe('AI-07 Based on', () => {
  it('names the pictures the run used, never one added later, and opens the source', () => {
    const p = project([
      ref({ source: { kind: 'moodboard_item', id: ID(7), document_id: ID(6) } }),
      ref({ id: ID(4), role: 'colour', created_at: '2026-12-22T10:00:00.000Z' }),
    ]);
    wrap(<BasedOn project={p} run={{ created_at: '2026-12-21T10:00:00.000Z' }} />);
    expect(screen.queryByText('Colour')).toBeNull();
    fireEvent.press(screen.getByTestId(`ws-based-on-${ID(1)}`));
    expect(router.push).toHaveBeenCalledWith(`/canvas/${ID(6)}`);
  });
  it('opens a library picture on its own page', () => {
    const p = project([ref({ source: { kind: 'collection_item', id: ID(8) } })]);
    wrap(<BasedOn project={p} run={{ created_at: '2026-12-21T10:00:00.000Z' }} />);
    fireEvent.press(screen.getByTestId(`ws-based-on-${ID(1)}`));
    expect(router.push).toHaveBeenCalledWith(`/designs/${ID(8)}`);
  });
});

describe('AI-07 FR-3 the furniture on a moodboard', () => {
  const list = (...names: string[]) => ({
    items: names.map((name) => ({ name, status: 'active' })),
  });
  const pieces = (over: Partial<Parameters<typeof MoodboardPieces>[0]> = {}) => {
    const onUse = jest.fn();
    const props = { documentId: ID(70), sentence: 'Calm', offline: false, onUse, ...over };
    return { onUse, node: <MoodboardPieces {...props} /> };
  };
  beforeEach(() => mockPieces.mockReset());

  it('puts the pieces in the sentence in one press, and says their photos are not sent', async () => {
    mockPieces.mockResolvedValue(list('TEST Cane sofa', 'TEST Oak table'));
    const v = pieces();
    const view = wrap(v.node);
    await flush();
    expect(mockPieces).toHaveBeenCalledWith(ID(70));
    expect(screen.getByText(/Their photos are not sent to Tatva AI/)).toBeTruthy();
    fireEvent.press(screen.getByTestId('look-pieces-use'));
    const said = 'Calm. With TEST Cane sofa, TEST Oak table';
    expect(v.onUse).toHaveBeenCalledWith(said);
    view.unmount();
    wrap(pieces({ sentence: said }).node);
    await flush();
    expect(screen.queryByTestId('look-pieces-use')).toBeNull();
    expect(screen.getByText(/These pieces are in your sentence/)).toBeTruthy();
  });

  it('shows nothing for a moodboard deleted since', async () => {
    mockPieces.mockRejectedValue(new ApiError('NOT_FOUND', 404, 'r'));
    wrap(pieces().node);
    await flush();
    expect(screen.queryByTestId('look-pieces-failed')).toBeNull();
  });

  it('reads again after a failure, and shows nothing for a moodboard without products', async () => {
    mockPieces.mockRejectedValueOnce(new Error('lost')).mockResolvedValue(list());
    wrap(pieces().node);
    await flush();
    fireEvent.press(screen.getByTestId('look-pieces-retry'));
    await flush();
    expect(mockPieces).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('look-pieces')).toBeNull();
    expect(screen.queryByTestId('look-pieces-failed')).toBeNull();
  });
});
