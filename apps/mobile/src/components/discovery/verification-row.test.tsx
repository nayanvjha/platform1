import { render, screen } from '@testing-library/react-native';
import { FACTS } from './copy';
import { VerificationRow } from './VerificationRow';

/** One verified mark on the profile: the row drops its own when HZ-11's badge shows it. */
describe('VerificationRow', () => {
  const row = (mark?: boolean) =>
    render(
      <VerificationRow
        checks={[]}
        verifiedAt="2026-12-01T10:00:00.000Z"
        mark={mark}
        onPress={() => undefined}
      />,
    );

  it('shows the mark on its own, and not beside a badge', () => {
    row();
    expect(screen.getByText('Verified')).toBeTruthy();
    screen.unmount();
    row(false);
    expect(screen.queryByText('Verified')).toBeNull();
    expect(screen.getByRole('button', { name: FACTS.rowLabel })).toBeTruthy();
  });
});
