import { act, fireEvent, screen } from '@testing-library/react-native';
import {
  PORTFOLIO_CONSENT_WORDING_VERSION,
  portfolioConsentAgreement,
  type PortfolioConsentDetail,
  type PortfolioConsentOwn,
  type ProjectSummary,
} from '@tatva/contracts';
import type * as ApiModule from '@/lib/api';
import type * as ClientModule from '@/lib/api/client';
import { refreshFeatures, resetFeatures } from '@/lib/features';
import { emitConnection } from '@/lib/testing/fixtures';
import { flush, isDisabled, wrap } from '../project-record/testing';
import { provenanceOf } from '@/lib/portfolio-consent';
import { ClientPermission, ClientPermissionView, useClientPermission } from './ClientPermission';
import { CONSENT, ASK, PROVENANCE } from './copy';
import { ProvenanceBadges } from './ProvenanceBadges';
import { PortfolioConsentScreen } from './PortfolioConsentScreen';
import { PortfolioRequestsScreen } from './PortfolioRequestsScreen';
import { appStripShows } from '@/lib/testing/app-strip';

/**
 * Design parity P2.6 (screens 092 and 093): portfolio consent. The screens call the real API
 * client (`createApiClient`, contract check and error envelope); only `fetch` is replaced, and it
 * routes to `mockRequest` by path with the method and body.
 */
