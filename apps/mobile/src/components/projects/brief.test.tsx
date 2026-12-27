import type { HomeProjectDetail } from '@tatva/contracts';
import { emptyRequirements } from '@tatva/design';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { BLANK_FORM } from '@/lib/plan-create';
import { answersFromForm, briefApi, BriefClash, fieldOfRow } from '@/lib/project-brief';
import { BriefEditSheet } from './BriefEditSheet';

const mockRequest = jest.fn<Promise<unknown>, [string, { method?: string; body?: unknown }?]>();
jest.mock('@/lib/api', () => ({
  ...jest.requireActual<object>('@/lib/api'),
  api: { request: (...a: [string, { method?: string }?]) => mockRequest(...a) },
}));
jest.mock('@/lib/connection', () => ({
  ...jest.requireActual<object>('@/lib/connection'),
  useOfflineGate: () => ({ disabled: false, reason: undefined }),
}));

const HP = '00000000-0000-4000-8000-000000000001';
const detail = (over: Partial<HomeProjectDetail> = {}) =>
  ({ id: HP, name: 'My home', brief: null, requirements: null, ...over }) as HomeProjectDetail;
let now: HomeProjectDetail;
const patches = () =>
  mockRequest.mock.calls.filter(([, o]) => o?.method === 'PATCH').map(([, o]) => o!.body);
const metrics = {
  frame: { x: 0, y: 0, width: 360, height: 800 },
  insets: { top: 24, bottom: 0, left: 0, right: 0 },
};
const show = (ui: ReactElement) =>
  render(<SafeAreaProvider initialMetrics={metrics}>{ui}</SafeAreaProvider>);
const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

beforeEach(() => {
  now = detail();
  mockRequest.mockReset();
  mockRequest.mockImplementation((_, o) => {
    if (o?.method === 'PATCH') now = { ...now, ...(o.body as object) };
    return Promise.resolve(now);
  });
});

describe('the brief, one answer at a time (029, 030)', () => {
  it('knows which answer a row stands for', () => {
    expect(fieldOfRow('bedrooms')).toBe('bedrooms');
    expect(fieldOfRow('extra:pooja')).toBe('extras');
    expect(fieldOfRow('wish:abc')).toBe('wishes');
    expect(fieldOfRow('attached_baths')).toBeNull();
  });

  it('what the person put in the plan form is their answer, never "Filled in by Tatva"', () => {
    const r = answersFromForm(BLANK_FORM.brief);
    expect(r.bedrooms).toBe(2);
    expect(Object.values(r.sources).every((s) => s.kind === 'answered')).toBe(true);
  });

  it('keeps the other answers, and the brief line beside them in step', async () => {
    now = detail({ brief: BLANK_FORM.brief });
    await briefApi.answer(HP, 'bedrooms', { bedrooms: 3 }, '3 bedrooms');
    expect(patches()).toEqual([
      expect.objectContaining({
        requirements: expect.objectContaining({ bedrooms: 3, bathrooms: 2 }) as unknown,
        brief: expect.objectContaining({ bedrooms: 3, bathrooms: 2 }) as unknown,
      }),
    ]);
  });

  it('an answer that cannot stand beside another is refused, and nothing is saved', async () => {
    now = detail({ requirements: { ...emptyRequirements(), bathrooms: 3, attached_baths: 3 } });
    await expect(
      briefApi.answer(HP, 'bathrooms', { bathrooms: 1 }, '1 bathroom'),
    ).rejects.toBeInstanceOf(BriefClash);
    expect(patches()).toEqual([]);
  });

  it('a plan made in a project that already has a brief leaves it alone', async () => {
    now = detail({ requirements: emptyRequirements() });
    await briefApi.startFrom(HP, BLANK_FORM.brief);
    expect(patches()).toEqual([]);
  });

  it('picks an answer, sets it and saves it', async () => {
    const saved = jest.fn();
    const close = jest.fn();
    show(
      <BriefEditSheet projectId={HP} target={{ field: 'pick' }} onClose={close} onSaved={saved} />,
    );
    await flush();
    fireEvent.press(screen.getByTestId('brief-pick-extras'));
    fireEvent.press(screen.getByRole('button', { name: 'Study' }));
    fireEvent.press(screen.getByTestId('brief-save'));
    await flush();
    expect(patches()).toEqual([
      { requirements: expect.objectContaining({ extras: ['study'] }) as unknown },
    ]);
    expect(saved).toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
  });

  it('keeps the city as typed, and asks for one when it is left empty (INT-01)', async () => {
    show(
      <BriefEditSheet
        projectId={HP}
        target={{ field: 'pick' }}
        onClose={jest.fn()}
        onSaved={jest.fn()}
      />,
    );
    await flush();
    fireEvent.press(screen.getByTestId('brief-pick-city'));
    fireEvent.press(screen.getByTestId('brief-save'));
    await flush();
    expect(patches()).toEqual([]);
    expect(screen.getByText('Write the name of your city.')).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('brief-city'), ' Pune ');
    fireEvent.press(screen.getByTestId('brief-save'));
    await flush();
    expect(patches()).toEqual([
      { requirements: expect.objectContaining({ city: 'Pune' }) as unknown },
    ]);
  });

  it('takes the city off again', async () => {
    now = detail({ requirements: { ...emptyRequirements(), city: 'Pune' } });
    show(
      <BriefEditSheet
        projectId={HP}
        target={{ field: 'city' }}
        onClose={jest.fn()}
        onSaved={jest.fn()}
      />,
    );
    await flush();
    fireEvent.press(screen.getByTestId('brief-off'));
    await flush();
    expect(patches()).toEqual([
      { requirements: expect.objectContaining({ city: null }) as unknown },
    ]);
  });

  it('takes one wish off and keeps the rest', async () => {
    now = detail({ requirements: { ...emptyRequirements(), wishes: ['A swing', 'A bar'] } });
    show(
      <BriefEditSheet
        projectId={HP}
        target={{ field: 'wishes', wish: 'A swing' }}
        onClose={jest.fn()}
        onSaved={jest.fn()}
      />,
    );
    await flush();
    expect(screen.queryByTestId('brief-save')).toBeNull();
    fireEvent.press(screen.getByTestId('brief-off'));
    await flush();
    expect(patches()).toEqual([
      { requirements: expect.objectContaining({ wishes: ['A bar'] }) as unknown },
    ]);
  });

  it('a save that fails says so and keeps the sheet open', async () => {
    const close = jest.fn();
    show(
      <BriefEditSheet
        projectId={HP}
        target={{ field: 'bedrooms' }}
        onClose={close}
        onSaved={jest.fn()}
      />,
    );
    await flush();
    fireEvent.press(screen.getByRole('button', { name: 'Increase bedrooms' }));
    mockRequest.mockRejectedValue(new Error('down'));
    fireEvent.press(screen.getByTestId('brief-save'));
    await flush();
    expect(screen.getByText('This could not be saved. Try again.')).toBeTruthy();
    expect(close).not.toHaveBeenCalled();
  });
});
