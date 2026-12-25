import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import type { ProfessionalDashboard } from '@tatva/contracts';
import type * as ReactModule from 'react';
import * as SecureStore from 'expo-secure-store';
import { Linking, useWindowDimensions } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { z } from 'zod';
import HomeScreen from '@/app/(tabs)/home';
import { ToastProvider } from '@/components/Overlays';
import type { VerificationBannerInput } from '@/components/verification/VerificationBanner';
import type * as ApiModule from '@/lib/api';
import { bannerInput, bannerRoute, greeting, homeChecklist, P10_SLOTS } from '@/lib/dashboard';
import { resetInbox } from '@/lib/inbox';
import { dropCache, readCache, writeCache } from '@/lib/offline-cache';
import { resetVerificationCache, verificationDraft } from '@/lib/verification';
import { appStripShows } from '@/lib/testing/app-strip';

// Tests live outside src/app so expo-router never treats them as routes.
type RequestOpts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, RequestOpts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return {
    ...actual,
    api: { request: (path: string, opts?: RequestOpts) => mockRequest(path, opts) },
  };
});

const mockPush = jest.fn<void, unknown[]>();
let mockParams: Record<string, string> = {};
const mockNavigate = jest.fn<void, unknown[]>();
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof ReactModule>('react');
  return {
    router: {
      push: (...a: unknown[]) => {
        mockPush(...a);
      },
      navigate: (...a: unknown[]) => mockNavigate(...a),
      replace: jest.fn(),
      back: jest.fn(),
      canGoBack: () => true,
    },
    Redirect: () => null,
    useLocalSearchParams: () => mockParams,
    // Runs once on mount, as the first focus does.
    useFocusEffect: (cb: () => void | (() => void)) => useEffect(cb, [cb]),
  };
});

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 390, height: 844, scale: 3, fontScale: 1 })),
}));

jest.mock('@/lib/links', () => ({
  supportMailto: (s: string) => `mailto:support@example.test?subject=${s}`,
  websiteUrl: () => null,
}));

const OWNER = '00000000-0000-4000-8000-000000000001';
let mockMe: Record<string, unknown>;
const mockSetMe = jest.fn((m: Record<string, unknown>) => {
  mockMe = m;
});
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ state: { kind: 'signed_in', me: mockMe }, setMe: mockSetMe }),
}));

const ME = {
  id: OWNER,
  name: 'Meera Kapoor',
  active_role: 'professional',
  roles: ['homeowner', 'professional'],
  status: 'active',
  onboarding: {
    name_done: true,
    role_done: true,
    homeowner_done: true,
    professional_step: 'P-07',
    professional_done: true,
  },
  professional: { id: '00000000-0000-4000-8000-000000000002' },
};

const { ApiError, NetworkError } = jest.requireActual<typeof ApiModule>('@/lib/api');

// 04:30 UTC is 10:00 in India.
const THU = '2026-10-01T04:30:00.000Z';
const MON19 = '2026-10-19T04:30:00.000Z';
const NOTE = 'The copy is cropped. Please upload all four corners.';

type Banner = ProfessionalDashboard['banner'];
function dash(
  state: Banner['state'],
  over: Omit<Partial<ProfessionalDashboard>, 'banner'> & { banner?: Partial<Banner> } = {},
): ProfessionalDashboard {
  const { banner, ...rest } = over;
  return {
    banner: {
      state,
      items: [],
      decided_at: null,
      suspended_at: null,
      reason_code: null,
      ...banner,
    },
    chip: { state, first_session_after_decision: false },
    missing_items: [],
    counts: null,
    deletion: null,
    onboarding_done: true,
    ...rest,
  };
}
const PRO = {
  id: '00000000-0000-4000-8000-000000000002',
  display_name: 'Meera Kapoor',
  verification_status: 'not_started',
  cover_file_id: '00000000-0000-4000-8000-000000000003',
  profile_missing_items: [],
};

/** Enquiries for the P-10 block (P9.13, P2.11); needs_reply answers oldest wait first. */
let mockEnquiries: unknown[] = [];
let mockEnquiriesOffline = false;
const { NetworkError: mockNetworkError } = jest.requireActual<typeof ApiModule>('@/lib/api');
type Route = (opts?: RequestOpts) => Promise<unknown>;
function serve(d: ProfessionalDashboard | Route, pro: Record<string, unknown> = PRO) {
  mockRequest.mockImplementation((path, opts) => {
    if (path === '/professionals/me/dashboard')
      return typeof d === 'function' ? d(opts) : Promise.resolve(d);
    if (path === '/professionals/me') return Promise.resolve(pro);
    if (path.startsWith('/conversations?filter=needs_reply')) {
      if (mockEnquiriesOffline) return Promise.reject(new mockNetworkError('r', false));
      return Promise.resolve({
        data: mockEnquiries,
        next_cursor: null,
        meta: { unread_conversations: mockEnquiries.length, new_total: mockEnquiries.length },
      });
    }
    if (path === '/me/active-role' && opts?.method === 'PATCH')
      return Promise.resolve({ ...mockMe, active_role: 'professional' });
    return Promise.reject(new Error(`unexpected ${opts?.method ?? 'GET'} ${path}`));
  });
}

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const show = () =>
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ToastProvider>
        <HomeScreen />
      </ToastProvider>
    </SafeAreaProvider>,
  );
const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 12; i += 1) await Promise.resolve();
  });
};
const press = async (name: string | RegExp) => {
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name }));
    await Promise.resolve();
  });
  await flush();
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const netinfo = () => require('@react-native-community/netinfo') as { __emit: (s: object) => void };
/** Host views with this role (banners are not focusable elements of their own). */
const withRole = (role: string) =>
  screen.UNSAFE_root.findAll(
    (x) => typeof x.type === 'string' && x.props.accessibilityRole === role,
  );