type Opts = { method?: string; body?: unknown };
/** An HTTP refusal for the fake fetch below to turn into an error envelope. */
function httpError(status: number, code: string, details?: object): Error {
  return Object.assign(new Error(code), { status, code, details });
}
const mockRequest = jest.fn<Promise<unknown>, [string, Opts]>();
const mockFetchMode = { offline: false };
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  const client = jest.requireActual<typeof ClientModule>('@/lib/api/client');
  const reply = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const fetchImpl = async (url: string, init?: RequestInit) => {
    if (mockFetchMode.offline) throw new TypeError('Network request failed');
    const path = url.replace('http://api.test/api/v1', '');
    try {
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
      return reply(200, await mockRequest(path, { method: init?.method ?? 'GET', body }));
    } catch (e) {
      const err = e as { status?: number; code?: string; details?: object };
      const status = err.status ?? 500;
      const code = err.code ?? 'INTERNAL_ERROR';
      return reply(status, {
        error: { code, message: code, details: err.details ?? {}, request_id: 'r' },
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
  useFocusEffect: (cb: () => void | (() => void)) =>
    jest
      .requireActual<{ useEffect: (f: typeof cb, d: unknown[]) => void }>('react')
      .useEffect(cb, [cb]),
}));

const mockFiles = new Map<string, string>();
jest.mock('expo-file-system', () => ({
  Paths: { cache: {} },
  File: class {
    name: string;
    constructor(_d: unknown, name: string) {
      this.name = name;
    }
    get exists() {
      return mockFiles.has(this.name);
    }
    create() {
      mockFiles.set(this.name, '');
    }
    write(s: string) {
      mockFiles.set(this.name, s);
    }
    text() {
      return Promise.resolve(mockFiles.get(this.name) ?? '');
    }
    delete() {
      mockFiles.delete(this.name);
    }
  },
}));

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ID = uid(1);
const PORTFOLIO = uid(2);
const JOB = uid(3);
const NOW = '2026-12-13T05:00:00.000Z';

function consent(over: Partial<PortfolioConsentDetail> = {}): PortfolioConsentDetail {
  return {
    id: ID,
    status: 'pending',
    professional_name: 'Meera Nair',
    content: {
      title: 'Warm neutral 3BHK in Gurugram',
      room_type: 'living',
      year: 2026,
      locality: null,
      description: 'Oak veneer and lime plaster, with a puja room niche.',
      ai_edited: true,
      area_sqft: 1200,
      budget_band: '5_to_15l',
      scope: ['renovation'],
      images: [
        {
          id: uid(10),
          thumb_url: 'https://img.test/t1',
          display_url: 'https://img.test/d1',
          caption: null,
        },
        {
          id: uid(11),
          thumb_url: 'https://img.test/t2',
          display_url: 'https://img.test/d2',
          caption: 'Kitchen',
        },
      ],
    },
    agreement: {
      version: PORTFOLIO_CONSENT_WORDING_VERSION,
      text: portfolioConsentAgreement('Meera Nair'),
    },
    can: { grant: true, decline: true, withdraw: false },
    requested_at: NOW,
    granted_at: null,
    declined_at: null,
    revoked_at: null,
    cancelled_at: null,
    ...over,
  };
}

const granted = () =>
  consent({
    status: 'granted',
    granted_at: NOW,
    can: { grant: false, decline: false, withdraw: true },
  });

beforeEach(() => {
  mockRequest.mockReset();
  mockFetchMode.offline = false;
  mockFiles.clear();
  emitConnection(true, true);
});

describe('092 Portfolio request (asked)', () => {
  it('reads the request through the real client and agrees with the version shown', async () => {
    mockRequest.mockImplementation((path, o) => {
      if (path === `/me/portfolio-consents/${ID}`) return Promise.resolve(consent());
      if (path === `/me/portfolio-consents/${ID}/decision` && o.method === 'POST')
        return Promise.resolve(granted());
      return Promise.reject(httpError(404, 'NOT_FOUND'));
    });
    wrap(<PortfolioConsentScreen id={ID} />);
    await flush();
    expect(screen.getByText(CONSENT.heading('Meera Nair'))).toBeTruthy();
    expect(screen.getByText(CONSENT.from('Meera Nair'))).toBeTruthy();
    expect(screen.getByText(portfolioConsentAgreement('Meera Nair'))).toBeTruthy();
    expect(screen.getByText('Living room, 2026')).toBeTruthy();
    expect(screen.getByLabelText('Project photo 1 of 2')).toBeTruthy();
    expect(screen.getByLabelText('Kitchen')).toBeTruthy();
    expect(screen.getByText(CONSENT.digital)).toBeTruthy();

    expect(screen.getByText(/1,200 sq ft/)).toBeTruthy();
    fireEvent.press(screen.getByTestId('consent-allow'));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(`/me/portfolio-consents/${ID}/decision`, {
      method: 'POST',
      body: { decision: 'grant', wording_version: PORTFOLIO_CONSENT_WORDING_VERSION },
    });
    expect(screen.getByTestId('consent-status')).toBeTruthy();
    expect(screen.queryByTestId('consent-allow')).toBeNull();
    expect(screen.getByTestId('consent-withdraw')).toBeTruthy();
  });

  it("posts a decline from Don't allow", async () => {
    mockRequest.mockImplementation((path, o) => {
      if (path === `/me/portfolio-consents/${ID}/decision` && o.method === 'POST')
        return Promise.resolve(
          consent({
            status: 'declined',
            declined_at: NOW,
            can: { grant: false, decline: false, withdraw: false },
          }),
        );
      return Promise.resolve(consent());
    });
    wrap(<PortfolioConsentScreen id={ID} />);
    await flush();
    fireEvent.press(screen.getByTestId('consent-deny'));
    await flush();
    expect(mockRequest.mock.calls.at(-1)?.[1].body).toEqual({
      decision: 'decline',
      wording_version: PORTFOLIO_CONSENT_WORDING_VERSION,
    });
    expect(screen.queryByTestId('consent-deny')).toBeNull();
  });

  it('withdraws an agreement after confirming', async () => {
    const revoked = consent({
      status: 'revoked',
      granted_at: NOW,
      revoked_at: NOW,
      can: { grant: false, decline: false, withdraw: false },
    });
    mockRequest.mockImplementation((path, o) =>
      Promise.resolve(o.method === 'POST' ? revoked : granted()),
    );
    wrap(<PortfolioConsentScreen id={ID} />);
    await flush();
    fireEvent.press(screen.getByTestId('consent-withdraw'));
    await flush();
    fireEvent.press(screen.getByText(CONSENT.withdrawConfirm));
    await flush();
    expect(mockRequest.mock.calls.at(-1)?.[1].body).toMatchObject({ decision: 'withdraw' });
    expect(screen.queryByTestId('consent-withdraw')).toBeNull();
  });

  it('says so when the words changed, and reads the request again', async () => {
    mockRequest.mockImplementation((path, o) =>
      o.method === 'POST'
        ? Promise.reject(httpError(409, 'INVALID_STATE', { rule: 'wording_changed' }))
        : Promise.resolve(consent()),
    );
    wrap(<PortfolioConsentScreen id={ID} />);
    await flush();
    fireEvent.press(screen.getByTestId('consent-allow'));
    await flush();
    expect(screen.getByText(CONSENT.refused.wording_changed!)).toBeTruthy();
    const reads = mockRequest.mock.calls.filter((c) => c[1].method === 'GET').length;
    expect(reads).toBe(2);
  });

  it('a request changed after asking cannot be agreed to', async () => {
    mockRequest.mockResolvedValue(
      consent({ content: null, can: { grant: false, decline: true, withdraw: false } }),
    );
    wrap(<PortfolioConsentScreen id={ID} />);
    await flush();
    expect(screen.getByText(CONSENT.changed('Meera Nair'))).toBeTruthy();
    expect(screen.queryByTestId('consent-allow')).toBeNull();
    expect(screen.getByTestId('consent-deny')).toBeTruthy();
  });

  it('a request that is not the reader’s, or with the switch off, is not available', async () => {
    mockRequest.mockRejectedValue({ status: 404, code: 'NOT_FOUND' });
    wrap(<PortfolioConsentScreen id={ID} />);
    await flush();
    expect(screen.getByText(CONSENT.notFoundTitle)).toBeTruthy();
  });
});

describe('093 Portfolio request (offline)', () => {
  it('keeps the last copy readable and disables both answers', async () => {
    mockRequest.mockResolvedValue(consent());
    const first = wrap(<PortfolioConsentScreen id={ID} />);
    await flush();
    first.unmount();

    mockFetchMode.offline = true;
    wrap(<PortfolioConsentScreen id={ID} />);
    act(() => emitConnection(false, false));
    await flush();
    expect(screen.getByTestId('consent-offline')).toBeTruthy();
    expect(screen.getByText(CONSENT.heading('Meera Nair'))).toBeTruthy();
    expect(isDisabled(screen.getByTestId('consent-allow'))).toBe(true);
    expect(isDisabled(screen.getByTestId('consent-deny'))).toBe(true);
    expect(screen.getByText(CONSENT.offlineFoot)).toBeTruthy();
  });

  it('online again but not refreshed: says so, and Try again brings the answers back', async () => {
    mockRequest.mockResolvedValue(consent());
    const first = wrap(<PortfolioConsentScreen id={ID} />);
    await flush();
    first.unmount();

    mockFetchMode.offline = true;
    wrap(<PortfolioConsentScreen id={ID} />);
    act(() => emitConnection(false, false));
    await flush();
    expect(screen.queryByTestId('consent-retry')).toBeNull();
    // The phone is back, and the one read it makes by itself fails too.
    act(() => emitConnection(true, true));
    await flush();
    expect(screen.getByText(CONSENT.cachedTitle)).toBeTruthy();
    expect(screen.queryByText(CONSENT.offlineFoot)).toBeNull();
    expect(isDisabled(screen.getByTestId('consent-allow'))).toBe(true);

    mockFetchMode.offline = false;
    fireEvent.press(screen.getByTestId('consent-retry'));
    await flush();
    expect(screen.queryByTestId('consent-offline')).toBeNull();
    expect(isDisabled(screen.getByTestId('consent-allow'))).toBe(false);
  });

  it('with nothing saved, says nothing has loaded', async () => {
    mockFetchMode.offline = true;
    wrap(<PortfolioConsentScreen id={ID} />);
    await flush();
    expect(screen.getByTestId('consent-offline-empty')).toBeTruthy();
  });

  it('going offline while open disables the answers', async () => {
    mockRequest.mockResolvedValue(consent());
    wrap(<PortfolioConsentScreen id={ID} />);
    await flush();
    mockFetchMode.offline = true;
    act(() => emitConnection(false, false));
    await flush();
    expect(isDisabled(screen.getByTestId('consent-allow'))).toBe(true);
    // Said once: the app's strip, which says something else, stays away.
    expect(appStripShows()).toBe(false);
  });
});

describe('the homeowner list', () => {
  it('lists requests from GET /me/portfolio-consents', async () => {
    mockRequest.mockResolvedValue({
      data: [
        {
          id: ID,
          status: 'pending',
          professional_name: 'Meera Nair',
          title: 'Warm neutral 3BHK in Gurugram',
          requested_at: NOW,
        },
      ],
    });
    wrap(<PortfolioRequestsScreen />);
    await flush();
    expect(mockRequest).toHaveBeenCalledWith('/me/portfolio-consents', {
      method: 'GET',
      body: undefined,
    });
    expect(screen.getByText('Warm neutral 3BHK in Gurugram')).toBeTruthy();
    expect(screen.getByText('Waiting for you')).toBeTruthy();
  });
});

describe('the professional asks (portfolio editor)', () => {
  const job: ProjectSummary = {
    id: JOB,
    conversation_id: uid(4),
    title: 'Kitchen',
    status: 'active',
    my_side: 'professional',
    counterpart_name: 'Ananya Rao',
    current_version: 1,
    current_total_paise: 100,
    needs_me: [],
    updated_at: NOW,
  };
  const asked: PortfolioConsentOwn = {
    id: ID,
    portfolio_project_id: PORTFOLIO,
    project_id: JOB,
    project_title: 'Kitchen',
    status: 'pending',
    content_current: true,
    requested_at: NOW,
    granted_at: null,
    declined_at: null,
    revoked_at: null,
    cancelled_at: null,
  };

  afterEach(() => resetFeatures());

  function routes(on: boolean, requests: PortfolioConsentOwn[] = []) {
    mockRequest.mockImplementation((path, o) => {
      if (path === '/app/features')
        return Promise.resolve({
          flags: { portfolio_consent: { state: on ? 'on' : 'off', missing: [] } },
        });
      if (path === `/professionals/me/portfolio-projects/${PORTFOLIO}/consent-requests`)
        return Promise.resolve(o.method === 'POST' ? asked : { data: requests });
      if (path.startsWith('/projects')) return Promise.resolve({ data: [job], next_cursor: null });
      return Promise.reject(httpError(404, 'NOT_FOUND'));
    });
  }

  it('draws nothing while the switch is off', async () => {
    routes(false);
    await act(async () => {
      await refreshFeatures();
    });
    wrap(<ClientPermission portfolioProjectId={PORTFOLIO} offline={false} />);
    await flush();
    expect(screen.queryByTestId('client-permission')).toBeNull();
  });

  it('asks the client of a chosen agreed job', async () => {
    routes(true);
    await act(async () => {
      await refreshFeatures();
    });
    wrap(<ClientPermission portfolioProjectId={PORTFOLIO} offline={false} />);
    await flush();
    expect(screen.getByText(ASK.intro)).toBeTruthy();
    fireEvent.press(screen.getByTestId('client-permission-ask'));
    fireEvent.press(screen.getByTestId(`client-permission-job-${JOB}`));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      `/professionals/me/portfolio-projects/${PORTFOLIO}/consent-requests`,
      { method: 'POST', body: { project_id: JOB } },
    );
  });

  it('shows a declined request and still lets the professional ask again', async () => {
    routes(true, [{ ...asked, status: 'declined', declined_at: NOW }]);
    await act(async () => {
      await refreshFeatures();
    });
    wrap(<ClientPermission portfolioProjectId={PORTFOLIO} offline={false} />);
    await flush();
    expect(screen.getByText(ASK.declined)).toBeTruthy();
  });
});

