import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DirectoryCard } from './DirectoryCard';

type Card = ComponentProps<typeof DirectoryCard>['card'];
const card = (over: Partial<Card> = {}): Card => ({
  display_name: 'TEST Asha Rao',
  primary_category: {
    id: '00000000-0000-4000-8000-000000000001',
    slug: 'carpenters',
    name: 'Carpenters',
  },
  localities: [],
  cover: null,
  is_sample: false,
  ...over,
});
const html = (over?: Partial<Card>) =>
  renderToStaticMarkup(<DirectoryCard card={card(over)} href="/professionals/asha" />);

describe('the directory card', () => {
  it('each badge opens what it means, beside the link to the profile and not in it (HZ-11 FR-3)', () => {
    const out = renderToStaticMarkup(
      <DirectoryCard
        card={card()}
        href="/professionals/asha"
        badges={[
          {
            code: 'coa_checked',
            label: 'COA registration checked',
            meaning: 'TEST meaning',
            basis: [{ label: 'COA registration', value: 'Checked' }],
            granted_at: '2026-12-12T03:30:00.000Z',
          },
        ]}
      />,
    );
    const link = out.slice(0, out.indexOf('</a>'));
    expect(link).not.toContain('COA registration checked');
    const badge = out.slice(out.indexOf('</a>'));
    expect(badge).toContain('Badges from Tatva for TEST Asha Rao');
    expect(badge).toMatch(/<summary[^>]*>COA registration checked<\/summary>/);
    for (const words of ['TEST meaning', 'Checked', 'Given by Tatva on 12 Dec 2026'])
      expect(badge).toContain(words);
    expect(html()).not.toContain('Badges from Tatva');
  });

  it('says how soon they usually reply, only when it was measured (HZ-06 FR-5)', () => {
    expect(html({ first_reply_median_s: 3 * 3600 })).toContain('Usually replies in 3 hours');
    expect(html({ first_reply_median_s: null })).not.toContain('Usually replies');
    expect(html()).not.toContain('Usually replies');
  });

  it('shows "4.6 (12 reviews)" from 3 reviews and "New on Tatva" below (HZ-05 FR-6)', () => {
    expect(html({ rating_avg: 4.6, review_count: 12 })).toContain('4.6 (12 reviews)');
    const few = html({ rating_avg: null, review_count: 2 });
    expect(few).toContain('New on Tatva');
    expect(few).not.toContain('reviews)');
    expect(html({ rating_avg: null, review_count: null })).not.toContain('New on Tatva');
  });
});