const chip = (label: string) => `Verification: ${label}. Opens verification status`;
/** The P-10 slots on screen, top to bottom. */
const slots = () => {
  const seen: string[] = [];
  for (const n of screen.UNSAFE_root.findAll(
    (x) => typeof x.props.testID === 'string' && x.props.testID.startsWith('p10-'),
  )) {
    const key = String(n.props.testID).slice(4);
    if (!seen.includes(key)) seen.push(key);
  }
  return seen;
};
const checklist = () =>
  within(screen.getByLabelText('Finish your profile'))
    .getAllByRole('button')
    .map((b) => b.props.accessibilityLabel as string);

async function open(d: ProfessionalDashboard | Route, pro: Record<string, unknown> = PRO) {
  serve(d, pro);
  show();
  await flush();
}

beforeEach(async () => {
  mockRequest.mockReset();
  mockPush.mockReset();
  mockSetMe.mockClear();
  mockParams = {};
  mockMe = { ...ME };
  mockEnquiries = [];
  mockEnquiriesOffline = false;
  resetInbox();
  resetVerificationCache();
  await SecureStore.deleteItemAsync('tatva.pro.p06-draft');
  act(() => netinfo().__emit({ isConnected: true, isInternetReachable: true }));
});

describe('P-10 rules', () => {
  it('greets by the time of day in India, first name only', () => {
    expect(greeting('Meera Kapoor', new Date('2026-10-01T06:29:00Z'))).toBe('Good morning, Meera');
    expect(greeting('Meera', new Date('2026-10-01T06:30:00Z'))).toBe('Good afternoon, Meera');
    expect(greeting('Meera', new Date('2026-10-01T11:30:00Z'))).toBe('Good evening, Meera');
    expect(greeting(null, new Date('2026-10-01T02:00:00Z'))).toBe('Good morning');
  });

  it('checklist: only what is missing, main sheet names, cover after the bio, routes to the fix', () => {
    const rows = homeChecklist(
      ['portfolio_images', 'bio', 'verification_documents', 'primary_category', 'services'],
      { cover_file_id: null },
    );
    expect(rows.map((r) => [r.label, r.route])).toEqual([
      ['Add a short bio', '/pro/profile'],
      ['Add a cover photo', '/pro/profile'],
      ['Add the services you offer', '/onboarding/pro/services?from=edit'],
      ['Publish your first project', '/portfolio'],
      ['Submit verification documents', '/pro/verification/documents'],
    ]);
    expect(homeChecklist([], { cover_file_id: null }).map((r) => r.key)).toEqual(['cover']);
    expect(homeChecklist(['business_name'], { cover_file_id: null }).map((r) => r.key)).toEqual([
      'business_name',
      'cover',
    ]);
    expect(homeChecklist([], null)).toEqual([]);
  });

  it('banner per dashboard state; verified has none; every action has a route', () => {
    expect(bannerInput(dash('verified'), false)).toBeNull();
    expect(bannerInput(dash('not_started'), true)).toEqual({ state: 'draft' });
    expect(
      bannerInput(dash('rejected', { banner: { reason_code: 'fake_identity' } }), false),
    ).toEqual({ state: 'rejected', reasonCode: null, note: null });
    expect(bannerInput(dash('suspended'), false)).toBeNull();
    expect(
      (
        [
          { state: 'not_started' },
          { state: 'draft' },
          { state: 'pending' },
          { state: 'needs_more', items: [] },
          { state: 'rejected', reasonCode: null, note: null },
          { state: 'suspended', suspendedAt: THU, reasonCode: null },
          { state: 'verified_first', city: 'Gurugram' },
        ] as VerificationBannerInput[]
      ).map(bannerRoute),
    ).toEqual([
      '/pro/verification/documents',
      '/pro/verification/documents',
      '/pro/verification',
      '/pro/verification/documents?mode=resubmit',
      '/pro/verification/documents',
      null,
      '/onboarding/pro/preview',
    ]);
    expect(P10_SLOTS[0]).toBe('deletion');
  });
});

