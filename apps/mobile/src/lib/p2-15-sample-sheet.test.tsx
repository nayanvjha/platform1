import { act, fireEvent, screen } from '@testing-library/react-native';
import {
  SUPPLIER_ENQUIRY_CONSENT_VERSION,
  type AppFeatures,
  type CatalogueItemPage,
  type CatalogueVariant,
  type FeatureFlagId,
  type Me,
  type SpineProjectList,
  type SupplierEnquiryThread,
} from '@tatva/contracts';
import type * as ReactModule from 'react';
import type * as Zod from 'zod';
import { finishFor, sampleMessage } from '@/components/products/AskSupplierSheet';
import { ASK_APP, SAMPLE_APP } from '@/components/products/copy';
import { ProductScreen } from '@/components/products/ProductScreen';
import type * as ApiModule from '@/lib/api';
import { baseMe, emitConnection, show } from '@/lib/testing/fixtures';
import { resetFeatures } from './features';
import { variantSizeText } from './products';

/**
 * Design parity P2.15 (screens 071, 072): "Ask for a sample" with the size and finish from the
 * product's own sizes, the project named only when ticked (the P1.3 `GET /me/projects` source,
 * only while the project spine is on), sent on the existing `POST /catalogue/items/{id}/enquiries`
 * with the same consent; and the product page offline. The real `productsApi` and `spineApi` run;
 * only the HTTP layer (`api.request`) is mocked. Every name is a TEST FIXTURE.
 */

type Opts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string, opts?: Opts) => mockRequest(path, opts) } };
});
jest.mock('@/lib/analytics', () => ({ track: jest.fn(), useScreenView: () => undefined }));
jest.mock('expo-router', () => {
  const React = jest.requireActual<typeof ReactModule>('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
    Redirect: () => null,
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
  };
});
const mockAuth = {
  state: { kind: 'signed_in', me: null as unknown as Me } as
    { kind: 'signed_in'; me: Me } | { kind: 'signed_out' },
};
jest.mock('@/lib/auth', () => {
  const { z } = jest.requireActual<typeof Zod>('zod');
  return { useAuth: () => mockAuth, NoContent: z.undefined() };
});
jest.mock('@/lib/sign-in-flow', () => ({
  homeFor: () => '/',
  useSignInFlow: () => ({ browsing: true }),
  signInFlow: { startGated: jest.fn() },
}));

const P1 = '00000000-0000-4000-8000-000000215001';
const V1 = '00000000-0000-4000-8000-000000215011';
const V2 = '00000000-0000-4000-8000-000000215012';
const ENQ = '00000000-0000-4000-8000-000000215031';
const HP1 = '00000000-0000-4000-8000-000000215041';
const HP2 = '00000000-0000-4000-8000-000000215042';
const HP3 = '00000000-0000-4000-8000-000000215043';
const HP4 = '00000000-0000-4000-8000-000000215044';
const SUPPLIER = 'TEST FIXTURE supplier';

const variant = (over: Partial<CatalogueVariant>): CatalogueVariant => ({
  id: V1,
  code: 'q',
  label: 'TEST Queen',
  width_mm: 1620,
  depth_mm: 2100,
  height_mm: 900,
  front_access: 'none',
  size_provenance: 'supplier_stated',
  legacy_library_id: null,
  finishes: [],
  ...over,
});

const TWO_SIZES: CatalogueVariant[] = [
  variant({
    finishes: [{ slug: 'oak', label: 'TEST Oak', swatch_hex: '#AA8855', is_default: true }],
  }),
  variant({
    id: V2,
    code: 'k',
    label: 'TEST King',
    width_mm: 1920,
    finishes: [
      { slug: 'walnut', label: 'TEST Walnut', swatch_hex: '#553322', is_default: true },
      { slug: 'ash', label: 'TEST Ash', swatch_hex: '#DDCCAA', is_default: false },
    ],
  }),
];

