import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ProfessionalExtrasSelf } from '@tatva/contracts';
import { Image } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import ExtrasStep from '@/app/onboarding/pro/extras';
import { ToastProvider } from '@/components/Overlays';
import { flushEvents } from '@/lib/analytics';
import type * as ApiModule from '@/lib/api';

/** The logo, qualifications and prices screen (TATVA-DOCS/51 spec 08, part 7), as its owner uses it. */

jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  ImageManipulator: {
    manipulate: () => ({
      crop: jest.fn(),
      resize: jest.fn(),
      renderAsync: () =>
        Promise.resolve({ saveAsync: () => Promise.resolve({ uri: 'file:///out.jpg' }) }),
    }),
  },
}));
jest.mock('expo-file-system', () => ({
  UploadType: { MULTIPART: 1 },
  File: class {
    arrayBuffer() {
      return Promise.resolve(new Uint8Array(1234).buffer);
    }
    createUploadTask() {
      return { uploadAsync: () => Promise.resolve({ status: 204 }) };
    }
  },
}));
jest.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digest: () => Promise.resolve(new Uint8Array(32).buffer),
}));
jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: () =>
    Promise.resolve({
      canceled: false,
      assets: [{ uri: 'file:///p.jpg', width: 900, height: 900 }],
    }),
}));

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
const mockBack = jest.fn<void, []>();
const mockDispatch = jest.fn<void, unknown[]>();
let mockParams: Record<string, string> = {};
let mockFocused = true;
type Remove = (e: { preventDefault: () => void; data: { action: unknown } }) => void;
let mockBeforeRemove: Remove | null = null;
jest.mock('expo-router', () => {
  const navigation = {
    addListener: (_: string, cb: Remove) => {
      mockBeforeRemove = cb;
      return () => undefined;
    },
    isFocused: () => mockFocused,
    dispatch: (a: unknown) => mockDispatch(a),
  };
  return {
    router: {
      push: (...a: unknown[]) => mockPush(...a),
      replace: jest.fn(),
      back: () => mockBack(),
      canGoBack: () => true,
    },
    useLocalSearchParams: () => mockParams,
    useFocusEffect: () => undefined,
    useNavigation: () => navigation,
  };
});

let mockActiveRole: 'homeowner' | 'professional' = 'professional';
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({
    state: { kind: 'signed_in', me: { active_role: mockActiveRole } },
    setMe: jest.fn(),
    forget: jest.fn(() => Promise.resolve()),
  }),
}));

const { ApiError } = jest.requireActual<typeof ApiModule>('@/lib/api');
const apiError = (code: string, status: number, details: Record<string, unknown> = {}) =>
  Promise.reject(new ApiError(code as never, status, 'r', details));
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const FILE_ID = id(77);

const EMPTY: ProfessionalExtrasSelf = {
  logo: null,
  qualifications: [],
  rates: [],
  rate_bases: ['per_sqft', 'per_day'],
};
const FULL: ProfessionalExtrasSelf = {
  ...EMPTY,
  logo: { file_id: id(5), url: 'https://img.example/logo.jpg' },
  qualifications: [
    {
      id: id(1),
      kind: 'degree',
      title: 'B.Arch',
      institution: 'CEPT University',
      year: 2014,
      checked: true,
    },
    {
      id: id(2),
      kind: 'training',
      title: 'Lime plaster workshop',
      institution: null,
      year: null,
      checked: false,
    },
  ],
  rates: [
    {
      basis: 'per_sqft',
      amount_min_paise: 120_000,
      amount_max_paise: 180_000,
      note: 'Labour only',
    },
  ],
};