describe('P-10 professional home', () => {
  const FIRST_RUN = dash('not_started', {
    missing_items: ['bio', 'portfolio_images', 'verification_documents'],
  });
  const NO_COVER = { ...PRO, cover_file_id: null };

  it('first run, not started: chip, greeting, one banner, the checklist, the stats caption, preview', async () => {
    await open(FIRST_RUN, NO_COVER);
    expect(screen.getByRole('button', { name: chip('Not started') })).toBeTruthy();
    expect(
      screen.getByRole('header', { name: /^Good (morning|afternoon|evening), Meera$/ }),
    ).toBeTruthy();
    expect(screen.getByText('Get verified to appear in search')).toBeTruthy();
    expect(
      screen.getByText('Homeowners can only find and message verified professionals.'),
    ).toBeTruthy();
    expect(checklist()).toEqual([
      'Add a short bio',
      'Add a cover photo',
      'Publish your first project',
      'Submit verification documents',
    ]);
    expect(screen.getByText('Stats appear once you are verified')).toBeTruthy();
    // D-P6-118: the stale "next builds" line is gone.
    expect(screen.queryByText(/arrive in the next builds/)).toBeNull();
    await press('Submit documents');
    expect(mockPush).toHaveBeenLastCalledWith('/pro/verification/documents');
    await press('Add a cover photo');
    expect(mockPush).toHaveBeenLastCalledWith('/pro/profile');
    await press('Publish your first project');
    expect(mockPush).toHaveBeenLastCalledWith('/portfolio');
    await press('Preview your profile');
    expect(mockPush).toHaveBeenLastCalledWith('/onboarding/pro/preview');
    await press(chip('Not started'));
    expect(mockPush).toHaveBeenLastCalledWith('/pro/verification');
  });

  it('first run at 360: the chip collapses, the banner and checklist come before the counts', async () => {
    jest
      .mocked(useWindowDimensions)
      .mockReturnValue({ width: 360, height: 800, scale: 3, fontScale: 1 });
    await open(FIRST_RUN, NO_COVER);
    expect(screen.queryByText('Not started')).toBeNull();
    expect(screen.getByRole('button', { name: chip('Not started') })).toBeTruthy();
    expect(slots()).toEqual(['verification', 'checklist', 'counts', 'preview']);
    jest
      .mocked(useWindowDimensions)
      .mockReturnValue({ width: 390, height: 844, scale: 3, fontScale: 1 });
  });

  it('in review: info banner, View status, the verification row has left the checklist', async () => {
    await open(dash('pending', { missing_items: ['bio', 'portfolio_images'] }));
    expect(screen.getByRole('button', { name: chip('In review') })).toBeTruthy();
    expect(screen.getByText("We're checking your documents")).toBeTruthy();
    expect(
      screen.getByText("We usually review within 24 hours. We'll notify you when it's done."),
    ).toBeTruthy();
    expect(checklist()).toEqual(['Add a short bio', 'Publish your first project']);
    await press('View status');
    expect(mockPush).toHaveBeenLastCalledWith('/pro/verification');
  });

  it('needs more, one document: names it, prints the note, Upload opens resubmit', async () => {
    await open(
      dash('needs_more', {
        banner: {
          items: [{ kind: 'document', doc_type: 'gst_certificate', reason_code: null, note: NOTE }],
        },
        missing_items: ['portfolio_images'],
      }),
    );
    expect(screen.getByRole('button', { name: chip('Needs more from you') })).toBeTruthy();
    expect(screen.getByText('We need another document: GST certificate')).toBeTruthy();
    expect(screen.getByText(`"${NOTE}"`)).toBeTruthy();
    await press('Upload GST certificate');
    expect(mockPush).toHaveBeenLastCalledWith('/pro/verification/documents?mode=resubmit');
  });

  it('needs more, two documents with a long note: both named, nothing truncated', async () => {
    const long =
      'The electricity bill is older than three months. Please upload a bill, a rent agreement or a bank statement dated after Wed 1 Jul 2026 that shows the studio address in DLF Phase 2 exactly as you entered it.';
    await open(
      dash('needs_more', {
        banner: {
          items: [
            { kind: 'document', doc_type: 'gst_certificate', reason_code: null, note: NOTE },
            { kind: 'document', doc_type: 'trade_licence', reason_code: null, note: long },
          ],
        },
      }),
    );
    expect(
      screen.getByText('We need two more documents: GST certificate and trade licence'),
    ).toBeTruthy();
    const message = screen.getByText(
      `GST certificate: the copy is cropped. Please upload all four corners. Trade licence: the electricity bill is older than three months. Please upload a bill, a rent agreement or a bank statement dated after Wed 1 Jul 2026 that shows the studio address in DLF Phase 2 exactly as you entered it.`,
    );
    expect(message.props.numberOfLines).toBeUndefined();
    await press('Upload documents');
    expect(mockPush).toHaveBeenLastCalledWith('/pro/verification/documents?mode=resubmit');
  });

  it('needs more, three items: one banner naming the first and "and 2 more"', async () => {
    await open(
      dash('needs_more', {
        banner: {
          items: [
            {
              kind: 'document',
              doc_type: 'gov_photo_id',
              reason_code: 'document_expired',
              note: null,
            },
            { kind: 'document', doc_type: 'gst_certificate', reason_code: null, note: NOTE },
            { kind: 'reference', doc_type: null, reason_code: 'reference_unreachable', note: null },
          ],
        },
      }),
    );
    expect(
      screen.getByText('We need another document: Government photo ID, and 2 more'),
    ).toBeTruthy();
    expect(screen.getByText('"This document has expired. Upload a current one."')).toBeTruthy();
    expect(withRole('summary')).toHaveLength(1);
  });

  it('needs more, a reference: the reference is not named, Give another reference', async () => {
    await open(
      dash('needs_more', {
        banner: {
          items: [
            { kind: 'reference', doc_type: null, reason_code: 'reference_unreachable', note: null },
          ],
        },
      }),
    );
    expect(screen.getByText('We need another reference')).toBeTruthy();
    await press('Give another reference');
    expect(mockPush).toHaveBeenLastCalledWith('/pro/verification/documents?mode=resubmit');
  });

  it('not approved: danger banner announced as an alert, the reason, Submit again', async () => {
    await open(dash('rejected', { banner: { reason_code: 'document_mismatch' } }));
    expect(screen.getByRole('button', { name: chip('Not approved') })).toBeTruthy();
    expect(withRole('alert')).toHaveLength(1);
    const alert = withRole('alert')[0]!;
    expect(within(alert).getByText("We couldn't verify your profile")).toBeTruthy();
    expect(
      within(alert).getByText(
        'Reason: the details on this document do not match your profile. You can fix this and submit again.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Stats appear once you are verified')).toBeTruthy();
    await press('Submit again');
    expect(mockPush).toHaveBeenLastCalledWith('/pro/verification/documents');
  });

  it('suspended: the paused line with the date, Contact support opens the support link', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await open(dash('suspended', { banner: { suspended_at: THU, reason_code: 'fake_identity' } }));
    expect(screen.getByRole('button', { name: chip('Suspended') })).toBeTruthy();
    expect(screen.getByText('Your profile is hidden from homeowners')).toBeTruthy();
    expect(
      screen.getByText(
        "We paused your verification on Thu 1 Oct 2026. Your existing conversations continue, but you can't receive new enquiries.",
      ),
    ).toBeTruthy();
    expect(screen.getByText('Stats appear once you are verified')).toBeTruthy();
    await press('Contact support');
    expect(openURL).toHaveBeenCalledWith(expect.stringMatching(/^mailto:.*Verification$/));
    openURL.mockRestore();
  });

  it('just verified, first open: no banner, the "Verified" chip, real counts, the no-enquiries block', async () => {
    await open(
      dash('verified', {
        chip: { state: 'verified', first_session_after_decision: true },
        counts: { profile_views_7d: 12, enquiries_7d: 0 },
      }),
      { ...PRO, verification_status: 'verified' },
    );
    expect(screen.getByRole('button', { name: chip('Verified') })).toBeTruthy();
    expect(withRole('summary')).toHaveLength(0);
    expect(screen.queryByText("You're verified")).toBeNull();
    expect(screen.getByLabelText('Profile views, last 7 days: 12')).toBeTruthy();
    expect(screen.getByLabelText('Enquiries, last 7 days: 0')).toBeTruthy();
    expect(screen.getByText('No enquiries yet.')).toBeTruthy();
    await press('Add a project');
    expect(mockPush).toHaveBeenLastCalledWith('/portfolio');
  });

  it('verified with new enquiries: the count, the oldest, two rows, and Reply', async () => {
    const enquiry = (n: number, hours: number) => ({
      id: `00000000-0000-4000-8000-00000000010${n}`,
      status: 'new',
      origin: 'enquiry',
      counterpart: { kind: 'homeowner', name: `Ritu ${n}`, is_former_member: false },
      category: null,
      locality: null,
      last_message: {
        snippet: `We have a 3 BHK ${n}`,
        kind: 'text',
        sender_is_me: false,
        created_at: new Date(Date.now() - hours * 3_600_000).toISOString(),
      },
      last_message_at: new Date(Date.now() - hours * 3_600_000).toISOString(),
      unread_count: 1,
      can_send: true,
      read_only_reason: null,
      has_open_consultation: false,
      created_at: new Date(Date.now() - hours * 3_600_000).toISOString(),
      enquiry_at: new Date(Date.now() - hours * 3_600_000).toISOString(),
    });
    mockEnquiries = [enquiry(1, 5), enquiry(2, 2), enquiry(3, 1)];
    await open(dash('verified', { counts: { profile_views_7d: 38, enquiries_7d: 4 } }), {
      ...PRO,
      verification_status: 'verified',
    });
    expect(screen.queryByText('No enquiries yet.')).toBeNull();
    // The real client asked the server for what waits on the professional.
    const asked = mockRequest.mock.calls
      .map(([p]) => p)
      .filter((p) => p.startsWith('/conversations?'));
    expect(asked[0]).toBe('/conversations?filter=needs_reply&limit=20');
    expect(screen.getByText('3 waiting for your reply')).toBeTruthy();
    expect(screen.getByText('Waiting 5 h')).toBeTruthy();
    expect(screen.getByText('We have a 3 BHK 1')).toBeTruthy();
    expect(screen.getByText('We have a 3 BHK 2')).toBeTruthy();
    expect(screen.queryByText('We have a 3 BHK 3')).toBeNull();
    expect(slots()[0]).toBe('enquiries');
    await press('Reply');
    expect(mockNavigate).toHaveBeenCalledWith({ pathname: '/messages', params: { filter: 'new' } });
  });

  it('enquiry tabs over the real list; offline keeps the session answer for every tab (088, 089)', async () => {
    const at = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
    const base = (n: number, hours: number, status: 'new' | 'active', name: string) => ({
      id: `00000000-0000-4000-8000-00000000020${n}`,
      status,
      origin: 'enquiry',
      counterpart: { kind: 'homeowner', name, is_former_member: false },
      category: null,
      locality: null,
      last_message: {
        snippet: `Note ${n}`,
        kind: 'text',
        sender_is_me: false,
        created_at: at(hours),
      },
      last_message_at: at(hours),
      unread_count: 0,
      can_send: true,
      read_only_reason: null,
      has_open_consultation: false,
      created_at: at(hours + 1),
      enquiry_at: at(hours),
    });
    mockEnquiries = [base(1, 48, 'active', 'Ananya Rao'), base(2, 5, 'new', 'Vikram Mehta')];
    await open(dash('verified', { counts: { profile_views_7d: 1, enquiries_7d: 1 } }), {
      ...PRO,
      verification_status: 'verified',
    });
    const radio = async (name: string) => {
      await act(async () => {
        fireEvent.press(screen.getByRole('radio', { name }));
        await Promise.resolve();
      });
      await flush();
    };
    expect(screen.getByText('Ananya Rao')).toBeTruthy();
    expect(screen.getByText('Vikram Mehta')).toBeTruthy();
    await radio('New');
    expect(screen.queryByText('Ananya Rao')).toBeNull();
    expect(screen.getByText('Vikram Mehta')).toBeTruthy();

    // 089: the connection drops and a refresh fails; the rows already read stay, every tab works.
    mockEnquiriesOffline = true;
    act(() => netinfo().__emit({ isConnected: false, isInternetReachable: false }));
    await flush();
    await radio('Waiting on you');
    expect(screen.getByText('Ananya Rao')).toBeTruthy();
    expect(screen.queryByText('Vikram Mehta')).toBeNull();
    expect(screen.getByRole('button', { name: /^Reply/ })).toBeDisabled();
  });

  it('offline with nothing read this session: says so, never "No enquiries yet."', async () => {
    mockEnquiriesOffline = true;
    await open(dash('verified', { counts: { profile_views_7d: 1, enquiries_7d: 0 } }), {
      ...PRO,
      verification_status: 'verified',
    });
    expect(screen.getByText("You're offline. Your enquiries show once you connect.")).toBeTruthy();
    expect(screen.queryByText('No enquiries yet.')).toBeNull();
  });

  it('verified, no enquiries yet, later session: the wordmark alone, no chip', async () => {
    await open(dash('verified', { counts: { profile_views_7d: 12, enquiries_7d: 0 } }), {
      ...PRO,
      verification_status: 'verified',
    });
    expect(screen.queryByRole('button', { name: /^Verification:/ })).toBeNull();
    expect(screen.getByLabelText('Tatva')).toBeTruthy();
    expect(slots()).toEqual(['enquiries', 'counts', 'preview']);
  });

  it('draft, files not submitted: "Finish verification" with Continue; the chip stays Not started', async () => {
    await verificationDraft.save(OWNER, {
      photo_id: { docType: 'gov_photo_id', photos: [{ fileId: PRO.cover_file_id, size: 1 }] },
    });
    await open(dash('not_started'));
    expect(screen.getByText('Finish verification')).toBeTruthy();
    expect(screen.getByText("Your documents aren't submitted yet.")).toBeTruthy();
    expect(screen.getByRole('button', { name: chip('Not started') })).toBeTruthy();
    await press('Continue');
    expect(mockPush).toHaveBeenLastCalledWith('/pro/verification/documents');
  });

  it('a draft of another professional on this phone is not shown', async () => {
    await verificationDraft.save('someone-else', {
      photo_id: { docType: 'gov_photo_id', photos: [{ fileId: PRO.cover_file_id, size: 1 }] },
    });
    await open(dash('not_started'));
    expect(screen.getByText('Get verified to appear in search')).toBeTruthy();
  });

  it('refresh failed: the last known banner stays above the notice, with its time; Try again', async () => {
    await open(dash('pending'));
    screen.unmount();
    let fail = true;
    serve(() =>
      fail
        ? Promise.reject(new ApiError('SERVICE_UNAVAILABLE', 503, 'r', {}))
        : Promise.resolve(dash('pending')),
    );
    show();
    await flush();
    expect(screen.getByText("We're checking your documents")).toBeTruthy();
    expect(screen.getByText("We couldn't refresh your home. Try again.")).toBeTruthy();
    expect(screen.getByText(/^Last updated \d{1,2}:\d{2} (am|pm)$/)).toBeTruthy();
    expect(slots()).toEqual(['verification', 'refresh', 'counts', 'preview']);
    fail = false;
    await press('Try again');
    expect(screen.queryByText("We couldn't refresh your home. Try again.")).toBeNull();
    expect(screen.queryByText(/^Last updated/)).toBeNull();
  });

  it('offline, cached: the banner action is off with its reason and Last updated shows', async () => {
    await open(dash('pending'));
    screen.unmount();
    serve(() => Promise.reject(new NetworkError('r', false)));
    show();
    act(() => netinfo().__emit({ isConnected: false, isInternetReachable: false }));
    await flush();
    expect(
      screen.getByRole('button', { name: 'View status' }).props.accessibilityState,
    ).toMatchObject({ disabled: true });
    expect(screen.getByText('Connect to the internet to continue.')).toBeTruthy();
    expect(screen.getByText(/^Last updated/)).toBeTruthy();
    expect(screen.queryByText("We couldn't refresh your home. Try again.")).toBeNull();
    // 089: what offline means here, in the same words as the homeowner's Home.
    // UX-03: the kit's one offline line, with the time of the saved copy.
    expect(
      screen.getByText(
        /^You are offline\. Showing what was saved on this phone\. Last synced \d{2}:\d{2}\.$/,
      ),
    ).toBeTruthy();
    // Said once: the app's strip, which says something else, stays away.
    expect(appStripShows()).toBe(false);
  });

  it('loading: the header and greeting at once, the page busy', async () => {
    serve(() => new Promise(() => undefined));
    show();
    await flush();
    expect(
      screen.getByRole('header', { name: /^Good (morning|afternoon|evening), Meera$/ }),
    ).toBeTruthy();
    expect(screen.getByLabelText('Loading your home')).toBeTruthy();
    expect(screen.queryByText('Stats appear once you are verified')).toBeNull();
  });

  it('error, nothing cached: the error state with its code; Try again reads again', async () => {
    let fail = true;
    await open(() =>
      fail
        ? Promise.reject(new ApiError('SERVICE_UNAVAILABLE', 503, 'r', {}))
        : Promise.resolve(dash('pending')),
    );
    expect(screen.getByText('We could not load your home')).toBeTruthy();
    expect(screen.getByText('Check your connection and try again.')).toBeTruthy();
    expect(screen.getByText('Code: TVA-HOME-503')).toBeTruthy();
    fail = false;
    await press('Try again');
    expect(screen.getByText("We're checking your documents")).toBeTruthy();
  });

  it('scheduled for deletion: the reminder banner first, Open Account', async () => {
    await open(
      dash('verified', {
        deletion: { execute_after: MON19 },
        counts: { profile_views_7d: 0, enquiries_7d: 0 },
      }),
      { ...PRO, verification_status: 'verified' },
    );
    expect(screen.getByText('Your account will be deleted on Mon 19 Oct 2026')).toBeTruthy();
    expect(
      screen.getByText(
        'Until then everything works as usual. You can keep your account from Account.',
      ),
    ).toBeTruthy();
    expect(slots()[0]).toBe('deletion');
    await press('Open Account');
    expect(mockPush).toHaveBeenLastCalledWith('/account');
  });

  it('nothing missing: the checklist block is not rendered', async () => {
    await open(dash('pending'));
    expect(screen.queryByLabelText('Finish your profile')).toBeNull();
  });

  it('a deactivated main category: the new-primary prompt, not a checklist row', async () => {
    await open(dash('pending', { missing_items: ['primary_category', 'bio'] }));
    expect(screen.getByText('Your main category is no longer offered on Tatva')).toBeTruthy();
    expect(checklist()).toEqual(['Add a short bio']);
    await press('Choose a category');
    expect(mockPush).toHaveBeenLastCalledWith('/onboarding/pro/category?from=edit');
  });

  it('profile not finished: the set-up card stays, P-10 is not drawn', async () => {
    mockMe = { ...ME, onboarding: { ...ME.onboarding, professional_done: false } };
    await open(dash('not_started'));
    expect(screen.getByText('Continue your profile')).toBeTruthy();
    expect(mockRequest.mock.calls.map((c) => c[0])).not.toContain('/professionals/me/dashboard');
  });
});

