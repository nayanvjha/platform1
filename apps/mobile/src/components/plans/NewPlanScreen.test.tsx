import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { PlanBrief } from '@tatva/contracts';
import { generateHome } from '@tatva/design';
import type * as ApiModule from '@/lib/api';
import { BLANK_FORM, briefOf, carsIn, formFromRead } from '@/lib/plan-create';
import { NewPlanScreen } from './NewPlanScreen';

/** "Plan a new house": the words fill the form, the engine's layouts show, and one is saved. */
type Opts = { method?: string; body?: Record<string, unknown> };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string, opts?: Opts) => mockRequest(path, opts) } };
});
jest.mock('@/lib/connection', () => ({
  ...jest.requireActual<object>('@/lib/connection'),
  useOfflineGate: () => ({ disabled: false, reason: undefined }),
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
}));

const metrics = {
  frame: { x: 0, y: 0, width: 360, height: 800 },
  insets: { top: 24, bottom: 16, left: 0, right: 0 },
};
const open = (projectId: string | null = null) =>
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <NewPlanScreen projectId={projectId} />
    </SafeAreaProvider>,
  );
const brief = PlanBrief.parse({
  ...BLANK_FORM.brief,
  bedrooms: 3,
  facing: 'east',
});
const read = {
  reader: 'model' as const,
  brief,
  from_words: { plot: '30 x 50', facing: 'facing east', bedrooms: '3 bedrooms' },
  needs: [],
  questions: [],
  language: 'en' as const,
};
const made = generateHome(brief, null, { engine: 'v2' });
const variants = made.ok
  ? made.options
      .slice(0, 1)
      .map((o) => ({ key: o.key, title: o.title, scene: o.scene, findings: [] }))
  : [];
const PID = '00000000-0000-4000-8000-0000000000a1';
const PLAN = '00000000-0000-4000-8000-0000000000b1';

const answer = (over: Record<string, () => Promise<unknown>> = {}) =>
  mockRequest.mockImplementation((path, o) => {
    const key = `${o?.method ?? 'GET'} ${path}`;
    if (over[key]) return over[key]();
    if (key === 'POST /plans/brief/read') return Promise.resolve(read);
    if (key === 'POST /plans/generate') return Promise.resolve({ variants, refused: null });
    if (key === 'POST /home-projects') return Promise.resolve({ id: PID });
    if (key === 'POST /plans') return Promise.resolve({ id: PLAN });
    return Promise.resolve(undefined);
  });
const toLayouts = async () => {
  fireEvent.changeText(screen.getByTestId('new-plan-words'), '30 x 50 plot, 3 bedrooms, parking');
  fireEvent.press(screen.getByTestId('new-plan-read'));
  await waitFor(() => screen.getByTestId('new-plan-reader'));
  fireEvent.press(screen.getByTestId('new-plan-make'));
  await waitFor(() => screen.getByTestId('new-plan-layouts'));
};

beforeEach(() => {
  jest.clearAllMocks();
  answer();
});

