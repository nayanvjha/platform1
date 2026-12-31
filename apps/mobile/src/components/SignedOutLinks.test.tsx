import { render } from '@testing-library/react-native';
import { isReturnPath, signInFlow } from '@/lib/sign-in-flow';
import { SignedOutLinks } from './SignedOutLinks';

const mockReplace = jest.fn<void, unknown[]>();
let mockSegments: string[] = [];
let mockPath = '/';
jest.mock('expo-router', () => ({
  router: { replace: (...a: unknown[]) => mockReplace(...a) },
  useSegments: () => mockSegments,
  usePathname: () => mockPath,
}));
const JOB = '2fdd0548-fe41-4f87-999d-0974dd385d57';
let mockKind = 'signed_out';
let mockUnreached = false;
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ state: { kind: mockKind, unreached: mockUnreached } }),
}));

const at = (segments: string[], path: string, kind = 'signed_out') => {
  mockSegments = segments;
  mockPath = path;
  mockKind = kind;
  render(<SignedOutLinks />);
};

describe('a link opened while signed out', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    signInFlow.reset();
    mockUnreached = false;
  });

  it("goes to sign-in and comes back to the member's page", () => {
    at(['record', '[id]'], `/record/${JOB}/handover`);
    expect(mockReplace).toHaveBeenCalledWith('/sign-in');
    expect(signInFlow.takeReturn()).toBe(`/record/${JOB}/handover`);
  });

  it('returns only to whole, known pages', () => {
    for (const p of ['notifications', 'approvals', 'home-projects', `home-projects/${JOB}`])
      expect(isReturnPath(`/${p}`)).toBe(true);
    // INT-03 FR-8: a guest who pressed "Tell us what you need" comes back to the same look.
    for (const p of ['image', 'style', 'design'])
      expect(isReturnPath(`/discover/look?${p}=${JOB}`)).toBe(true);
    expect(isReturnPath(`/discover/look?image=${JOB}&next=/x`)).toBe(false);
    for (const p of ['', '/milestones', `/issues/${JOB}`, '/estimate/2'])
      expect(isReturnPath(`/record/${JOB}${p}`)).toBe(true);
    for (const p of [`/record/${JOB}/edit`, '/record/x', `/record/${JOB}/../../x`, '/record'])
      expect(isReturnPath(p)).toBe(false);
  });

  it('stays on the page when the kept session could not be checked', () => {
    mockUnreached = true;
    at(['record', '[id]'], `/record/${JOB}`);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('leaves pages a guest may browse, and a signed-in member, alone', () => {
    at(['professionals', '[slug]'], '/professionals/meera');
    at(['(tabs)', 'discover'], '/discover');
    at(['record', '[id]'], '/record/j1', 'signed_in');
    at(['record', '[id]'], '/record/j1', 'loading');
    expect(mockReplace).not.toHaveBeenCalled();
  });
});