describe('P-10 active role is homeowner', () => {
  it('a link to the professional home asks before switching; Stay keeps the homeowner home', async () => {
    mockMe = { ...ME, active_role: 'homeowner' };
    mockParams = { as: 'professional' };
    serve(dash('pending'));
    show();
    await flush();
    expect(screen.getByText('Switch to your professional account?')).toBeTruthy();
    expect(screen.getByText('This screen is part of your professional account.')).toBeTruthy();
    await press('Stay as homeowner');
    expect(screen.queryByText('Switch to your professional account?')).toBeNull();
    expect(
      screen.getByText('Find a verified professional for your home in Gurugram.'),
    ).toBeTruthy();
    expect(mockRequest).not.toHaveBeenCalledWith('/me/active-role', expect.anything());
  });

  it('Switch and open changes the active role; never a silent switch', async () => {
    mockMe = { ...ME, active_role: 'homeowner' };
    serve(dash('pending'));
    show();
    await flush();
    expect(screen.queryByText('Switch to your professional account?')).toBeNull();
    screen.unmount();
    mockParams = { as: 'professional' };
    show();
    await flush();
    await press('Switch and open');
    expect(mockRequest).toHaveBeenCalledWith(
      '/me/active-role',
      expect.objectContaining({ method: 'PATCH', body: { role: 'professional' } }),
    );
    expect(mockSetMe).toHaveBeenCalledWith(
      expect.objectContaining({ active_role: 'professional' }),
    );
  });
});

