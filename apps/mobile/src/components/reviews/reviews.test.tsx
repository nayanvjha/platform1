import { act, fireEvent, screen } from '@testing-library/react-native';
import type { JobReview, JobReviewState, ProfessionalReviewPage } from '@tatva/contracts';
import { Share } from 'react-native';
import type * as ApiModule from '@/lib/api';
import type * as ClientModule from '@/lib/api/client';
import { refreshFeatures, resetFeatures } from '@/lib/features';
import { REVIEW_COPY } from '@/lib/reviews';
import { flush, isDisabled, wrap } from '../project-record/testing';
import { JobReviewCard } from './JobReviewCard';
import { ProfileReviews } from './ProfileReviews';
import { StarPicker, Stars } from './ReviewParts';

/**
 * HZ-05: reviews from a real job on the phone. The real API client runs; only `fetch` is replaced
 * and routed to `mockRequest` by path.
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
const REVIEW = '22222222-2222-4222-8222-222222222222';
const NOW = '2026-12-18T10:00:00.000Z';

const review = (over: Partial<JobReview> = {}): JobReview => ({
  id: REVIEW,
  rating: 5,
  title: null,
  body: 'Neat work, on time, and the site was left clean.',
  answers: { on_time: true },
  author_label: 'R.',
  city: 'Indiranagar',
  verified_job: true,
  created_at: NOW,
  edited_at: null,
  reply: null,
  status: 'published',
  can_edit: true,
  can_reply: false,
  can_dispute: false,
  dispute: null,
  ...over,
});

function routes(
  opts: {
    on?: boolean;
    state?: JobReviewState;
    page?: ProfessionalReviewPage;
    refuseWrite?: Error;
  } = {},
) {
  const { on = true } = opts;
  mockRequest.mockImplementation((path, o) => {
    if (path === '/app/features')
      return Promise.resolve({ flags: { mvx_reviews: { state: on ? 'on' : 'off', missing: [] } } });
    if (path === `/projects/${JOB}/review`) {
      if (o.method === 'POST' && opts.refuseWrite) return Promise.reject(opts.refuseWrite);
      return Promise.resolve(o.method === 'POST' ? review() : opts.state);
    }
    if (path === `/projects/${JOB}/review-request`)
      return Promise.resolve({ token: 'tok_abcdefghijklmnopqrstuvwxyz', expires_at: NOW });
    if (path === `/reviews/${REVIEW}/reply`)
      return Promise.resolve(
        review({ reply: { body: 'Thank you.', replied_at: NOW }, can_reply: false }),
      );
    if (path.startsWith('/professionals/kavya/reviews')) return Promise.resolve(opts.page);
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
  jest.restoreAllMocks();
});

describe('HZ-05 the job review card', () => {
  it('lets the job homeowner write a review with stars, words and ticks', async () => {
    routes({ state: { role: 'homeowner', eligible: true, review: null } });
    await features();
    wrap(<JobReviewCard projectId={JOB} jobTitle="Kitchen" offline={false} />);
    await flush();
    expect(isDisabled(screen.getByTestId('review-send'))).toBe(true);
    fireEvent.press(screen.getByTestId('star-4'));
    expect(screen.getByText('4 of 5, Very good')).toBeTruthy();
    fireEvent.changeText(
      screen.getByTestId('review-body'),
      'Neat work, on time, and the site was left clean.',
    );
    fireEvent.press(screen.getByText('On time'));
    fireEvent.press(screen.getByTestId('review-send'));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(`/projects/${JOB}/review`, {
      method: 'POST',
      body: {
        rating: 4,
        body: 'Neat work, on time, and the site was left clean.',
        answers: { on_time: true },
      },
    });
    expect(screen.getByText(REVIEW_COPY.yours)).toBeTruthy();
    expect(screen.getByTestId('review-edit')).toBeTruthy();
  });

  it('shows why a review with private details is refused and keeps what was typed (HZ-05)', async () => {
    routes({
      state: { role: 'homeowner', eligible: true, review: null },
      refuseWrite: httpError(422, 'BLOCKED_TEXT'),
    });
    await features();
    wrap(<JobReviewCard projectId={JOB} jobTitle="Kitchen" offline={false} />);
    await flush();
    const typed = 'Call Asha on 98765 43210 for the same neat work.';
    fireEvent.press(screen.getByTestId('star-4'));
    fireEvent.changeText(screen.getByTestId('review-body'), typed);
    fireEvent.press(screen.getByText('On time'));
    fireEvent.press(screen.getByTestId('review-send'));
    await flush();
    expect(screen.getByText(REVIEW_COPY.blockedText)).toBeTruthy();
    expect(screen.getByDisplayValue(typed)).toBeTruthy();
    expect(screen.getByText('4 of 5, Very good')).toBeTruthy();
    // Sending again carries the same words, stars and ticks: nothing was reset.
    fireEvent.press(screen.getByTestId('review-send'));
    await flush();
    const posts = mockRequest.mock.calls.filter(([, o]) => o.method === 'POST');
    expect(posts).toHaveLength(2);
    expect(posts[1]).toEqual(posts[0]);
  });

  it('says when a job cannot be reviewed yet', async () => {
    routes({ state: { role: 'homeowner', eligible: false, review: null } });
    await features();
    wrap(<JobReviewCard projectId={JOB} jobTitle="Kitchen" offline={false} />);
    await flush();
    expect(screen.getByText(REVIEW_COPY.notEligible)).toBeTruthy();
  });

  it('keeps the words offline and disables Send with the reason', async () => {
    routes({ state: { role: 'homeowner', eligible: true, review: null } });
    await features();
    wrap(<JobReviewCard projectId={JOB} jobTitle="Kitchen" offline />);
    await flush();
    fireEvent.press(screen.getByTestId('star-5'));
    fireEvent.changeText(
      screen.getByTestId('review-body'),
      'Neat work, on time, and the site was left clean.',
    );
    expect(isDisabled(screen.getByTestId('review-send'))).toBe(true);
    expect(screen.getByText(REVIEW_COPY.offline)).toBeTruthy();
  });

  it('lets the professional ask by a share link and reply once', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    routes({ state: { role: 'professional', eligible: true, review: null } });
    await features();
    wrap(
      <JobReviewCard
        projectId={JOB}
        jobTitle="Kitchen"
        proName="Kavya Interiors"
        offline={false}
      />,
    );
    await flush();
    fireEvent.press(screen.getByTestId('review-ask'));
    await flush();
    const sent = share.mock.calls[0]?.[0] as { message?: string } | undefined;
    expect(sent?.message).toContain('tatva://review/tok_abcdefghijklmnopqrstuvwxyz');
  });

  it('posts a reply under the review', async () => {
    routes({
      state: {
        role: 'professional',
        eligible: true,
        review: review({ can_reply: true, can_edit: false }),
      },
    });
    await features();
    wrap(<JobReviewCard projectId={JOB} jobTitle="Kitchen" offline={false} />);
    await flush();
    expect(screen.getByText(REVIEW_COPY.fromClient)).toBeTruthy();
    expect(screen.queryByText(REVIEW_COPY.askTitle)).toBeNull();
    fireEvent.changeText(screen.getByTestId('review-reply'), 'Thank you.');
    fireEvent.press(screen.getByTestId('review-reply-send'));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(`/reviews/${REVIEW}/reply`, {
      method: 'POST',
      body: { body: 'Thank you.' },
    });
    expect(screen.getByText('Thank you.')).toBeTruthy();
  });

  it('draws nothing while the switch is off', async () => {
    routes({ on: false });
    await features();
    wrap(<JobReviewCard projectId={JOB} jobTitle="Kitchen" offline={false} />);
    await flush();
    expect(screen.queryByTestId('job-review-card')).toBeNull();
    expect(mockRequest).not.toHaveBeenCalledWith(`/projects/${JOB}/review`, expect.anything());
  });
});

/** The public shape: no job-only fields (status, can_*, dispute). */
const publicReview = () => {
  const { status, can_edit, can_reply, can_dispute, dispute, ...pub } = review();
  void [status, can_edit, can_reply, can_dispute, dispute];
  return pub;
};