describe('P2.16 provenance badges (094)', () => {
  const GRANTED_AT = '2026-12-14T05:00:00.000Z';
  const own = (over: Partial<PortfolioConsentOwn> = {}): PortfolioConsentOwn => ({
    id: ID,
    portfolio_project_id: PORTFOLIO,
    project_id: JOB,
    project_title: 'Rao residence',
    status: 'granted',
    content_current: true,
    requested_at: NOW,
    granted_at: GRANTED_AT,
    declined_at: null,
    revoked_at: null,
    cancelled_at: null,
    ...over,
  });

  /** The editor's wiring: one shared read feeds the badges and the Client permission section. */
  function Preview({ unsaved = false }: { unsaved?: boolean }) {
    const state = useClientPermission(PORTFOLIO, 'v1');
    return (
      <>
        <ProvenanceBadges requests={state.data?.requests} unsaved={unsaved} />
        <ClientPermissionView portfolioProjectId={PORTFOLIO} offline={false} state={state} />
      </>
    );
  }

  function routes(reply: () => Promise<unknown>) {
    mockRequest.mockImplementation((path) => {
      if (path === `/professionals/me/portfolio-projects/${PORTFOLIO}/consent-requests`)
        return reply();
      if (path.startsWith('/projects')) return Promise.resolve({ data: [], next_cursor: null });
      return Promise.reject(httpError(404, 'NOT_FOUND'));
    });
  }

  it('provenanceOf fails closed: only the latest request, agreed and unchanged', () => {
    expect(provenanceOf([own()])).toEqual({
      projectTitle: 'Rao residence',
      grantedAt: GRANTED_AT,
    });
    expect(provenanceOf([])).toBeNull();
    expect(provenanceOf([own({ content_current: false })])).toBeNull();
    expect(provenanceOf([own({ status: 'pending', granted_at: null })])).toBeNull();
    expect(provenanceOf([own({ status: 'revoked', revoked_at: NOW })])).toBeNull();
    expect(provenanceOf([own({ status: 'declined', granted_at: null })])).toBeNull();
    expect(provenanceOf([own({ status: 'cancelled', cancelled_at: NOW }), own()])).not.toBeNull();
    expect(provenanceOf([own({ status: 'pending', granted_at: null }), own()])).toBeNull();
    expect(provenanceOf([own({ project_title: null })])?.projectTitle).toBeNull();
  });

  it('reads the real client once and agrees with the Client permission line', async () => {
    routes(() => Promise.resolve({ data: [own()] }));
    wrap(<Preview />);
    await flush();
    expect(screen.getByText(PROVENANCE.from('Rao residence'))).toBeTruthy();
    expect(screen.getByText(PROVENANCE.allowed('Mon 14 Dec 2026'))).toBeTruthy();
    expect(screen.getByTestId('client-permission-line').props.children).toBe(
      ASK.granted('Mon 14 Dec 2026'),
    );
    const reads = mockRequest.mock.calls.filter(([p]) => p.endsWith('/consent-requests'));
    expect(reads).toHaveLength(1);
  });

  it('a job that is gone: the day without a job name', async () => {
    routes(() => Promise.resolve({ data: [own({ project_id: null, project_title: null })] }));
    wrap(<Preview />);
    await flush();
    expect(screen.queryByTestId('portfolio-provenance-from')).toBeNull();
    expect(screen.getByText(PROVENANCE.allowed('Mon 14 Dec 2026'))).toBeTruthy();
  });

  it('pending or a failed read: no badge', async () => {
    routes(() => Promise.resolve({ data: [own({ status: 'pending', granted_at: null })] }));
    wrap(<Preview />);
    await flush();
    expect(screen.queryByTestId('portfolio-provenance')).toBeNull();
    screen.unmount();
    routes(() => Promise.reject(httpError(500, 'INTERNAL_ERROR')));
    wrap(<Preview />);
    await flush();
    expect(screen.queryByTestId('portfolio-provenance')).toBeNull();
  });

  it('unsaved edits: no badge', async () => {
    routes(() => Promise.resolve({ data: [own()] }));
    wrap(<Preview unsaved />);
    await flush();
    expect(screen.queryByTestId('portfolio-provenance')).toBeNull();
  });
});