const item = (variants: CatalogueVariant[] = TWO_SIZES): CatalogueItemPage => ({
  card: {
    id: P1,
    name: 'TEST Panel bed',
    brand: 'TEST Acme Living',
    brand_slug: 'test-acme',
    category: 'bed',
    styles: [],
    materials: ['solid_wood'],
    colours: ['walnut'],
    cover: null,
    data_state: 'verified',
    size: {
      min_width_mm: 1620,
      max_width_mm: 1920,
      min_depth_mm: 2100,
      max_depth_mm: 2100,
      min_height_mm: 900,
      max_height_mm: 900,
    },
    size_count: variants.length,
  },
  description: null,
  gallery: [],
  variants,
  availability: [],
  supplier: {
    name: SUPPLIER,
    city: 'gurugram',
    verified_on: null,
    slug: 'test-supplier',
    public_url: null,
    takes_enquiries: true,
  },
  similar: [],
  related: [],
  price_display: 'not_shown',
});

const project = (id: string, name: string, over: object = {}) => ({
  id,
  name,
  role: 'owner',
  invite_id: null,
  cover_file_id: null,
  asset_count: 0,
  last_activity_at: '2026-12-01T06:00:00.000Z',
  owner_first_name: null,
  ...over,
});
const projects: SpineProjectList = {
  data: [
    project(HP1, 'TEST Rao residence'),
    project(HP2, 'TEST Studio flat', { role: 'editor' }),
    // Neither can be named: a viewer, and an invitation not yet answered (P1.3's rule).
    project(HP3, 'TEST Viewer only', { role: 'viewer' }),
    project(HP4, 'TEST Invited', { invite_id: '00000000-0000-4000-8000-000000215099' }),
  ] as SpineProjectList['data'],
};

const thread: SupplierEnquiryThread = {
  enquiry: {
    id: ENQ,
    status: 'open',
    product_id: P1,
    product_name: 'TEST Panel bed',
    other_party: SUPPLIER,
    last_message_at: '2026-12-13T06:00:00.000Z',
    unread: false,
    created_at: '2026-12-13T06:00:00.000Z',
  },
  messages: [],
  can_reply: false,
};

const features = (on: FeatureFlagId[]): AppFeatures => ({
  flags: Object.fromEntries(on.map((id) => [id, { state: 'on', missing: [] }])),
});

function serve(on: FeatureFlagId[], page: CatalogueItemPage = item()) {
  mockRequest.mockImplementation((path: string, opts?: Opts) => {
    const key = `${opts?.method ?? 'GET'} ${path}`;
    if (path === '/app/features') return Promise.resolve(features(on));
    if (path === '/app/flags')
      return Promise.resolve({ canvas: false, boards: true, canvas_prefs: false, ai: false });
    if (key === `GET /catalogue/items/${P1}`) return Promise.resolve(page);
    if (key === 'GET /me/projects') return Promise.resolve(projects);
    if (key === `POST /catalogue/items/${P1}/enquiries`) return Promise.resolve(thread);
    return new Promise(() => undefined);
  });
}
const flush = async (n = 16) => {
  await act(async () => {
    for (let i = 0; i < n; i += 1) await Promise.resolve();
  });
};
const press = async (el: Parameters<typeof fireEvent.press>[0]) => {
  await act(async () => {
    fireEvent.press(el);
    await Promise.resolve();
  });
  await flush();
};
const posted = () =>
  mockRequest.mock.calls.find(
    ([p, o]) => o?.method === 'POST' && p === `/catalogue/items/${P1}/enquiries`,
  );

beforeEach(() => {
  mockRequest.mockReset();
  resetFeatures();
  mockAuth.state = { kind: 'signed_in', me: baseMe };
  emitConnection(true, true);
});

