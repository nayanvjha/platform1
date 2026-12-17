import {
  forgetJobHeaders,
  jobHeader,
  rememberJobHeader,
  rememberPartialJobHeader,
} from './job-header-cache';

/**
 * 104 V1 and D1. This exists because DEV-10 described the job header wrongly twice in one day, the
 * second time in my own correction of the first. Nothing tested the cache, so both readings of the
 * code went unchallenged. These tests pin the behaviour so the next description has to match.
 *
 * What is pinned: a cold cache means no header at all, the writers are the three job screens, and
 * sign-out forgets everything. What a screen DRAWS from a miss is asserted in the screen tests.
 */

const JOB = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';

type P = Parameters<typeof rememberJobHeader>[0];
const project = (over: Partial<P> = {}): P =>
  ({
    id: JOB,
    title: 'Kitchen and living room',
    my_side: 'homeowner',
    home_project_name: 'Rao residence',
    needs_me: [],
    waiting_count: 2,
    ...over,
  }) as P;

beforeEach(() => forgetJobHeaders());

describe('the job header cache (104)', () => {
  it('a job nobody has loaded has no header, which is the first open of a session', () => {
    // The cold case. A screen reading this gets null and must draw the plain tab word with no
    // subtitle and no tab strip; it must never invent a title.
    expect(jobHeader(JOB)).toBeNull();
  });

  it('keeps the title, counterpart, home project and waiting count from a good read', () => {
    rememberJobHeader(project(), 'Meera Nair');
    expect(jobHeader(JOB)).toEqual({
      title: 'Kitchen and living room',
      counterpart: 'Meera Nair',
      homeProject: 'Rao residence',
      waiting: 2,
    });
  });

  it("withholds the home project from the professional's side, as DEV-04 requires", () => {
    rememberJobHeader(project({ my_side: 'professional' }), 'Meera Nair');
    expect(jobHeader(JOB)?.homeProject).toBeNull();
  });

  it('falls back to the needs list when no waiting count is served', () => {
    const p = project({ needs_me: ['review_estimate'] });
    delete (p as { waiting_count?: number }).waiting_count;
    rememberJobHeader(p, 'Meera Nair');
    expect(jobHeader(JOB)?.waiting).toBe(1);
  });

  it('holds one header per job and does not leak between jobs', () => {
    rememberJobHeader(project(), 'Meera Nair');
    expect(jobHeader(OTHER)).toBeNull();
  });

  it('a partial header carries no count, which is not a count of zero (104 V1)', () => {
    // The project hub's execution shortcut holds a job summary with no waiting count. It may say
    // so, but it must not say "nothing waits on you": undefined and 0 are different claims.
    rememberPartialJobHeader(JOB, 'Kitchen and living room', 'Meera Nair');
    const h = jobHeader(JOB);
    expect(h?.title).toBe('Kitchen and living room');
    expect(h?.counterpart).toBe('Meera Nair');
    expect(h?.waiting).toBeUndefined();
    expect(h?.homeProject).toBeNull();
  });

  it('a partial header never replaces a full one, so the badge is not thrown away', () => {
    rememberJobHeader(project(), 'Meera Nair');
    rememberPartialJobHeader(JOB, 'Kitchen and living room', 'Meera Nair');
    // Still the full header from the real read, count and home project intact.
    expect(jobHeader(JOB)?.waiting).toBe(2);
    expect(jobHeader(JOB)?.homeProject).toBe('Rao residence');
  });

  it('a real read upgrades a partial header', () => {
    rememberPartialJobHeader(JOB, 'Kitchen and living room', 'Meera Nair');
    rememberJobHeader(project(), 'Meera Nair');
    expect(jobHeader(JOB)?.waiting).toBe(2);
  });

  it('forgets everything on sign-out, so a second account reads no job titles', () => {
    rememberJobHeader(project(), 'Meera Nair');
    forgetJobHeaders();
    expect(jobHeader(JOB)).toBeNull();
  });
});