describe('R-05-home: the professional Home blocks from GET /me/home (016)', () => {
  const RAO = { id: '77777777-7777-4777-8777-777777777771', name: 'Rao residence' };
  const now = new Date().toISOString();
  const job = (n: number, extra: Record<string, unknown>) => ({
    id: `88888888-8888-4888-8888-88888888888${n}`,
    title: 'Kitchen',
    status: 'active',
    client_first_name: 'Ananya',
    next: null,
    updated_at: now,
    ...extra,
  });
  const PRO_HOME = {
    face: 'professional',
    order: ['continue', 'jobs', 'projects', 'waiting', 'saved'],
    continue: {
      status: 'ok',
      items: [
        {
          kind: 'plan',
          id: '99999999-9999-4999-8999-999999999991',
          title: 'Kitchen plan',
          updated_at: now,
          home_project: RAO,
          image: null,
        },
        {
          kind: 'board',
          id: '99999999-9999-4999-8999-999999999992',
          title: 'Loose ideas',
          updated_at: now,
          home_project: null,
          image: null,
        },
      ],
    },
    jobs: {
      status: 'ok',
      total: 4,
      items: [
        job(1, { next: { title: 'Site visit with Rohit Sethi', due_date: '2026-12-14' } }),
        job(2, {
          status: 'proposed',
          client_first_name: 'Kavya',
          title: 'Wardrobes, master bedroom',
        }),
        job(3, {
          status: 'handover',
          client_first_name: 'Rahul',
          title: 'Puja unit',
          updated_at: '2026-12-12T06:00:00.000Z',
        }),
      ],
    },
    projects: { status: 'ok', total: 0, items: [] },
    waiting: {
      status: 'ok',
      total: 1,
      items: [
        {
          kind: 'plan_review',
          id: '66666666-6666-4666-8666-666666666661',
          subject_id: '66666666-6666-4666-8666-666666666662',
          count: 1,
          actor_first_name: 'Rohit',
          job_title: null,
          home_project: null,
          amount_paise: null,
          created_at: now,
        },
      ],
    },
    saved: {
      status: 'ok',
      items: [
        {
          asset_id: '55555555-5555-4555-8555-555555555551',
          kind: 'library_asset',
          title: 'Teak media unit',
          home_project: RAO,
          created_at: now,
        },
      ],
    },
  };
  async function openWith(
    d: ProfessionalDashboard,
    home: unknown = PRO_HOME,
    more?: unknown,
    slow: (path: string) => Promise<void> = () => Promise.resolve(),
  ) {
    serve(async () => slow('/professionals/me/dashboard').then(() => d), {
      ...PRO,
      verification_status: d.banner.state,
    });
    const base = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation((path, opts) =>
      path === '/me/home'
        ? Promise.resolve(home)
        : path === '/me/home/more' && more
          ? Promise.resolve(more)
          : path.startsWith('/conversations?')
            ? slow(path).then(() => base(path, opts))
            : base(path, opts),
    );
    show();
    await flush();
  }
  const VERIFIED = dash('verified', { counts: { profile_views_7d: 3, enquiries_7d: 0 } });
  // Each test starts with no offline copy of /me/home from the one before.
  beforeEach(() => {
    dropCache('me-home');
    dropCache('me-home-more');
  });

  it('says Hello while the blocks are on their way; the older greeting only when they fail', async () => {
    serve(() => Promise.resolve(VERIFIED), { ...PRO, verification_status: VERIFIED.banner.state });
    const base = mockRequest.getMockImplementation()!;
    let fail!: (e: Error) => void;
    const wait = new Promise<never>((_, no) => (fail = no));
    mockRequest.mockImplementation((path, opts) => (path === '/me/home' ? wait : base(path, opts)));
    show();
    await flush();
    expect(screen.getByRole('header', { name: 'Hello, Meera' })).toBeTruthy();
    fail(new Error('no answer'));
    await flush();
    expect(screen.queryByText('Hello, Meera')).toBeNull();
    expect(screen.getByText(/^Good (morning|afternoon|evening), Meera$/)).toBeTruthy();
  });

  it('verified: "Hello", Start, Continue named by project, Jobs in progress with Next lines', async () => {
    await openWith(VERIFIED);
    expect(screen.getByRole('header', { name: 'Hello, Meera' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start' })).toBeTruthy();
    // 016 V3: the sub line is the home project; a card with none has no line.
    expect(screen.getByRole('button', { name: 'Kitchen plan, Rao residence' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Loose ideas' })).toBeTruthy();
    // 016 V4, V5.
    expect(screen.getByText('Jobs in progress')).toBeTruthy();
    expect(screen.getByLabelText('4 items')).toBeTruthy();
    expect(
      screen.getByRole('button', {
        name: 'Ananya, Active, Kitchen, Next: Site visit with Rohit Sethi, 14 Dec 2026',
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', {
        name: 'Kavya, Proposed, Wardrobes, master bedroom, Next: Waiting for Kavya to accept',
      }),
    ).toBeTruthy();
    // 088 V8: no next step to name, so the last activity.
    expect(
      screen.getByRole('button', { name: 'Rahul, Handover, Puja unit, Last activity 12 Dec 2026' }),
    ).toBeTruthy();
    // DEV-04: no job row names the home project.
    const jobs = within(screen.getByTestId('home-jobs'));
    expect(jobs.queryByText(/Rao residence/)).toBeNull();
    // 016 V6: the plan ask and Recently saved.
    expect(screen.getByText('Rohit asked you to review a plan')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Teak media unit, Rao residence' })).toBeTruthy();
    // The older P-10 sections stay below the blocks.
    expect(slots().indexOf('blocks')).toBeLessThan(slots().indexOf('enquiries'));
  });

  it('job rows open the job; See all opens the jobs list; Review opens the plan review', async () => {
    await openWith(VERIFIED);
    await press(/^Rahul, Handover, Puja unit/);
    expect(mockPush).toHaveBeenLastCalledWith('/record/88888888-8888-4888-8888-888888888883');
    await act(async () => {
      fireEvent.press(
        within(screen.getByTestId('home-jobs')).getByRole('button', { name: 'See all' }),
      );
      await Promise.resolve();
    });
    expect(mockPush).toHaveBeenLastCalledWith('/pro/records');
    await press('Review: Rohit asked you to review a plan');
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/plans/review/[id]',
      params: { id: '66666666-6666-4666-8666-666666666662' },
    });
  });

  it('not verified: the verification banner stays above the blocks (G3)', async () => {
    await openWith(dash('pending'));
    const order = slots();
    expect(order.indexOf('verification')).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('verification')).toBeLessThan(order.indexOf('blocks'));
  });

  describe('on a slow connection (QA-06)', () => {
    /** Answers held back until the test lets them through. */
    const gate = () => {
      let open!: () => void;
      const wait = new Promise<void>((done) => (open = done));
      return { wait, open };
    };
    const asked = () => mockRequest.mock.calls.map(([path]) => path);
    const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
    const waitingEnquiry = {
      id: '00000000-0000-4000-8000-0000000000e1',
      status: 'new',
      origin: 'enquiry',
      counterpart: { kind: 'homeowner', name: 'Ritu', is_former_member: false },
      category: null,
      locality: null,
      last_message: { snippet: 'Hi', kind: 'text', sender_is_me: false, created_at: hourAgo },
      last_message_at: hourAgo,
      unread_count: 1,
      can_send: true,
      read_only_reason: null,
      has_open_consultation: false,
      created_at: hourAgo,
      enquiry_at: hourAgo,
    };
    beforeEach(() => dropCache('pro-home-shape'));
    afterEach(() => dropCache('pro-home-shape'));

    it('opens on the saved blocks with room held above them, and keeps them mounted', async () => {
      writeCache('pro-home-shape', { line: 24, enquiries: 260 });
      writeCache('me-home', PRO_HOME);
      mockEnquiries = [waitingEnquiry];
      const dashboard = gate();
      const inbox = gate();
      const slow = (path: string) =>
        path === '/professionals/me/dashboard'
          ? dashboard.wait
          : path.startsWith('/conversations?')
            ? inbox.wait
            : Promise.resolve();
      await openWith(VERIFIED, PRO_HOME, undefined, slow);
      // The saved work is there to press; nothing about verification or enquiries is claimed.
      expect(screen.getByText('Jobs in progress')).toBeTruthy();
      expect(slots()).toEqual(['enquiries', 'blocks']);
      expect(screen.queryByText('Verified professional')).toBeNull();
      expect(screen.queryByTestId('p10-enquiries-head')).toBeNull();
      // What sits further down has not asked yet.
      expect(asked()).not.toContain('/me/home/more');

      const before = screen.getByTestId('home-blocks');
      dashboard.open();
      await flush();
      expect(slots().indexOf('enquiries')).toBeLessThan(slots().indexOf('blocks'));
      expect(asked()).not.toContain('/me/home/more');
      inbox.open();
      await flush();
      expect(screen.getByTestId('p10-enquiries-head')).toBeTruthy();
      expect(screen.getByTestId('home-blocks')).toBe(before);
      expect(asked()).toContain('/me/home/more');
    });

    it('a first read that fails says so and leaves the saved blocks to use', async () => {
      writeCache('pro-home-shape', { line: 24 });
      writeCache('me-home', PRO_HOME);
      await openWith(VERIFIED, PRO_HOME, undefined, (path) =>
        path === '/professionals/me/dashboard'
          ? Promise.reject(new NetworkError('r', true))
          : Promise.resolve(),
      );
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
      expect(screen.getByText('Jobs in progress')).toBeTruthy();
    });

    it('keeps heights only, once everything above the blocks has answered', async () => {
      await openWith(VERIFIED);
      const layout = (id: string, height: number) =>
        fireEvent(screen.getByTestId(id), 'layout', { nativeEvent: { layout: { height } } });
      layout('p10-blocks', 900);
      layout('verified-line', 24.4);
      await flush();
      const kept = await readCache('pro-home-shape', z.record(z.string(), z.number()));
      expect(kept?.value).toEqual({ line: 24 });
    });
  });

  it('without an answer from /me/home, the professional Home stays as it was', async () => {
    serve(VERIFIED, { ...PRO, verification_status: 'verified' });
    show();
    await flush();
    expect(slots()).not.toContain('blocks');
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
    expect(screen.queryByText('Jobs in progress')).toBeNull();
  });

  // 088 V9, V10 and 016 V6: `GET /me/home/more`.
  const JOB = '88888888-8888-4888-8888-888888888881';
  const THREAD = '44444444-4444-4444-8444-444444444441';
  const sentItem = (extra: Record<string, unknown> = {}) => ({
    kind: 'estimate',
    job_id: JOB,
    job_title: 'Kitchen and living room',
    counterpart_name: 'Ananya Rao',
    version: 3,
    change: false,
    total_paise: 1_000_00,
    milestone_id: null,
    milestone_title: null,
    at: '2026-12-14T06:00:00.000Z',
    ...extra,
  });
  const brief = (n: number, extra: Record<string, unknown> = {}) => ({
    share_id: `33333333-3333-4333-8333-33333333333${n}`,
    conversation_id: THREAD,
    project_name: 'Rao residence',
    homeowner_first_name: 'Ananya',
    has_brief: true,
    shared_at: '2026-12-13T06:00:00.000Z',
    ...extra,
  });
  const MORE = {
    sent: { status: 'ok', total: 1, items: [sentItem()] },
    briefs: {
      status: 'ok',
      total: 2,
      items: [
        brief(1),
        brief(2, {
          homeowner_first_name: 'Vikram',
          project_name: 'Mehta residence',
          has_brief: false,
        }),
      ],
    },
    professionals: {
      status: 'ok',
      items: [
        {
          id: '22222222-2222-4222-8222-222222222221',
          slug: 'rohit-sethi',
          display_name: 'Rohit Sethi',
          business_name: null,
          primary_category: { id: JOB, slug: 'carpenter', name: 'Carpenter' },
          categories: [],
          localities: [{ id: JOB, slug: 'sector-56', name: 'Sector 56' }],
          years_experience: null,
          cover: null,
          verified_at: now,
          first_reply_median_s: null,
          is_sample: false,
        },
      ],
    },
  };
  const openLater = (more: unknown, home: unknown = PRO_HOME) => openWith(VERIFIED, home, more);
  const blockOrder = () => {
    const seen: string[] = [];
    for (const n of screen.UNSAFE_root.findAll(
      (x) => typeof x.props.testID === 'string' && /^home-(?!blocks)/.test(x.props.testID),
    )) {
      const id = String(n.props.testID);
      if (!seen.includes(id)) seen.push(id);
    }
    return seen;
  };

  it('after the jobs: what waits on the client, briefs to read; people on the projects last', async () => {
    await openLater(MORE);
    expect(blockOrder()).toEqual([
      'home-continue',
      'home-jobs',
      'home-sent',
      'home-briefs',
      'home-waiting',
      'home-saved',
      'home-people',
    ]);
    expect(within(screen.getByTestId('home-sent')).queryByText('See all')).toBeNull();
    await press('Quote version 3, Kitchen and living room, sent 14 Dec 2026');
    expect(mockPush).toHaveBeenLastCalledWith(`/record/${JOB}/estimate/3`);
    expect(screen.getByText('Vikram shared a project: Mehta residence')).toBeTruthy();
    // The thread, so reading the brief is what clears it from this list.
    await press('Ananya shared a brief: Rao residence, Shared 13 Dec 2026');
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/messages/[id]',
      params: { id: THREAD },
    });
    expect(screen.getByText('Carpenter, Sector 56')).toBeTruthy();
    await press(/^Rohit Sethi/);
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/professionals/[slug]',
      params: { slug: 'rohit-sethi' },
    });
  });

  it('names each kind of wait, and See all only when there are more than shown', async () => {
    await openLater({
      ...MORE,
      sent: {
        status: 'ok',
        total: 5,
        items: [
          sentItem({ change: true }),
          sentItem({ kind: 'milestone', milestone_id: THREAD, milestone_title: 'Base units' }),
          sentItem({ kind: 'handover' }),
        ],
      },
    });
    expect(screen.getByText('Changed quote, version 3')).toBeTruthy();
    expect(screen.getByText('Milestone: Base units')).toBeTruthy();
    expect(within(screen.getByTestId('home-sent')).getByText('Handover')).toBeTruthy();
    await act(async () => {
      fireEvent.press(
        within(screen.getByTestId('home-sent')).getByRole('button', { name: 'See all' }),
      );
      await Promise.resolve();
    });
    expect(mockPush).toHaveBeenLastCalledWith('/approvals');
    expect(within(screen.getByTestId('home-briefs')).queryByText('See all')).toBeNull();
  });

  it('keeps the new blocks when the server order has no jobs block', async () => {
    await openLater(MORE, { ...PRO_HOME, order: ['continue'] });
    expect(blockOrder()).toEqual(['home-continue', 'home-sent', 'home-briefs', 'home-people']);
  });

  it('leaves no hole for an empty, failed or off block, or an older server', async () => {
    await openLater({
      sent: { status: 'off' },
      briefs: { status: 'failed' },
      professionals: { status: 'ok', items: [] },
    });
    expect(blockOrder()).toEqual(['home-continue', 'home-jobs', 'home-waiting', 'home-saved']);
  });

  it('a verified professional has the line under the greeting, which opens what was checked', async () => {
    await openWith(VERIFIED);
    await press('Verified professional. See what was checked');
    expect(mockPush).toHaveBeenLastCalledWith('/pro/verification');
  });

  it('nobody else has the verified line', async () => {
    await openWith(dash('pending'));
    expect(screen.queryByText('Verified professional')).toBeNull();
  });
});
