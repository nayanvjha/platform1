import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { PORTFOLIO_LIMITS, type PortfolioProjectDetail } from '@tatva/contracts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import PortfolioTab, { P13_COPY } from '@/app/(tabs)/portfolio';
import { P05_COPY } from '@/app/onboarding/pro/portfolio';
import { P07_WORK } from '@/app/onboarding/pro/preview';
import ProjectEditor, { P14_COPY } from '@/app/pro/portfolio/[projectId]';
import { COMMUNITY } from '@/components/community/community-tab-copy';
import { SHELL } from '@/components/nav/shell-copy';
import { ToastProvider } from '@/components/Overlays';
import { ASK, PROVENANCE } from '@/components/portfolio-consent/copy';
import { HELD_LINE } from '@/components/PortfolioCard';
import type * as ApiModule from '@/lib/api';
import { P10_COPY } from '@/lib/dashboard';
import { refreshFeatures, resetFeatures } from '@/lib/features';
import { createChoices } from '@/lib/nav-v3';
import {
  CANNOT_PUBLISH_COPY,
  pickerDropped,
  PORTFOLIO_COPY,
  PORTFOLIO_HELP,
  resetProjectsCache,
} from '@/lib/portfolio';
import { IMPORT_COPY, PUBLISH_REFUSED, STAGE_COPY } from '@/lib/portfolio-import';
import { PORTFOLIO_COUNT_LINES, PORTFOLIO_WORDS, portfolioWords } from '@/lib/portfolio-words';
import { MISSING_LABEL } from '@/lib/professional';

// Tests live outside src/app so expo-router never treats them as routes.
jest.mock('@/lib/upload', () => {
  const actual = jest.requireActual<Record<string, unknown>>('@/lib/upload');
  return { ...actual, uploadFile: jest.fn(), pickImages: jest.fn(), pickImage: jest.fn() };
});
jest.mock('expo-image-manipulator', () => ({ SaveFormat: { JPEG: 'jpeg' }, ImageManipulator: {} }));
jest.mock('expo-file-system', () => ({ UploadType: { MULTIPART: 1 }, File: class {} }));
jest.mock('expo-crypto', () => ({ CryptoDigestAlgorithm: { SHA256: 'SHA-256' } }));
jest.mock('expo-image-picker', () => ({
  getCameraPermissionsAsync: jest.fn(() => Promise.resolve({ granted: false })),
}));

const mockRequest = jest.fn<Promise<unknown>, [string]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string) => mockRequest(path) } };
});

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: { push: () => undefined, replace: () => undefined, canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: () => undefined,
  useNavigation: () => ({ addListener: () => () => undefined, dispatch: () => undefined }),
}));

jest.mock('@/lib/auth', () => ({
  useAuth: () => ({
    state: {
      kind: 'signed_in',
      me: { active_role: 'professional', roles: ['professional'], deletion: null },
    },
    setMe: jest.fn(),
    forget: jest.fn(() => Promise.resolve()),
  }),
}));

const BASE = '/professionals/me/portfolio-projects';
const ID = '00000000-0000-4000-8000-0000000000a1';
const T0 = '2026-10-01T00:00:00.000Z';
const DETAIL: PortfolioProjectDetail = {
  id: ID,
  title: 'Living room',
  description: null,
  category: { id: '00000000-0000-4000-8000-000000000001', name: 'Interior Designer' },
  category_held: true,
  services: [],
  room_type: null,
  locality: null,
  year: null,
  ai_edited: false,
  rights_confirmed: false,
  status: 'draft',
  moderation_hidden: false,
  public: false,
  public_reason: 'draft',
  cover_image_id: null,
  images: [],
  publishable: false,
  unmet_reasons: ['NO_IMAGE'],
  first_published_at: null,
  published_at: null,
  created_at: T0,
  updated_at: T0,
};

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
async function show(ui: ReactElement) {
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ToastProvider>{ui}</ToastProvider>
    </SafeAreaProvider>,
  );
  await settle();
}

/** `mvx_project_words` as the server answers it, read the way the app reads it. */
let switchOn = false;
const flags = () => ({
  mvx_project_words: { state: switchOn ? ('on' as const) : ('off' as const), missing: [] },
});
async function setSwitch(on: boolean) {
  switchOn = on;
  await act(async () => {
    await refreshFeatures();
  });
}

afterEach(() => resetFeatures());

beforeEach(() => {
  resetProjectsCache();
  mockParams = {};
  mockRequest.mockReset();
  mockRequest.mockImplementation((path) => {
    if (path === '/app/features') return Promise.resolve({ flags: flags() });
    if (path === BASE) return Promise.resolve({ data: [] });
    if (path === `${BASE}/${ID}`) return Promise.resolve(DETAIL);
    return Promise.reject(new Error('not served'));
  });
});

/** Every string in a copy object; a function is called with each count it can be shown with. */
function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (typeof value === 'function') {
    for (const n of [0, 1, 2]) strings((value as (a: unknown, b: number) => unknown)(n, 2), out);
  } else if (value && typeof value === 'object')
    for (const v of Object.values(value)) strings(v, out);
  return out;
}
const pick = (o: object, keys: string[]) => keys.map((k) => (o as Record<string, unknown>)[k]);
const saysProject = (s: string) => /project/i.test(s);

/**
 * The copy a professional reads about their own portfolio, and the public Community list of
 * published work. The homeowner's consent words (`CONSENT`, `REQUESTS`) keep "project".
 */