type Route = (opts?: RequestOpts) => unknown;
/** A small server: it keeps what it is given, as Tatva does. */
let server: ProfessionalExtrasSelf;
function serve(start: ProfessionalExtrasSelf, over: Record<string, Route> = {}) {
  server = start;
  let n = 100;
  mockRequest.mockImplementation((path, opts) => {
    const key = `${opts?.method ?? 'GET'} ${path}`;
    const body = (opts?.body ?? {}) as { items: never[]; file_id: string | null };
    const hit = over[key];
    if (hit) {
      const v = hit(opts);
      return v instanceof Promise ? v : Promise.resolve(v);
    }
    switch (key) {
      case 'GET /professionals/me/extras':
        return Promise.resolve(server);
      case 'PUT /professionals/me/qualifications':
        server = {
          ...server,
          qualifications: (body.items as ProfessionalExtrasSelf['qualifications']).map((q) => ({
            ...q,
            id: q.id ?? id((n += 1)),
            checked: false,
          })),
        };
        return Promise.resolve(server);
      case 'PUT /professionals/me/rates':
        server = { ...server, rates: body.items };
        return Promise.resolve(server);
      case 'PUT /professionals/me/logo':
        server = {
          ...server,
          logo: body.file_id ? { file_id: body.file_id, url: 'https://img.example/new.jpg' } : null,
        };
        return Promise.resolve(server);
      case 'POST /files':
        return Promise.resolve({
          file_id: FILE_ID,
          upload: { url: 'https://s3.example/x', fields: {}, expires_at: 'x' },
        });
      case `POST /files/${FILE_ID}/complete`:
        return Promise.resolve(fileStatus());
      default:
        return Promise.reject(new Error(`unexpected ${key}`));
    }
  });
}
const fileStatus = (over: Record<string, unknown> = {}) => ({
  file_id: FILE_ID,
  purpose: 'cover',
  scan_status: 'clean',
  moderation_status: 'approved',
  exif_stripped: true,
  ready: true,
  width: 900,
  height: 900,
  ...over,
});
const checks = (over: Record<string, unknown> = {}) => ({
  profile_photo: null,
  logo: null,
  project_photos: { ready: 0, waiting: 0, needed: 3 },
  ...over,
});
const PENDING = fileStatus({ scan_status: 'pending', moderation_status: 'pending', ready: false });

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 30; i += 1) await Promise.resolve();
  });
};
async function show() {
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ToastProvider>
        <ExtrasStep />
      </ToastProvider>
    </SafeAreaProvider>,
  );
  await flush();
}
/** Presses the last control with that name: a sheet or dialog is drawn after the screen. */
const press = async (name: string | RegExp) => {
  await act(async () => {
    fireEvent.press(screen.getAllByRole('button', { name }).at(-1)!);
    await Promise.resolve();
  });
  await flush();
};
const type = (label: string, text: string) =>
  fireEvent.changeText(screen.getByLabelText(label), text);
const choose = async (field: RegExp, option: string) => {
  await press(field);
  await act(async () => {
    fireEvent.press(screen.getByRole('radio', { name: option }));
    await Promise.resolve();
  });
};
const puts = (what: string) =>
  mockRequest.mock.calls
    .filter(([p, o]) => p === `/professionals/me/${what}` && o?.method === 'PUT')
    .map(([, o]) => o!.body);
const button = (name: string) => screen.getAllByRole('button', { name }).at(-1)!;
const netinfo = () =>
  jest.requireMock<{ __emit: (s: object) => void }>('@react-native-community/netinfo');
/** Back, as the AppBar, Android or a gesture asks for it. */
const goBack = () => {
  const preventDefault = jest.fn();
  act(() => mockBeforeRemove!({ preventDefault, data: { action: 'GO_BACK' } }));
  return preventDefault;
};

beforeEach(() => {
  mockRequest.mockReset();
  mockPush.mockReset();
  mockBack.mockReset();
  mockDispatch.mockReset();
  mockParams = {};
  mockFocused = true;
  mockActiveRole = 'professional';
  act(() => netinfo().__emit({ isConnected: true, isInternetReachable: true }));
});
afterEach(() => {
  jest.useRealTimers();
});

