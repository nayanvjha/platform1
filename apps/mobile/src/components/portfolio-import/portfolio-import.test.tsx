import { act, fireEvent, renderHook, screen } from '@testing-library/react-native';
import type { PortfolioConsentOwn, PortfolioJobFacts } from '@tatva/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import type * as ApiModule from '@/lib/api';
import type * as ClientModule from '@/lib/api/client';
import { refreshFeatures, resetFeatures } from '@/lib/features';
import { IMPORT_COPY, STAGE_COPY } from '@/lib/portfolio-import';
import { Button } from '@/components/Button';
import { Text } from '@/components/Text';
import { flush, isDisabled, wrap } from '../project-record/testing';
import { useProject } from '@/lib/portfolio';
import { ImportJobScreen } from './ImportJobScreen';
import { ImportPermission, importPublishReason, JobFactsEditor, useJobFacts } from './JobFacts';

/**
 * HZ-04: import a finished Tatva job into the portfolio. The screens call the real API client
 * (contract check and error envelope); only `fetch` is replaced and routed to `mockRequest`.
 */
type Opts = { method?: string; body?: unknown };
function httpError(status: number, code: string, details?: object): Error {
  return Object.assign(new Error(code), { status, code, details });
}
const mockRequest = jest.fn<Promise<unknown>, [string, Opts]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  const client = jest.requireActual<typeof ClientModule>('@/lib/api/client');
  const reply = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const fetchImpl = async (url: string, init?: RequestInit) => {
    const path = url.replace('http://api.test/api/v1', '');
    try {
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
      return reply(200, await mockRequest(path, { method: init?.method ?? 'GET', body }));
    } catch (e) {
      const err = e as { status?: number; code?: string; details?: object };
      return reply(err.status ?? 500, {
        error: {
          code: err.code ?? 'INTERNAL_ERROR',
          message: 'x',
          details: err.details ?? {},
          request_id: 'r',
        },
      });
    }
  };
  return {
    ...actual,
    api: client.createApiClient({
      baseUrl: 'http://api.test/api/v1',
      getToken: () => Promise.resolve('tok'),
      appVersion: '1.0.0',
      platform: 'ios',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    }),
  };
});
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useFocusEffect: () => undefined,
}));

const JOB = '11111111-1111-4111-8111-111111111111';
const PORTFOLIO = '22222222-2222-4222-8222-222222222222';
const PHOTO = (n: number) => `3333333${n}-3333-4333-8333-333333333333`;
const NOW = '2026-12-18T10:00:00.000Z';

const facts = (over: Partial<PortfolioJobFacts> = {}): PortfolioJobFacts => ({
  area_sqft: null,
  budget_band: null,
  scope: [],
  source_job: { id: JOB, title: 'Kitchen in Indiranagar', status: 'closed' },
  consent_stage: 'not_asked',
  done_on_tatva: true,
  ...over,
});

function routes(
  opts: { importOn?: boolean; consentOn?: boolean; jobFacts?: PortfolioJobFacts } = {},
) {
  const { importOn = true, consentOn = true, jobFacts = facts() } = opts;
  mockRequest.mockImplementation((path, o) => {
    if (path === '/app/features')
      return Promise.resolve({
        flags: {
          mvx_portfolio_import: { state: importOn ? 'on' : 'off', missing: [] },
          portfolio_consent: { state: consentOn ? 'on' : 'off', missing: [] },
        },
      });
    if (path === '/professionals/me/importable-jobs')
      return Promise.resolve({
        data: [
          {
            id: JOB,
            title: 'Kitchen in Indiranagar',
            status: 'closed',
            city: 'Indiranagar',
            closed_at: NOW,
            photo_count: 3,
          },
        ],
      });
    if (path === `/professionals/me/importable-jobs/${JOB}/photos`)
      return Promise.resolve({
        data: [1, 2, 3].map((n) => ({
          file_id: PHOTO(n),
          caption: null,
          thumb_url: `https://files.test/${n}.jpg`,
          added_at: NOW,
        })),
      });
    if (path === '/professionals/me/portfolio-projects/import')
      return Promise.resolve({ portfolio_project_id: PORTFOLIO, image_count: 2 });
    if (path === `/professionals/me/portfolio-projects/${PORTFOLIO}/job-facts`)
      return Promise.resolve(
        o.method === 'PATCH' ? { ...jobFacts, ...(o.body as object) } : jobFacts,
      );
    if (path === `/professionals/me/portfolio-projects/${PORTFOLIO}/consent-requests`)
      return Promise.resolve({
        id: '44444444-4444-4444-8444-444444444444',
        portfolio_project_id: PORTFOLIO,
        project_id: JOB,
        project_title: 'Kitchen in Indiranagar',
        status: 'pending',
        content_current: true,
        requested_at: NOW,
        granted_at: null,
        declined_at: null,
        revoked_at: null,
        cancelled_at: null,
      } satisfies PortfolioConsentOwn);
    return Promise.reject(httpError(404, 'NOT_FOUND'));
  });
}

