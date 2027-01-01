import type { ProfessionalPage, ProfessionalReviewPage, PublicReview } from '@tatva/contracts';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  BandsSection,
  ClaimsSection,
  HeaderFacts,
  ratingLine,
  ReportAndHelp,
  ReviewsSection,
} from '@/components/public/ProfilePageV2';
import { SAMPLE_PROFILE } from '@/components/public/samples';
import { jsonLdProblems, profileGraph } from '@/lib/seo';

/** HZ-07: the profile page v2 sections on the web, rendered on the server as the page is. */
const html = (ui: ReactElement) => renderToStaticMarkup(ui);
const PAGE: ProfessionalPage = {
  budget_bands: ['5_to_15l', '15_to_40l'],
  languages: ['en', 'hi'],
  styles: [{ slug: 'warm-modern', name: 'Warm modern' }],
  pincodes: ['110001'],
  travel_limit_km: 10,
  remote_ok: true,
};
const review = (i: number, rating: 1 | 2 | 3 | 4 | 5 = 5): PublicReview => ({
  id: `00000000-0000-4000-8000-00000000000${i}`,
  rating,
  title: `TEST title ${i}`,
  body: `TEST body for review ${i}, long enough to pass.`,
  answers: { on_time: true, clean_site: false },
  author_label: 'R.',
  city: 'Sector 54',
  verified_job: true,
  created_at: '2026-12-01T10:00:00.000Z',
  edited_at: null,
  reply: i === 1 ? { body: 'TEST thank you', replied_at: '2026-12-02T10:00:00.000Z' } : null,
});
const reviewsOf = (n: number, avg: number | null): ProfessionalReviewPage => ({
  summary: {
    review_count: n,
    rating_avg: avg,
    distribution: { '1': 0, '2': 0, '3': 0, '4': 0, '5': n },
    answer_counts: { on_time: n, on_budget: 0, clean_site: 0 },
  },
  data: Array.from({ length: Math.min(n, 5) }, (_, i) => review(i + 1)),
  next_cursor: null,
});

describe('HZ-07 header facts (FR-2)', () => {
  it('shows the rating with its count and the self-declared price band', () => {
    const out = html(<HeaderFacts summary={reviewsOf(4, 4.5).summary} page={PAGE} />);
    expect(out).toContain('4.5 of 5 (4 reviews)');
    expect(out).toContain('Projects of 5 to 40 lakh rupees');
    expect(out).toContain('Self-declared by the professional');
  });

  it('shows the measured reply time, and nothing when the server measured none (FR-2)', () => {
    const summary = reviewsOf(4, 4.5).summary;
    const out = html(<HeaderFacts summary={summary} page={PAGE} firstReplyMedianS={3 * 3600} />);
    expect(out).toContain('Usually replies in 3 hours');
    expect(html(<HeaderFacts summary={null} page={null} firstReplyMedianS={7200} />)).toContain(
      'Usually replies in 2 hours',
    );
    expect(html(<HeaderFacts summary={summary} page={PAGE} />)).not.toContain('Usually replies');
  });

  it('below 3 reviews says "New on Tatva" with the count, never an average', () => {
    expect(ratingLine(reviewsOf(2, null).summary)).toBe('New on Tatva · 2 reviews');
    expect(html(<HeaderFacts summary={null} page={null} />)).toBe('');
  });
});