describe('P2.15 the sample message', () => {
  it('writes the product, size, finish and project in plain lines, then the note', () => {
    const v = TWO_SIZES[1]!;
    expect(
      sampleMessage({
        productName: 'TEST Panel bed',
        variant: v,
        finish: v.finishes[1]!,
        projectName: 'TEST Rao residence',
        note: '  Two pieces, please. ',
      }),
    ).toBe(
      [
        'Please could you send a sample of TEST Panel bed?',
        `Size: TEST King (${variantSizeText(v)}).`,
        'Finish: TEST Ash.',
        'It is for my project: TEST Rao residence.',
        '',
        'Two pieces, please.',
      ].join('\n'),
    );
  });

  it('the finish follows the size: the picked one if the size has it, else its default', () => {
    const [queen, king] = TWO_SIZES;
    expect(finishFor(king!, 'ash')?.slug).toBe('ash');
    expect(finishFor(queen!, 'ash')?.slug).toBe('oak');
    expect(finishFor(variant({}), 'ash')).toBeNull();
    expect(finishFor(null, null)).toBeNull();
  });
});

describe('P2.15 "Ask for a sample" (screen 071)', () => {
  it('picks a size, a finish and a project, then sends one message with the same consent', async () => {
    serve(['catalogue', 'collections', 'project_spine']);
    show(<ProductScreen id={P1} />);
    await flush();
    await press(screen.getByTestId('product-sample'));
    expect(screen.getByText(SAMPLE_APP.title(SUPPLIER))).toBeTruthy();
    // The product's own sizes and the first size's finish (one finish: a plain line).
    await press(screen.getByRole('radio', { name: 'TEST King' }));
    await press(screen.getByRole('radio', { name: 'TEST Ash' }));
    // Only the owner and editor projects; ticking names the first, a radio changes it.
    expect(screen.queryByRole('radio', { name: 'TEST Viewer only' })).toBeNull();
    await press(screen.getByRole('checkbox', { name: SAMPLE_APP.mentionProject }));
    expect(screen.queryByRole('radio', { name: 'TEST Invited' })).toBeNull();
    await press(screen.getByRole('radio', { name: 'TEST Studio flat' }));
    fireEvent.changeText(screen.getByTestId('ask-text'), 'Two pieces, please.');
    await flush();
    // Consent is still ticked each time (D-EC-1707).
    await press(screen.getByTestId('ask-send'));
    expect(screen.getByText(ASK_APP.needConsent)).toBeTruthy();
    expect(posted()).toBeUndefined();
    await press(screen.getByRole('checkbox', { name: ASK_APP.consent(SUPPLIER) }));
    await press(screen.getByTestId('ask-send'));
    const expected = [
      'Please could you send a sample of TEST Panel bed?',
      `Size: TEST King (${variantSizeText(TWO_SIZES[1]!)}).`,
      'Finish: TEST Ash.',
      'It is for my project: TEST Studio flat.',
      '',
      'Two pieces, please.',
    ].join('\n');
    // The member saw exactly what is sent.
    expect(screen.queryByText(SAMPLE_APP.sent)).toBeTruthy();
    const sent = posted();
    expect(sent?.[1]?.body).toMatchObject({
      body: expected,
      consent: true,
      consent_version: SUPPLIER_ENQUIRY_CONSENT_VERSION,
    });
    expect(JSON.stringify(sent?.[1]?.body)).not.toMatch(/price|paise|₹|\bRs\b/i);
  });

  it('shows the message preview before sending, and with no tick no project is named', async () => {
    serve(['catalogue', 'collections', 'project_spine']);
    show(<ProductScreen id={P1} />);
    await flush();
    await press(screen.getByTestId('product-sample'));
    const preview = sampleMessage({
      productName: 'TEST Panel bed',
      variant: TWO_SIZES[0]!,
      finish: TWO_SIZES[0]!.finishes[0]!,
      projectName: null,
      note: '',
    });
    expect(screen.getByText(preview)).toBeTruthy();
    await press(screen.getByRole('checkbox', { name: ASK_APP.consent(SUPPLIER) }));
    await press(screen.getByTestId('ask-send'));
    expect((posted()?.[1]?.body as { body: string }).body).toBe(preview);
  });

  it('with the project spine off there is no project choice and /me/projects is never read', async () => {
    serve(['catalogue', 'collections']);
    show(<ProductScreen id={P1} />);
    await flush();
    await press(screen.getByTestId('product-sample'));
    expect(screen.queryByTestId('sample-project')).toBeNull();
    expect(mockRequest.mock.calls.some(([p]) => p === '/me/projects')).toBe(false);
  });

  it('one size with no finish shows the size as a line, with no choices to make', async () => {
    serve(['catalogue', 'collections'], item([variant({})]));
    show(<ProductScreen id={P1} />);
    await flush();
    await press(screen.getByTestId('product-sample'));
    expect(screen.getByTestId('sample-size')).toBeTruthy();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByTestId('sample-finish')).toBeNull();
  });

  it('naming a project after ticking consent asks for the tick again', async () => {
    serve(['catalogue', 'collections', 'project_spine']);
    show(<ProductScreen id={P1} />);
    await flush();
    await press(screen.getByTestId('product-sample'));
    const consent = () => screen.getByRole('checkbox', { name: ASK_APP.consent(SUPPLIER) });
    await press(consent());
    expect(consent().props.accessibilityState).toMatchObject({ checked: true });
    await press(screen.getByRole('checkbox', { name: SAMPLE_APP.mentionProject }));
    expect(consent().props.accessibilityState).toMatchObject({ checked: false });
    await press(screen.getByTestId('ask-send'));
    expect(screen.getByText(ASK_APP.needConsent)).toBeTruthy();
    expect(posted()).toBeUndefined();
  });

  it('a question draft and its consent tick do not carry into the sample sheet', async () => {
    serve(['catalogue', 'collections']);
    show(<ProductScreen id={P1} />);
    await flush();
    await press(screen.getByTestId('product-ask'));
    fireEvent.changeText(screen.getByTestId('ask-text'), 'Does it come in teak? TEST');
    await press(screen.getByRole('checkbox', { name: ASK_APP.consent(SUPPLIER) }));
    await press(screen.getByLabelText('Close'));
    await press(screen.getByTestId('product-sample'));
    expect(screen.getByTestId('ask-text').props.value).toBe('');
    expect(
      screen.getByRole('checkbox', { name: ASK_APP.consent(SUPPLIER) }).props.accessibilityState,
    ).toMatchObject({ checked: false });
  });

  it('the plain question sheet is unchanged: no size, finish or project', async () => {
    serve(['catalogue', 'collections', 'project_spine']);
    show(<ProductScreen id={P1} />);
    await flush();
    await press(screen.getByTestId('product-ask'));
    expect(screen.getByText(ASK_APP.title(SUPPLIER))).toBeTruthy();
    expect(screen.queryByTestId('sample-size')).toBeNull();
    expect(screen.queryByTestId('sample-project')).toBeNull();
  });
});

describe('P2.15 the product page offline (screen 072)', () => {
  it('keeps the loaded page, turns saving off with its reason and the request send off', async () => {
    serve(['catalogue', 'collections', 'project_spine']);
    show(<ProductScreen id={P1} />);
    await flush();
    act(() => {
      emitConnection(false, false);
    });
    await flush();
    expect(screen.getAllByText('TEST Panel bed').length).toBeGreaterThan(0);
    expect(screen.getByTestId('product-save').props.accessibilityState).toMatchObject({
      disabled: true,
    });
    expect(screen.getByText(SAMPLE_APP.pageOffline)).toBeTruthy();
    // The request can still be written; the send waits for a connection.
    await press(screen.getByTestId('product-sample'));
    expect(screen.getByTestId('ask-send').props.accessibilityState).toMatchObject({
      disabled: true,
    });
    expect(screen.getByText(SAMPLE_APP.offline)).toBeTruthy();
    expect(posted()).toBeUndefined();
  });
});