describe('in sign-up', () => {
  it('is still step 4 of 7, everything is optional, and Skip goes to the first project', async () => {
    serve(EMPTY);
    await show();
    expect(screen.getByLabelText('Step 4 of 7: Qualifications and prices')).toBeTruthy();
    expect(
      screen.getByText('All of this is optional. It helps homeowners know you better.'),
    ).toBeTruthy();
    expect(screen.getByText('No qualifications added yet.')).toBeTruthy();
    expect(screen.getByText('No prices added yet.')).toBeTruthy();
    await press('Skip for now');
    expect(mockPush).toHaveBeenCalledWith('/onboarding/pro/portfolio');
    // The saved step is already P-05; this screen never writes one.
    // The app's own usage events leave on a timer, so on a slow machine they can leave here.
    await act(() => flushEvents());
    const writes = mockRequest.mock.calls.filter(([, o]) => o?.method);
    expect(writes.map(([path]) => path).filter((path) => path !== '/events')).toEqual([]);
  });

  it('adds a qualification and a price, sends whole paise, and continues', async () => {
    serve(EMPTY);
    await show();
    await press('Add a qualification');
    await choose(/^Type/, 'Degree');
    type('Qualification', ' B.Arch ');
    type('College, board or company (optional)', 'CEPT University');
    type('Year (optional)', '2014');
    await press('Add');
    expect(screen.getByText('B.Arch')).toBeTruthy();
    expect(screen.getByText('Degree · CEPT University · 2014 · Not checked by Tatva')).toBeTruthy();
    await press('Add a price');
    await press(/^Price is/);
    // Only what the server says suits this professional's categories.
    expect(screen.getAllByRole('radio').map((r) => r.props.accessibilityLabel as string)).toEqual([
      'Per sq ft',
      'Per day',
    ]);
    fireEvent.press(screen.getByRole('radio', { name: 'Per sq ft' }));
    type('Amount in rupees', '1,20,000');
    type('Up to, in rupees (optional)', '1,50,000.50');
    type('Note (optional)', 'Labour only');
    await press('Add');
    expect(screen.getByText('Rs 1,20,000 to Rs 1,50,000.50 per sq ft')).toBeTruthy();
    expect(puts('rates')).toEqual([]);
    await press('Continue');
    expect(puts('qualifications')).toEqual([
      {
        items: [{ kind: 'degree', title: 'B.Arch', institution: 'CEPT University', year: 2014 }],
      },
    ]);
    expect(puts('rates')).toEqual([
      {
        items: [
          {
            basis: 'per_sqft',
            amount_min_paise: 12_000_000,
            amount_max_paise: 15_000_050,
            note: 'Labour only',
          },
        ],
      },
    ]);
    expect(mockPush).toHaveBeenCalledWith('/onboarding/pro/portfolio');
  });

  it('Skip with something typed asks first', async () => {
    serve(FULL);
    await show();
    await press(/^Edit Lime plaster/);
    await press('Remove');
    await press('Skip for now');
    expect(screen.getByText('Discard your changes?')).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
    await press('Discard');
    expect(mockPush).toHaveBeenCalledWith('/onboarding/pro/portfolio');
    expect(puts('qualifications')).toEqual([]);
  });

  it('a later step is never stopped by this screen underneath it', async () => {
    serve(FULL);
    await show();
    await press(/^Edit Lime plaster/);
    await press('Remove');
    mockFocused = false;
    expect(goBack()).not.toHaveBeenCalled();
    mockFocused = true;
    expect(goBack()).toHaveBeenCalled();
    expect(screen.getByText('Discard your changes?')).toBeTruthy();
    await press('Discard');
    expect(mockDispatch).toHaveBeenCalledWith('GO_BACK');
  });

  it('a failed read can be retried or skipped', async () => {
    serve(EMPTY, { 'GET /professionals/me/extras': () => apiError('INTERNAL', 500) });
    await show();
    expect(screen.getByText("We couldn't load your logo, qualifications and prices")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Skip for now' })).toBeTruthy();
    serve(FULL);
    await press('Try again');
    expect(screen.getByText('B.Arch')).toBeTruthy();
  });
});

describe('editing from the profile and from the preview', () => {
  it.each(['edit', 'preview'])(
    'from=%s: Save goes back, with no step and no Skip',
    async (from) => {
      mockParams = { from };
      serve(FULL);
      await show();
      expect(screen.queryByLabelText(/^Step/)).toBeNull();
      expect(screen.queryByRole('button', { name: 'Skip for now' })).toBeNull();
      await press(/^Edit B\.Arch/);
      expect(screen.getByText(/^Tatva has checked this one\./)).toBeTruthy();
      type('Qualification', 'B.Arch (Hons)');
      await press('Done');
      expect(
        screen.getByText('Degree · CEPT University · 2014 · Not checked by Tatva'),
      ).toBeTruthy();
      await press('Save');
      const items = (puts('qualifications')[0] as { items: { id: string; title: string }[] }).items;
      expect(items.map((q) => [q.id, q.title])).toEqual([
        [id(1), 'B.Arch (Hons)'],
        [id(2), 'Lime plaster workshop'],
      ]);
      expect(puts('rates')).toEqual([]);
      expect(screen.getByText('Saved')).toBeTruthy();
      expect(mockBack).toHaveBeenCalledTimes(1);
      expect(mockPush).not.toHaveBeenCalled();
    },
  );

  it('opening an entry and changing nothing keeps its check and sends nothing', async () => {
    mockParams = { from: 'edit' };
    serve(FULL);
    await show();
    await press(/^Edit B\.Arch/);
    await press('Done');
    expect(screen.getByText('Degree · CEPT University · 2014 · Checked by Tatva')).toBeTruthy();
    await press('Save');
    expect(puts('qualifications')).toEqual([]);
    expect(mockBack).toHaveBeenCalled();
  });

  it('removes a price', async () => {
    mockParams = { from: 'edit' };
    serve(FULL);
    await show();
    await press(/^Edit Rs 1,200 to Rs 1,800 per sq ft, Labour only/);
    await press('Remove');
    expect(screen.getByText('No prices added yet.')).toBeTruthy();
    await press('Save');
    expect(puts('rates')).toEqual([{ items: [] }]);
  });

  it('says what is wrong in the sheet and adds nothing', async () => {
    serve(EMPTY);
    await show();
    await press('Add a price');
    type('Amount in rupees', 'about 500');
    await press('Add');
    expect(screen.getByText('Choose what the price is for.')).toBeTruthy();
    expect(screen.getByText('Enter an amount in rupees, such as 1,200.')).toBeTruthy();
    type('Amount in rupees', '500');
    type('Up to, in rupees (optional)', '300');
    expect(screen.getByText('The higher amount must be more than the first one.')).toBeTruthy();
    await press('Close');
    await press('Add a qualification');
    type('Qualification', 'B');
    type('Year (optional)', '1890');
    await press('Add');
    expect(screen.getByText('Choose a type.')).toBeTruthy();
    expect(screen.getByText('Enter 2 to 120 characters.')).toBeTruthy();
    expect(
      screen.getByText(/^Enter a year from 1950 to \d{4}, or leave this empty\.$/),
    ).toBeTruthy();
  });

  it('stops at 10 qualifications and 8 prices, and says why', async () => {
    serve({
      ...FULL,
      qualifications: Array.from({ length: 10 }, (_, i) => ({
        ...FULL.qualifications[1]!,
        id: id(20 + i),
      })),
      rates: Array.from({ length: 8 }, () => FULL.rates[0]!),
    });
    await show();
    for (const name of ['Add a qualification', 'Add a price'])
      expect(button(name).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByText('You can add up to 10. Remove one to add another.')).toBeTruthy();
    expect(screen.getByText('You can add up to 8. Remove one to add another.')).toBeTruthy();
  });
});

describe('when a save does not go through', () => {
  const removeTraining = async () => {
    await press(/^Edit Lime plaster/);
    await press('Remove');
  };

  it('keeps what was typed, and Try again sends it', async () => {
    mockParams = { from: 'edit' };
    serve(FULL, { 'PUT /professionals/me/qualifications': () => apiError('INTERNAL', 500) });
    await show();
    await removeTraining();
    await press('Save');
    expect(
      screen.getByText("We couldn't save your changes. They're still here. Try again."),
    ).toBeTruthy();
    expect(screen.queryByText('Lime plaster workshop')).toBeNull();
    expect(mockBack).not.toHaveBeenCalled();
    serve(FULL);
    await press('Try again');
    expect(mockBack).toHaveBeenCalled();
    expect(server.qualifications.map((q) => q.title)).toEqual(['B.Arch']);
  });

  it('a price that no longer suits the categories is named on its own row', async () => {
    serve(FULL, {
      'PUT /professionals/me/rates': () =>
        apiError('VALIDATION_FAILED', 400, {
          fields: [{ path: 'items.1.basis', rule: 'basis_not_for_trade' }],
        }),
    });
    await show();
    await press('Add a price');
    await choose(/^Price is/, 'Per day');
    type('Amount in rupees', '900');
    await press('Add');
    await press('Continue');
    expect(
      screen.getByText("This price doesn't suit your categories now. Change it or remove it."),
    ).toBeTruthy();
    expect(screen.getByText('Rs 900 per day')).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('an entry removed on another device is kept here and added again', async () => {
    let first = true;
    serve(FULL, {
      'PUT /professionals/me/qualifications': (o) => {
        if (!first) return { ...FULL, qualifications: [] };
        first = false;
        expect((o!.body as { items: { id?: string }[] }).items[0]!.id).toBe(id(1));
        return apiError('VALIDATION_FAILED', 400, {
          fields: [{ path: 'items.0.id', rule: 'unknown_qualification' }],
        });
      },
    });
    await show();
    await removeTraining();
    await press('Continue');
    expect(screen.getByText(/^Your qualifications were changed on another device\./)).toBeTruthy();
    expect(screen.getByText('B.Arch')).toBeTruthy();
    await press('Continue');
    expect(puts('qualifications')[1]).toEqual({
      items: [{ kind: 'degree', title: 'B.Arch', institution: 'CEPT University', year: 2014 }],
    });
  });

  it('offline: the reason sits above the disabled action while something is unsaved', async () => {
    serve(FULL);
    await show();
    await removeTraining();
    act(() => netinfo().__emit({ isConnected: false, isInternetReachable: false }));
    expect(screen.getByText('Connect to the internet to save.')).toBeTruthy();
    expect(button('Continue').props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('active role is homeowner: the switch card', async () => {
    mockActiveRole = 'homeowner';
    serve(FULL);
    await show();
    expect(screen.getByRole('button', { name: 'Switch to professional' })).toBeTruthy();
    expect(screen.queryByText('Qualifications')).toBeNull();
  });
});

describe('the logo', () => {
  const pick = async () => {
    await press(/^(Choose|Change) logo$/);
    await press('Use photo');
  };

  it('saves itself once it has been checked', async () => {
    serve(EMPTY);
    await show();
    expect(screen.getByLabelText('No logo yet')).toBeTruthy();
    await pick();
    await waitFor(() => expect(puts('logo')).toEqual([{ file_id: FILE_ID }]));
    await flush();
    expect(screen.getByText('Logo saved')).toBeTruthy();
    expect(
      screen.UNSAFE_getAllByType(Image).map((i) => (i.props as { source: unknown }).source),
    ).toContainEqual({ uri: 'https://img.example/new.jpg' });
  });

  it('being checked: says so, sets nothing, and leaving asks; Save keeps the screen', async () => {
    mockParams = { from: 'edit' };
    serve(FULL, {
      [`POST /files/${FILE_ID}/complete`]: () => PENDING,
      [`GET /files/${FILE_ID}/status`]: () => new Promise(() => undefined),
    });
    await show();
    await pick();
    expect(screen.getByText(/Checking photo/)).toBeTruthy();
    expect(
      screen.getByText('Being checked. Your logo is added by itself when the check is done.'),
    ).toBeTruthy();
    expect(puts('logo')).toEqual([]);
    await press('Save');
    expect(mockBack).not.toHaveBeenCalled();
    expect(
      screen.getByText('Your logo is still being checked. Stay here until it is done.'),
    ).toBeTruthy();
    expect(goBack()).toHaveBeenCalled();
    expect(screen.getByText('Your logo upload will stop.')).toBeTruthy();
  });

  it('kept by the server: the owner may leave while staff look at it', async () => {
    mockParams = { from: 'edit' };
    const KEPT =
      'Your logo is being checked. It goes on your profile by itself once it is approved, and you can leave this screen.';
    serve(FULL, {
      [`POST /files/${FILE_ID}/complete`]: () => PENDING,
      [`GET /files/${FILE_ID}/status`]: () => new Promise(() => undefined),
      'PUT /professionals/me/photo-checks/logo': () => checks({ logo: { file_id: FILE_ID } }),
    });
    await show();
    await pick();
    expect(puts('photo-checks/logo')).toEqual([{ file_id: FILE_ID }]);
    expect(screen.getByText(KEPT)).toBeTruthy();
    expect(puts('logo')).toEqual([]);
    expect(goBack()).not.toHaveBeenCalled();
    await press('Save');
    expect(mockBack).toHaveBeenCalled();
  });

  it('a check longer than the phone waits can be asked for again', async () => {
    jest.useFakeTimers();
    let ready = false;
    serve(EMPTY, {
      [`POST /files/${FILE_ID}/complete`]: () => PENDING,
      [`GET /files/${FILE_ID}/status`]: () => PENDING,
      [`DELETE /files/${FILE_ID}`]: () => apiError('FILE_IN_USE', 409),
      'PUT /professionals/me/logo': () =>
        ready
          ? { ...EMPTY, logo: { file_id: FILE_ID, url: 'https://img.example/new.jpg' } }
          : apiError('FILE_NOT_READY', 422, {
              scan_status: 'clean',
              moderation_status: 'pending',
            }),
    });
    await show();
    await pick();
    for (let t = 0; t <= 92_000; t += 2_000) {
      await act(async () => {
        jest.advanceTimersByTime(2_000);
        for (let i = 0; i < 10; i += 1) await Promise.resolve();
      });
    }
    await press('Check again');
    expect(
      screen.getByText('Your logo is still being checked. Check again in a moment.'),
    ).toBeTruthy();
    ready = true;
    await press('Check again');
    expect(screen.getByText('Logo saved')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Change logo' })).toBeTruthy();
  });

  it('held for review: the current logo stays', async () => {
    serve(FULL, {
      [`POST /files/${FILE_ID}/complete`]: () =>
        fileStatus({ moderation_status: 'flagged', ready: false }),
    });
    await show();
    await pick();
    expect(screen.getByText(/Held for review/)).toBeTruthy();
    expect(
      screen.getByText(
        'This logo is held for review by Tatva. Your current logo, if you have one, stays.',
      ),
    ).toBeTruthy();
    expect(puts('logo')).toEqual([]);
  });

  it('a logo the server no longer shows says so; Remove asks first', async () => {
    serve({ ...FULL, logo: { file_id: id(5), url: null } });
    await show();
    expect(
      screen.getByText("Your logo isn't shown right now. Choose another one, or remove it."),
    ).toBeTruthy();
    await press('Remove');
    expect(screen.getByText('Remove your logo?')).toBeTruthy();
    expect(puts('logo')).toEqual([]);
    await press('Remove');
    expect(puts('logo')).toEqual([{ file_id: null }]);
    expect(screen.getByLabelText('No logo yet')).toBeTruthy();
  });
});