describe('HZ-07 sections', () => {
  it('budget and languages: chips with words, hidden when empty', () => {
    const out = html(<BandsSection page={PAGE} />);
    for (const t of ['5 to 15 lakh rupees', 'Hindi', 'Warm modern', 'Video consultation available'])
      expect(out).toContain(t);
    expect(out).toContain('Self-declared by the professional');
    const empty: ProfessionalPage = {
      ...PAGE,
      budget_bands: [],
      languages: [],
      styles: [],
      pincodes: [],
      travel_limit_km: null,
      remote_ok: false,
    };
    expect(html(<BandsSection page={empty} />)).toBe('');
    expect(html(<BandsSection page={null} />)).toBe('');
  });

  it('reviews: summary, bars with counts, first 3, then See all with the rest', () => {
    const out = html(<ReviewsSection reviews={reviewsOf(5, 5)} />);
    expect(out).toContain('5.0 of 5 (5 reviews)');
    expect(out).toContain('5 stars');
    expect(out.indexOf('TEST title 3')).toBeLessThan(out.indexOf('See all 5 reviews'));
    expect(out.indexOf('See all 5 reviews')).toBeLessThan(out.indexOf('TEST title 4'));
    expect(out).toContain('Verified job');
    expect(out).toContain('TEST thank you');
    expect(html(<ReviewsSection reviews={null} />)).toBe('');
  });

  it('draws a four star review with one outline star, and says "1 star"', () => {
    const page = reviewsOf(1, null);
    const out = html(<ReviewsSection reviews={{ ...page, data: [review(1, 4)] }} />);
    expect(out).toContain('>★★★★<');
    expect(out).toMatch(/>☆</);
    expect(out).toContain('>1 star<');
  });

  it('the tick answers show only as counts, never on one review (HZ-05 FR-2)', () => {
    const page = reviewsOf(5, 5);
    page.summary.answer_counts = { on_time: 4, on_budget: 2, clean_site: 0 };
    const out = html(<ReviewsSection reviews={page} />);
    expect(out).toContain('What homeowners ticked');
    expect(out).toMatch(/On time: 4<\//);
    expect(out).toMatch(/Kept to budget: 2<\//);
    expect(out).not.toContain('Clean site');
    expect(out.match(/On time/g)).toHaveLength(1);
    page.summary.answer_counts = { on_time: 0, on_budget: 0, clean_site: 0 };
    expect(html(<ReviewsSection reviews={page} />)).not.toMatch(/On time|What homeowners ticked/);
  });

  it('report and help is the last section, one link each', () => {
    const out = html(<ReportAndHelp appHref="tatva://professionals/x" />);
    expect(out).toContain('href="tatva://professionals/x"');
    expect(out).toContain('href="/help"');
    expect(out).not.toContain('Report or block');
  });

  it('a signed-in member reports the person and each review on the page (PT-10)', () => {
    const out = html(
      <ReportAndHelp appHref="tatva://professionals/x" person={{ id: 'p1', name: 'TEST Asha' }} />,
    );
    expect(out).not.toContain('href="tatva://professionals/x"');
    expect(out).toContain('Report or block');
    expect(html(<ReviewsSection reviews={reviewsOf(5, 5)} />)).not.toContain('Report this review');
    expect(
      html(<ReviewsSection reviews={reviewsOf(5, 5)} canReport />).match(/Report this review/g),
    ).toHaveLength(5);
  });
});

describe('HZ-07 structured data (FR-6 against D-P8-43)', () => {
  it('stays inside the allow-list: no aggregateRating until the founder decides', () => {
    const g = profileGraph('https://app.tatva.example', SAMPLE_PROFILE);
    expect(jsonLdProblems(g)).toEqual([]);
    expect(JSON.stringify(g)).not.toContain('aggregateRating');
  });

  // AC-4: the two cases below three reviews, each with the rating data beside the profile.
  it.each([
    ['no reviews', 0, null],
    ['two reviews', 2, null],
  ])('with %s the data validates and carries no rating', (_name, count, avg) => {
    const summary = reviewsOf(count, avg).summary;
    const g = profileGraph('https://app.tatva.example', {
      ...SAMPLE_PROFILE,
      review_summary: summary,
    } as typeof SAMPLE_PROFILE);
    expect(jsonLdProblems(g)).toEqual([]);
    expect(JSON.stringify(g)).not.toMatch(/aggregateRating|ratingValue|reviewCount/);
    expect(ratingLine(summary)).toBe(`New on Tatva · ${count} reviews`);
  });
});

describe('HZ-07 Checked by Tatva claims (HZ-03 seam)', () => {
  it('names the check day for verified claims and labels declared ones', () => {
    const out = html(
      <ClaimsSection
        claims={{
          verified: [
            {
              kind: 'coa',
              label: 'Council of Architecture registration',
              decided_on: '2026-08-12T05:00:00.000Z',
            },
          ],
          self_declared: [
            { kind: 'experience_years', label: '8 years of experience', decided_on: null },
          ],
        }}
      />,
    );
    expect(out).toContain('Checked by Tatva staff on Wed 12 Aug 2026');
    expect(out).toContain('8 years of experience');
    expect(out).toContain('Self-declared by the professional');
  });
  it('never puts declared claims under a checked heading', () => {
    const out = html(
      <ClaimsSection
        claims={{
          verified: [],
          self_declared: [{ kind: 'gstin', label: 'GST registration', decided_on: null }],
        }}
      />,
    );
    expect(out).toContain('Self-declared details');
    expect(out).not.toMatch(/Checked|Verified/);
  });
  it('draws nothing when empty or unread', () => {
    expect(html(<ClaimsSection claims={null} />)).toBe('');
    expect(html(<ClaimsSection claims={{ verified: [], self_declared: [] }} />)).toBe('');
  });
});