describe('Plan a new house', () => {
  it('reads the words, shows the layouts and saves the picked one into a new project', async () => {
    open();
    await toLayouts();
    expect(mockRequest).toHaveBeenCalledWith(
      '/plans/generate',
      expect.objectContaining({
        body: {
          brief: expect.objectContaining({
            bedrooms: 3,
            parking_cars: 1,
            facing: 'east',
          }) as unknown,
        },
      }),
    );
    fireEvent.press(screen.getByTestId(`use-${variants[0]!.key}`));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/plans/${PLAN}?from=list`));
    const posts = mockRequest.mock.calls.filter(([p]) => p === '/plans');
    expect(posts[0]![1]!.body).toMatchObject({ project_id: PID, scene: { name: 'My home' } });
    // What was asked for stays with the project as its brief.
    expect(
      mockRequest.mock.calls.find(([p, o]) => p === '/home-projects' && o?.method === 'POST')![1],
    ).toMatchObject({
      body: { brief: { bedrooms: 3 }, requirements: { bedrooms: 3, parking_cars: 1 } },
    });
  });

  it('saves into the given project without making another', async () => {
    answer({
      [`GET /home-projects/${PID}`]: () => Promise.resolve({ brief: null, requirements: null }),
    });
    open(PID);
    await toLayouts();
    fireEvent.press(screen.getByTestId(`use-${variants[0]!.key}`));
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(mockRequest).toHaveBeenCalledWith(
      `/home-projects/${PID}`,
      expect.objectContaining({
        method: 'PATCH',
        body: expect.objectContaining({
          requirements: expect.objectContaining({ bedrooms: 3 }) as unknown,
        }) as unknown,
      }),
    );
    expect(mockRequest.mock.calls.some(([p]) => p === '/home-projects')).toBe(false);
  });

  const MINE = '99999999-9999-4999-8999-999999999999';
  const HAS_PLAN = '88888888-8888-4888-8888-888888888888';
  const project = (id: string, name: string, role = 'owner') => ({
    id,
    name,
    role,
    invite_id: null,
    last_activity_at: '2026-12-29T01:00:00.000Z',
  });
  const homes = (rooms: number | null) => ({
    'GET /me/projects': () =>
      Promise.resolve({
        data: [
          project(MINE, 'My home'),
          project(HAS_PLAN, 'Flat'),
          project(PLAN, 'Looks only', 'viewer'),
        ],
      }),
    'GET /me/project-cards': () =>
      Promise.resolve({
        data: [
          { id: MINE, rooms, next: null },
          { id: HAS_PLAN, rooms: 4, next: null },
          { id: PLAN, rooms: null, next: null },
        ],
      }),
    [`GET /home-projects/${MINE}`]: () => Promise.resolve({ brief: null, requirements: null }),
  });

  it('saves into the home they already have while it holds no plan', async () => {
    answer(homes(null));
    open();
    fireEvent.changeText(screen.getByTestId('new-plan-words'), '30 x 50 plot, 3 bedrooms');
    fireEvent.press(screen.getByTestId('new-plan-read'));
    await waitFor(() => screen.getByText('A new project'));
    expect(screen.queryByText('Flat')).toBeNull();
    expect(screen.queryByText('Looks only')).toBeNull();
    expect(screen.queryByTestId('new-plan-name')).toBeNull();
    fireEvent.press(screen.getByTestId('new-plan-make'));
    await waitFor(() => screen.getByTestId('new-plan-layouts'));
    fireEvent.press(screen.getByTestId(`use-${variants[0]!.key}`));
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    const saved = mockRequest.mock.calls.find(([p, o]) => p === '/plans' && o?.method === 'POST')!;
    expect(saved[1]!.body).toMatchObject({ project_id: MINE });
    expect(mockRequest.mock.calls.some(([p]) => p === '/home-projects')).toBe(false);
  });

  it('offers their home before "My designs", though that one changed last', async () => {
    answer({
      ...homes(null),
      'GET /me/projects': () =>
        Promise.resolve({
          data: [
            { ...project(HAS_PLAN, 'My designs'), last_activity_at: '2026-12-29T09:00:00.000Z' },
            project(MINE, 'My home'),
          ],
        }),
      'GET /me/project-cards': () =>
        Promise.resolve({
          data: [
            { id: MINE, rooms: null, next: null },
            { id: HAS_PLAN, rooms: null, next: null },
          ],
        }),
    });
    open();
    fireEvent.changeText(screen.getByTestId('new-plan-words'), '30 x 50 plot, 3 bedrooms');
    fireEvent.press(screen.getByTestId('new-plan-read'));
    await waitFor(() => screen.getByText('My designs'));
    fireEvent.press(screen.getByTestId('new-plan-make'));
    await waitFor(() => screen.getByTestId('new-plan-layouts'));
    fireEvent.press(screen.getByTestId(`use-${variants[0]!.key}`));
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    const saved = mockRequest.mock.calls.find(([p, o]) => p === '/plans' && o?.method === 'POST')!;
    expect(saved[1]!.body).toMatchObject({ project_id: MINE });
  });

  it('starts at a new project when only "My designs" holds no plan', async () => {
    answer({
      ...homes(null),
      'GET /me/projects': () => Promise.resolve({ data: [project(MINE, 'My designs')] }),
      'GET /me/project-cards': () =>
        Promise.resolve({ data: [{ id: MINE, rooms: null, next: null }] }),
    });
    open();
    fireEvent.changeText(screen.getByTestId('new-plan-words'), '30 x 50 plot, 3 bedrooms');
    fireEvent.press(screen.getByTestId('new-plan-read'));
    // Still offered, only not chosen for them.
    await waitFor(() => screen.getByText('My designs'));
    expect(screen.getByTestId('new-plan-name')).toBeTruthy();
    fireEvent.press(screen.getByTestId('new-plan-make'));
    await waitFor(() => screen.getByTestId('new-plan-layouts'));
    fireEvent.press(screen.getByTestId(`use-${variants[0]!.key}`));
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    const saved = mockRequest.mock.calls.find(([p, o]) => p === '/plans' && o?.method === 'POST')!;
    expect(saved[1]!.body).toMatchObject({ project_id: PID });
  });

  it('a second project gets a name of its own', async () => {
    answer(homes(5));
    open();
    await toLayouts();
    fireEvent.press(screen.getByTestId(`use-${variants[0]!.key}`));
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(
      mockRequest.mock.calls.find(([p, o]) => p === '/home-projects' && o?.method === 'POST')![1],
    ).toMatchObject({ body: { name: 'My home 2' } });
  });

  it('removes the new project again when its plan is refused, and says so', async () => {
    answer({ 'POST /plans': () => Promise.reject(new Error('refused')) });
    open();
    await toLayouts();
    fireEvent.press(screen.getByTestId(`use-${variants[0]!.key}`));
    await waitFor(() => screen.getByText('Your home could not be saved. Try again.'));
    expect(mockRequest).toHaveBeenCalledWith(
      `/home-projects/${PID}`,
      expect.objectContaining({ method: 'DELETE' }),
    );
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('asks for the plot size instead of guessing it', () => {
    open();
    fireEvent.press(screen.getByTestId('new-plan-fill'));
    fireEvent.press(screen.getByTestId('new-plan-make'));
    expect(screen.getAllByText('Enter 10 to 196')).toHaveLength(2);
    // The screen only reads; nothing about the plan is sent.
    expect(mockRequest.mock.calls.filter(([, o]) => (o?.method ?? 'GET') !== 'GET')).toEqual([]);
  });

  it('says why nothing fits, with the way back to the details', async () => {
    answer({
      'POST /plans/generate': () =>
        Promise.resolve({ variants: [], refused: 'The plot is too small for three bedrooms.' }),
    });
    open();
    await toLayouts();
    expect(screen.getByText('The plot is too small for three bedrooms.')).toBeTruthy();
    fireEvent.press(screen.getByTestId('new-plan-change'));
    expect(screen.getByTestId('new-plan-make')).toBeTruthy();
  });
});

describe('the brief the phone sends', () => {
  it('never fills a side or a facing the person did not state', () => {
    const f = formFromRead({ ...read, from_words: {} }, 'a small house');
    expect([f.widthFt, f.depthFt, f.brief.facing]).toEqual(['', '', null]);
    expect(briefOf(f)).toBeNull();
  });

  it('splits two floors into one valid home the engine can lay out', () => {
    const b = briefOf({
      ...BLANK_FORM,
      widthFt: '30',
      depthFt: '50',
      floors: 2,
      brief: { ...BLANK_FORM.brief, bedrooms: 4, bathrooms: 3, extras: ['pooja', 'balcony'] },
    })!;
    expect(PlanBrief.safeParse(b).success).toBe(true);
    expect(generateHome(b, null, { engine: 'v2' }).ok).toBe(true);
  });

  it('keeps the cars the reader has no field for', () => {
    expect(carsIn('parking for two cars')).toBe(2);
    expect(carsIn('covered parking')).toBe(1);
    expect(carsIn('a garden, no parking')).toBe(0);
  });
});
