import type { PortfolioProof } from '@tatva/contracts';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DoneOnTatva } from './DoneOnTatva';

/** HZ-04 "Done on Tatva" on the web project page. */
const proof = (over: Partial<PortfolioProof> = {}): PortfolioProof => ({
  done_on_tatva: true,
  year: 2026,
  area_sqft: 1450,
  budget_band: '5_to_15l',
  scope: ['full_home'],
  ...over,
});

describe('HZ-04 Done on Tatva (web)', () => {
  it('names the year and the job facts', () => {
    const out = renderToStaticMarkup(<DoneOnTatva proof={proof()} />);
    expect(out).toContain('Done on Tatva');
    expect(out).toContain('Finished through Tatva in 2026');
    expect(out).toContain('1,450 sq ft · 5 to 15 lakh · Full home');
  });

  it('renders nothing unless the project came from a Tatva job', () => {
    expect(renderToStaticMarkup(<DoneOnTatva proof={proof({ done_on_tatva: false })} />)).toBe('');
    expect(renderToStaticMarkup(<DoneOnTatva proof={null} />)).toBe('');
  });
});