const summary = (n: number, avg: number | null) => ({
  review_count: n,
  rating_avg: avg,
  distribution: { '1': 0, '2': 0, '3': 0, '4': n > 2 ? 2 : 0, '5': n > 2 ? 1 : n },
  answer_counts: { on_time: 1, on_budget: 0, clean_site: 0 },
});

describe('HZ-05 reviews on the profile', () => {
  it('says "New on Tatva" with the count below 3 reviews (no number)', async () => {
    routes({ page: { summary: summary(2, null), data: [publicReview()], next_cursor: null } });
    await features();
    wrap(<ProfileReviews slug="kavya" />);
    await flush();
    expect(screen.getByText('New on Tatva · 2 reviews')).toBeTruthy();
    expect(screen.queryByText(/\(2 reviews\)/)).toBeNull();
    expect(screen.getByLabelText('5 of 5, Excellent')).toBeTruthy();
  });

  it('shows the rating with the count from 3 reviews, and bars with text counts', async () => {
    routes({ page: { summary: summary(3, 4.3), data: [publicReview()], next_cursor: null } });
    await features();
    wrap(<ProfileReviews slug="kavya" />);
    await flush();
    expect(screen.getByText('4.3 (3 reviews)')).toBeTruthy();
    expect(screen.getByLabelText('4 stars, 2')).toBeTruthy();
  });

  it('shows the tick answers only as counts, never on one review (HZ-05 FR-2)', async () => {
    const counted = {
      ...summary(3, 4.3),
      answer_counts: { on_time: 3, on_budget: 2, clean_site: 0 },
    };
    routes({ page: { summary: counted, data: [publicReview()], next_cursor: null } });
    await features();
    wrap(<ProfileReviews slug="kavya" />);
    await flush();
    expect(screen.getByText('On time: 3 · Kept to budget: 2')).toBeTruthy();
    // The one review shown ticked "On time"; it is not said beside that homeowner's words.
    expect(screen.queryByText('On time')).toBeNull();
    expect(screen.queryByText(/Clean site/)).toBeNull();
  });
});

