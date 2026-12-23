import { fireEvent, screen } from '@testing-library/react-native';
import { PROFILE_PAGE_SECTIONS, type ProfessionalPage } from '@tatva/contracts';
import { PROFILE_V2, priceBandText } from '@/lib/profile-page';
import { wrap } from '../project-record/testing';
import { ProfileClaims } from './ProfileClaims';
import { ProfilePageFacts, ReportAndHelp } from './ProfilePageFacts';

/** HZ-07: the profile page v2 parts on the phone. Pure parts only; no network. */
const page = (over: Partial<ProfessionalPage> = {}): ProfessionalPage => ({
  budget_bands: ['5_to_15l', '15_to_40l'],
  languages: ['en', 'hi'],
  styles: [{ slug: 'warm-modern', name: 'Warm modern' }],
  pincodes: ['110001', '560038'],
  travel_limit_km: 25,
  remote_ok: true,
  ...over,
});

describe('HZ-07 price band (FR-2)', () => {
  it('reads touching bands as one range and never hides a gap', () => {
    expect(priceBandText(['5_to_15l', '15_to_40l'])).toBe('Projects of 5 to 40 lakh rupees');
    expect(priceBandText(['under_5l'])).toBe('Projects up to 5 lakh rupees');
    expect(priceBandText(['40l_plus', '15_to_40l'])).toBe('Projects above 15 lakh rupees');
    expect(priceBandText(['under_5l', '5_to_15l', '15_to_40l', '40l_plus'])).toBe(
      'Projects of any size',
    );
    expect(priceBandText(['under_5l', '15_to_40l'])).toBe(
      'Up to 5 lakh rupees, 15 to 40 lakh rupees',
    );
    expect(priceBandText([])).toBeNull();
  });

  it('keeps the one section order the web uses (FR-1)', () => {
    expect(PROFILE_PAGE_SECTIONS.indexOf('rates')).toBeLessThan(
      PROFILE_PAGE_SECTIONS.indexOf('projects'),
    );
    expect(PROFILE_PAGE_SECTIONS.indexOf('projects')).toBeLessThan(
      PROFILE_PAGE_SECTIONS.indexOf('reviews'),
    );
    expect(PROFILE_PAGE_SECTIONS.at(-1)).toBe('report_and_help');
  });
});

describe('HZ-07 budget and languages section', () => {
  it('shows the self-declared facts with their label', () => {
    wrap(<ProfilePageFacts page={page()} failed={false} onRetry={() => undefined} />);
    expect(screen.getByText(PROFILE_V2.bandsTitle)).toBeTruthy();
    expect(screen.getByText('5 to 15 lakh rupees')).toBeTruthy();
    expect(screen.getByText('Hindi')).toBeTruthy();
    expect(screen.getByText('Warm modern')).toBeTruthy();
    expect(screen.getByText(PROFILE_V2.remote)).toBeTruthy();
    expect(screen.getByText('Travels up to 25 km')).toBeTruthy();
    expect(screen.getByText('Also covers 2 pincodes')).toBeTruthy();
    expect(screen.getByText(PROFILE_V2.selfDeclared)).toBeTruthy();
  });

  it('is hidden when there is nothing to show, never "No data"', () => {
    wrap(
      <ProfilePageFacts
        page={page({
          budget_bands: [],
          languages: [],
          styles: [],
          pincodes: [],
          travel_limit_km: null,
          remote_ok: false,
        })}
        failed={false}
        onRetry={() => undefined}
      />,
    );
    expect(screen.queryByTestId('profile-page-facts')).toBeNull();
    expect(screen.queryByText(/no data/i)).toBeNull();
  });

  it('a failed read shows its own retry, and loading shows nothing', () => {
    const retry = jest.fn();
    const { unmount } = wrap(<ProfilePageFacts page={null} failed onRetry={retry} />);
    fireEvent.press(screen.getByText('Try again'));
    expect(retry).toHaveBeenCalled();
    unmount();
    wrap(<ProfilePageFacts page={null} failed={false} onRetry={retry} />);
    expect(screen.queryByText(PROFILE_V2.factsFailed)).toBeNull();
  });

  it('report and help: report is left out on the owner view', () => {
    const report = jest.fn();
    const { unmount } = wrap(<ReportAndHelp onReport={report} onHelp={() => undefined} />);
    fireEvent.press(screen.getByText(PROFILE_V2.report));
    expect(report).toHaveBeenCalled();
    unmount();
    wrap(<ReportAndHelp onHelp={() => undefined} />);
    expect(screen.queryByText(PROFILE_V2.report)).toBeNull();
    expect(screen.getByText(PROFILE_V2.help)).toBeTruthy();
  });
});

describe('HZ-07 Checked by Tatva (HZ-03 claims seam)', () => {
  it('names the day staff checked a verified claim and labels the declared ones', () => {
    wrap(
      <ProfileClaims
        claims={{
          verified: [
            {
              kind: 'coa',
              label: 'Council of Architecture registration',
              decided_on: '2026-12-05T20:00:00.000Z',
            },
          ],
          self_declared: [
            { kind: 'experience_years', label: '8 years of experience', decided_on: null },
          ],
        }}
      />,
    );
    expect(screen.getByText(PROFILE_V2.checkedTitle)).toBeTruthy();
    expect(screen.getByText('Council of Architecture registration')).toBeTruthy();
    expect(screen.getByText('Checked by Tatva staff on 6 Dec 2026')).toBeTruthy();
    expect(screen.getByText('8 years of experience')).toBeTruthy();
    expect(screen.getByText('Self-declared by the professional')).toBeTruthy();
  });

  it('never puts declared claims under a checked heading', () => {
    wrap(
      <ProfileClaims
        claims={{
          verified: [],
          self_declared: [{ kind: 'gstin', label: 'GST registration', decided_on: null }],
        }}
      />,
    );
    expect(screen.getByText('Self-declared details')).toBeTruthy();
    expect(screen.queryByText(PROFILE_V2.checkedTitle)).toBeNull();
  });

  it('is hidden when there is nothing to show or it did not load', () => {
    wrap(<ProfileClaims claims={{ verified: [], self_declared: [] }} />);
    expect(screen.queryByTestId('profile-claims')).toBeNull();
    wrap(<ProfileClaims claims={null} />);
    expect(screen.queryByTestId('profile-claims')).toBeNull();
  });
});