async function features() {
  await act(async () => {
    await refreshFeatures();
  });
}

afterEach(() => {
  resetFeatures();
  mockRequest.mockReset();
  jest.clearAllMocks();
});

describe('HZ-04 import a finished job', () => {
  it('lists finished jobs, chooses nothing for you, and imports exactly the chosen photos', async () => {
    routes();
    await features();
    wrap(<ImportJobScreen />);
    await flush();
    expect(screen.getByText(IMPORT_COPY.pickJobTitle)).toBeTruthy();
    fireEvent.press(screen.getByTestId(`import-job-${JOB}`));
    await flush();
    expect(screen.getByTestId('import-counter').props.children).toBe('0 of 3');
    expect(isDisabled(screen.getByTestId('import-run'))).toBe(true);
    fireEvent.press(screen.getByTestId(`import-photo-${PHOTO(1)}`));
    fireEvent.press(screen.getByTestId(`import-photo-${PHOTO(3)}`));
    expect(screen.getByTestId('import-counter').props.children).toBe('2 of 3');
    fireEvent.press(screen.getByTestId('import-run'));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith('/professionals/me/portfolio-projects/import', {
      method: 'POST',
      body: {
        job_id: JOB,
        image_file_ids: [PHOTO(1), PHOTO(3)],
        title: 'Kitchen in Indiranagar',
      },
    });
    expect(router.replace).toHaveBeenCalledWith(`/pro/portfolio/${PORTFOLIO}?step=3`);
    // The draft is already being read while its page opens, and the page uses that read.
    const reads = () =>
      mockRequest.mock.calls.filter(
        ([p]) => p === `/professionals/me/portfolio-projects/${PORTFOLIO}`,
      );
    expect(reads()).toHaveLength(1);
    renderHook(() => useProject(PORTFOLIO));
    await flush();
    expect(reads()).toHaveLength(1);
  });

  it('tells someone without a professional profile who the page is for', async () => {
    routes();
    const answer = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation((path, o) =>
      path === '/professionals/me/importable-jobs'
        ? Promise.reject(httpError(404, 'NOT_FOUND', { reason: 'not_started' }))
        : answer(path, o),
    );
    await features();
    wrap(<ImportJobScreen />);
    await flush();
    expect(screen.getByText(IMPORT_COPY.prosOnlyTitle)).toBeTruthy();
    expect(screen.queryByText(/connection/)).toBeNull();
  });

  it('says it is not available while the switch is off and reads nothing', async () => {
    routes({ importOn: false });
    await features();
    wrap(<ImportJobScreen />);
    await flush();
    expect(screen.getByText('Not available yet')).toBeTruthy();
    expect(mockRequest).not.toHaveBeenCalledWith(
      '/professionals/me/importable-jobs',
      expect.anything(),
    );
  });
});

function Editor({ mode }: { mode: 'facts' | 'permission' | 'steps' }) {
  const state = useJobFacts(PORTFOLIO, 'v1');
  const [details, setDetails] = useState(true);
  if (mode === 'steps')
    return (
      <>
        <Button label="Other step" onPress={() => setDetails((d) => !d)} />
        <Text>{state.changed ? 'unsaved' : 'nothing unsaved'}</Text>
        {details ? <JobFactsEditor state={state} offline={false} /> : null}
      </>
    );
  return mode === 'facts' ? (
    <JobFactsEditor state={state} offline={false} />
  ) : (
    <ImportPermission portfolioProjectId={PORTFOLIO} state={state} offline={false} />
  );
}

