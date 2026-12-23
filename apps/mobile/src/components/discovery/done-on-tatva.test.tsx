import { screen } from '@testing-library/react-native';
import type { PortfolioProof } from '@tatva/contracts';
import { wrap } from '../project-record/testing';
import { DONE_ON_TATVA, DoneOnTatvaBlock, proofFacts } from './DoneOnTatva';

/** HZ-04 "Done on Tatva" on a public project page. Pure parts; no network. */
const proof = (over: Partial<PortfolioProof> = {}): PortfolioProof => ({
  done_on_tatva: true,
  year: 2026,
  area_sqft: 1450,
  budget_band: '5_to_15l',
  scope: ['full_home', 'false_ceiling'],
  ...over,
});

describe('HZ-04 Done on Tatva', () => {
  it('names the year and the job facts', () => {
    wrap(<DoneOnTatvaBlock proof={proof()} />);
    expect(screen.getByText(DONE_ON_TATVA.title)).toBeTruthy();
    expect(screen.getByText('Finished through Tatva in 2026')).toBeTruthy();
    expect(proofFacts(proof())).toEqual([
      '1,450 sq ft',
      '5 to 15 lakh',
      'Full home',
      'False ceiling',
    ]);
  });

  it('shows nothing for a project that did not come from a Tatva job, or with no answer', () => {
    wrap(<DoneOnTatvaBlock proof={proof({ done_on_tatva: false })} />);
    expect(screen.queryByTestId('done-on-tatva')).toBeNull();
    wrap(<DoneOnTatvaBlock proof={null} />);
    expect(screen.queryByTestId('done-on-tatva')).toBeNull();
  });
});