describe('HZ-05 stars have a spoken label in all 5 states (HZ-05 AC-9)', () => {
  it.each([
    [1, '1 of 5, Poor'],
    [2, '2 of 5, Fair'],
    [3, '3 of 5, Good'],
    [4, '4 of 5, Very good'],
    [5, '5 of 5, Excellent'],
  ])('%i stars: shown stars and the picker both say "%s"', (value, label) => {
    const shown = wrap(<Stars value={value} />);
    expect(screen.getByLabelText(label)).toBeTruthy();
    shown.unmount();
    wrap(<StarPicker value={value} onChange={() => undefined} />);
    // The pressable star carries the words, and is the checked one.
    expect(screen.getByTestId(`star-${value}`).props.accessibilityLabel).toBe(label);
    expect(screen.getByTestId(`star-${value}`).props.accessibilityState).toMatchObject({
      checked: true,
    });
  });
});

describe('HZ-05 report a review', () => {
  it('offers Report this review only when the host passes a handler, and hands it the review', async () => {
    routes({ page: { summary: summary(3, 4.3), data: [publicReview()], next_cursor: null } });
    await features();
    const onReport = jest.fn();
    const { unmount } = wrap(<ProfileReviews slug="kavya" />);
    await flush();
    expect(screen.queryByText(REVIEW_COPY.report)).toBeNull();
    unmount();
    wrap(<ProfileReviews slug="kavya" onReport={onReport} />);
    await flush();
    fireEvent.press(screen.getByText(REVIEW_COPY.report));
    expect(onReport).toHaveBeenCalledWith(expect.objectContaining({ id: publicReview().id }));
  });
});