describe('HZ-04 job facts and permission in the editor', () => {
  it('asks the client of the source job in one tap', async () => {
    routes();
    await features();
    wrap(<Editor mode="permission" />);
    await flush();
    expect(screen.getByText(STAGE_COPY.not_asked.line)).toBeTruthy();
    fireEvent.press(screen.getByText('Ask client for permission'));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      `/professionals/me/portfolio-projects/${PORTFOLIO}/consent-requests`,
      { method: 'POST', body: { project_id: JOB } },
    );
  });

  it('says photos must finish their checks when the ask is refused for that', async () => {
    routes();
    const base = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation((path, o) =>
      path.endsWith('/consent-requests') && o.method === 'POST'
        ? Promise.reject(httpError(409, 'INVALID_STATE', { rule: 'images_not_ready' }))
        : base(path, o),
    );
    await features();
    wrap(<Editor mode="permission" />);
    await flush();
    fireEvent.press(screen.getByText('Ask client for permission'));
    await flush();
    expect(screen.getByText('Every photo must finish its checks before you ask.')).toBeTruthy();
  });

  it('offers no ask while portfolio_consent is off (counsel wording)', async () => {
    routes({ consentOn: false });
    await features();
    wrap(<Editor mode="permission" />);
    await flush();
    expect(screen.queryByText('Ask client for permission')).toBeNull();
    expect(screen.getByText(STAGE_COPY.not_asked.line)).toBeTruthy();
  });

  it('shows the withdrawn state in words', async () => {
    routes({ jobFacts: facts({ consent_stage: 'withdrawn' }) });
    await features();
    wrap(<Editor mode="permission" />);
    await flush();
    expect(screen.getByText('Hidden: client withdrew consent.')).toBeTruthy();
  });

  it('keeps area and band after Back, saved or not (walk step 3)', async () => {
    routes();
    await features();
    wrap(<Editor mode="steps" />);
    await flush();
    expect(screen.getByText('nothing unsaved')).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText(IMPORT_COPY.areaLabel), '1200');
    fireEvent.press(screen.getByText('5 to 15 lakh'));
    fireEvent.press(screen.getByText('Other step'));
    expect(screen.queryByLabelText(IMPORT_COPY.areaLabel)).toBeNull();
    expect(screen.getByText('unsaved')).toBeTruthy();
    fireEvent.press(screen.getByText('Other step'));
    expect(screen.getByLabelText(IMPORT_COPY.areaLabel).props.value).toBe('1200');
    fireEvent.press(screen.getByText(IMPORT_COPY.save));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      `/professionals/me/portfolio-projects/${PORTFOLIO}/job-facts`,
      { method: 'PATCH', body: { area_sqft: 1200, budget_band: '5_to_15l', scope: [] } },
    );
  });

  it('saves area, band and scope', async () => {
    routes();
    await features();
    wrap(<Editor mode="facts" />);
    await flush();
    fireEvent.changeText(screen.getByLabelText(IMPORT_COPY.areaLabel), '1200');
    fireEvent.press(screen.getByText('5 to 15 lakh'));
    fireEvent.press(screen.getByText('Kitchen only'));
    fireEvent.press(screen.getByText(IMPORT_COPY.save));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      `/professionals/me/portfolio-projects/${PORTFOLIO}/job-facts`,
      {
        method: 'PATCH',
        body: { area_sqft: 1200, budget_band: '5_to_15l', scope: ['kitchen_only'] },
      },
    );
  });
});

describe('importPublishReason', () => {
  it('holds Publish for an imported project until the client agreed', () => {
    expect(importPublishReason(null)).toBeNull();
    expect(
      importPublishReason(facts({ source_job: null, consent_stage: 'not_needed' })),
    ).toBeNull();
    expect(importPublishReason(facts({ consent_stage: 'ready' }))).toBeNull();
    expect(importPublishReason(facts({ consent_stage: 'waiting' }))).toBe(STAGE_COPY.waiting.line);
    expect(importPublishReason(facts({ consent_stage: 'stale' }))).toBe(STAGE_COPY.stale.line);
  });
});
