import type { AdminJobReview } from '@tatva/contracts';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/reviews',
  useSearchParams: () => new URLSearchParams(),
}));

const { ToastProvider } = await import('@/components/ui/Toast');
const { reviewColumns, ReviewStatusPill } = await import('./(app)/reviews/columns');
const { ReviewRowActions, DECISION_LINE } = await import('./(app)/reviews/ReviewActions');
const { findNavItem } = await import('@/components/admin/nav');

/** HZ-05 review moderation in the console (SCR-82). TEST FIXTURES only. */
const html = (ui: ReactElement) =>
  renderToStaticMarkup(<ToastProvider>{ui}</ToastProvider>)
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const review = (over: Partial<AdminJobReview> = {}): AdminJobReview => ({
  id: id(1),
  professional_id: id(2),
  project_id: id(3),
  project_title: 'TEST Kitchen in Sector 54',
  rating: 2,
  title: 'TEST late',
  body: 'TEST the work was late by three weeks.',
  status: 'published',
  status_reason: null,
  created_at: '2026-12-10T10:00:00.000Z',
  edits: [],
  dispute: {
    id: id(4),
    reason_code: 'factually_wrong',
    note: 'TEST it was two weeks',
    status: 'open',
    created_at: '2026-12-11T10:00:00.000Z',
  },
  ...over,
});

describe('HZ-05 console reviews', () => {
  it('a disputed review shows why it is here and the dispute note', () => {
    const cols = reviewColumns(null);
    const why = cols.find((c) => c.key === 'why')!;
    const out = html(<>{why.render(review())}</>);
    expect(out).toContain('Disputed: Factually wrong');
    expect(out).toContain('TEST it was two weeks');
    expect(html(<ReviewStatusPill review={review()} />)).toContain('Disputed');
    expect(html(<ReviewStatusPill review={review({ dispute: null, status: 'held' })} />)).toContain(
      'Held',
    );
  });

  it('shows what an edited review said before, and the job record behind a dispute', () => {
    const cols = reviewColumns(null);
    const cell = (key: string, r: AdminJobReview) =>
      html(<>{cols.find((c) => c.key === key)!.render(r)}</>);
    const r = review({
      edits: [
        {
          previous_rating: 5,
          previous_title: null,
          previous_body: 'TEST earlier words about the kitchen.',
          edited_at: '2026-12-12T10:00:00.000Z',
        },
      ],
      job: {
        status: 'closed',
        accepted_at: '2026-10-01T06:30:00.000Z',
        closed_at: '2026-12-01T06:30:00.000Z',
        milestones: [
          {
            title: 'TEST cabinets fitted',
            status: 'confirmed',
            due_date: '2026-11-10',
            confirmed_at: '2026-11-20T06:30:00.000Z',
          },
        ],
      },
    });
    expect(cell('review', r)).toContain('Edited once');
    expect(cell('review', r)).toContain('TEST earlier words about the kitchen.');
    expect(cell('job', r)).toContain('TEST cabinets fitted: Confirmed');
    // An API from before the job record: the title alone.
    expect(cell('job', review())).toContain('TEST Kitchen in Sector 54');
    expect(cell('job', review())).not.toContain('Job record');
  });

  it('offers publish, hold and remove; a removed review cannot be removed again', () => {
    const out = html(<ReviewRowActions review={review()} canAct />);
    for (const l of ['Publish', 'Hold', 'Remove']) expect(out).toContain(`>${l}<`);
    const removed = html(
      <ReviewRowActions review={review({ status: 'removed', dispute: null })} canAct />,
    );
    expect(removed).not.toContain('>Remove<');
    expect(html(<ReviewRowActions review={review()} canAct={false} />)).toContain(
      'Requires Ops role',
    );
    expect(DECISION_LINE.remove).toContain('out of the rating');
  });

  it('is in the console menu for Operations only, as the API allows', () => {
    const item = findNavItem('/reviews');
    expect(item?.roles).toEqual(['ops']);
  });
});
