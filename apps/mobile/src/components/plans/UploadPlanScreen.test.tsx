import { act, fireEvent, screen } from '@testing-library/react-native';
import type * as LinksModule from '@/lib/links';
import type { Features } from '@/lib/features';
import { createChoices } from '@/lib/nav-v3';
import { show } from '@/lib/testing/fixtures';
import { UPLOAD_PLAN_COPY, UploadPlanScreen } from './UploadPlanScreen';

// PS-06 (FR-1): "Upload a plan" on the phone's Create sheet, only with the switch on, and the
// screen it opens hands the upload to a computer.
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  useSegments: () => ['plans'],
  useFocusEffect: () => undefined,
}));
const mockCopy = jest.fn((_text: string) => Promise.resolve(true));
jest.mock('expo-clipboard', () => ({ setStringAsync: (t: string) => mockCopy(t) }));
jest.mock('@/lib/links', () => ({
  ...jest.requireActual<typeof LinksModule>('@/lib/links'),
  websiteUrl: (path: string) => `https://app.example.test${path}`,
}));

const on = { state: 'on' as const, missing: [] };
const features = (ids: string[]) =>
  Object.fromEntries(ids.map((id) => [id, on])) as unknown as Features;

it('is on the Create sheet for both roles only while the switch and the viewer are on', () => {
  const both = features(['mvx_plan_upload_in_project', 'plan_app_viewer']);
  for (const role of ['homeowner', 'professional'] as const) {
    expect(createChoices(both, false, role)).toContainEqual(
      expect.objectContaining({ id: 'upload_plan', route: '/plans/upload' }),
    );
    for (const off of [features(['plan_app_viewer']), features(['mvx_plan_upload_in_project'])])
      expect(createChoices(off, false, role).map((c) => c.id)).not.toContain('upload_plan');
  }
});

it('the plan row above it no longer says "or upload a plan"', () => {
  const plan = (ids: string[]) =>
    createChoices(
      features(['plan_generation', 'plan_app_viewer', ...ids]),
      false,
      'homeowner',
    ).find((c) => c.id === 'plan')?.title;
  expect(plan([])).toBe('Plan my home or upload a plan');
  expect(plan(['mvx_plan_upload_in_project', 'plan_app_viewer'])).toBe('Plan my home');
});

it('says the upload is done on a computer and copies the upload link', async () => {
  show(<UploadPlanScreen />);
  expect(screen.getByText(UPLOAD_PLAN_COPY.where)).toBeTruthy();
  fireEvent.press(screen.getByTestId('upload-plan-copy'));
  await act(() => Promise.resolve());
  expect(mockCopy).toHaveBeenCalledWith('https://app.example.test/studio/plan?upload=1');
  expect(screen.getByText(UPLOAD_PLAN_COPY.copied)).toBeTruthy();
  expect(screen.queryByText(UPLOAD_PLAN_COPY.inProject)).toBeNull();
});

it('from a project: the link puts the plan into that project, and the screen says so', async () => {
  show(<UploadPlanScreen projectId="p 1" />);
  expect(screen.getByText(UPLOAD_PLAN_COPY.inProject)).toBeTruthy();
  fireEvent.press(screen.getByTestId('upload-plan-copy'));
  await act(() => Promise.resolve());
  expect(mockCopy).toHaveBeenLastCalledWith(
    'https://app.example.test/studio/plan?upload=1&project=p%201',
  );
});