const COPY = [
  P13_COPY,
  P14_COPY,
  P05_COPY,
  PORTFOLIO_COPY,
  PORTFOLIO_HELP,
  CANNOT_PUBLISH_COPY,
  IMPORT_COPY,
  STAGE_COPY,
  PUBLISH_REFUSED,
  ASK,
  pick(PROVENANCE, ['onlyYou']),
  pick(COMMUNITY, [
    'line',
    'professionals',
    'projects',
    'projectsHeading',
    'loading',
    'emptyTitle',
    'emptyBody',
    'failedTitle',
    'failedBody',
  ]),
  SHELL.choices.portfolio,
  P10_COPY.addProject,
  P10_COPY.noEnquiriesBody,
  MISSING_LABEL.portfolio_images,
  HELD_LINE,
  P07_WORK.empty,
  P07_WORK.publishFirst,
];

/** Literals that say "project" and are not shown as written, with why. */
const NOT_SHOWN: Record<string, string> = {
  'Portfolio project': 'the support mail subject',
  'No project to attach to': 'an internal error, never shown',
  'No project': 'an internal error, never shown',
  '1 draft is not shown. Homeowners see published projects only.': 'PORTFOLIO_COUNT_LINES',
  '1 project is held for review.': 'PORTFOLIO_COUNT_LINES',
};

/** Files with words written where they are shown, outside any copy object. */
const SOURCES = [
  'app/(tabs)/portfolio.tsx',
  'app/pro/portfolio/[projectId].tsx',
  'app/onboarding/pro/portfolio.tsx',
  'app/onboarding/pro/preview.tsx',
  'app/pro/preview-as-client.tsx',
  'app/pro/profile.tsx',
  'components/PortfolioCard.tsx',
  'components/portfolio-import/ImportJobScreen.tsx',
  'components/portfolio-import/JobFacts.tsx',
  'lib/dashboard.ts',
  'lib/portfolio.ts',
  'lib/portfolio-import.ts',
  'lib/portfolio-uploads.ts',
  'lib/photo-checks.ts',
];

/** Quoted phrases that say "project": a phrase has a space or starts with a capital. */
function literals(file: string): string[] {
  const code = readFileSync(join(__dirname, '..', file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*(\/\/|import ).*$/gm, '');
  return [...code.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"/g)]
    .map((m) => (m[1] ?? m[2] ?? '').replace(/\\'/g, "'"))
    .filter((s) => saysProject(s) && (/\s/.test(s) || /^[A-Z][a-z]/.test(s)));
}

describe('portfolio words', () => {
  it('off: every phrase is returned as it is', () => {
    for (const phrase of Object.keys(PORTFOLIO_WORDS))
      expect(portfolioWords(phrase, false)).toBe(phrase);
    expect(portfolioWords(null, true)).toBeNull();
    expect(portfolioWords('toString', true)).toBe('toString');
  });

  it('on: no new phrase says "project"', () => {
    const counted = [0, 1, 2].flatMap((n) => [
      PORTFOLIO_COUNT_LINES.drafts(n),
      PORTFOLIO_COUNT_LINES.held(n),
    ]);
    expect([...Object.values(PORTFOLIO_WORDS), ...counted].filter(saysProject)).toEqual([]);
  });

  it('every phrase about a portfolio item that says "project" has new words', () => {
    const picker = Array.from({ length: PORTFOLIO_LIMITS.images_per_project_max + 1 }, (_, n) =>
      pickerDropped(n),
    );
    const all = [...strings(COPY), ...picker];
    expect(all.filter((s) => saysProject(portfolioWords(s, true)))).toEqual([]);
    const inline = SOURCES.flatMap(literals).filter((s) => !(s in NOT_SHOWN));
    expect(inline.filter((s) => saysProject(portfolioWords(s, true)))).toEqual([]);
  });
});

describe('Portfolio tab', () => {
  it.each([
    [false, 'Add your first project.', 'Add project', 'Name your project', 'Project name'],
    [true, 'Add your first piece of work.', 'Add work', 'Name your work', 'Work name'],
  ])('switch %s', async (on, body, button, sheet, field) => {
    await setSwitch(on);
    await show(<PortfolioTab />);
    expect(screen.getByText(body)).toBeTruthy();
    fireEvent.press(screen.getByText(button));
    expect(screen.getByText(sheet)).toBeTruthy();
    expect(screen.getByLabelText(field)).toBeTruthy();
  });
});

describe('Portfolio editor', () => {
  it.each([
    [
      false,
      'Add photos from this project. Start with your best one; it becomes the cover.',
      /Start with at least 3 photos from one project\./,
      'Project name',
    ],
    [
      true,
      'Add photos of this work. Start with your best one; it becomes the cover.',
      /Start with at least 3 photos of the same work\./,
      'Work name',
    ],
  ])('switch %s', async (on, intro, tip, field) => {
    await setSwitch(on);
    mockParams = { projectId: ID, step: '1' };
    await show(<ProjectEditor />);
    expect(screen.getByText(intro)).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Photo tips' }));
    expect(screen.getByText(tip)).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    fireEvent.press(screen.getByRole('tab', { name: /Details/ }));
    await settle();
    expect(screen.getByLabelText(field)).toBeTruthy();
  });
});

describe('Create sheet', () => {
  it.each([
    [false, 'Add a project'],
    [true, 'Add portfolio work'],
  ])('switch %s', (on, title) => {
    switchOn = on;
    const [first] = createChoices(flags(), false, 'professional');
    expect(first?.title).toBe(title);
  });
});
