import type { TrustBadge } from '@tatva/contracts';
import { fireEvent, screen } from '@testing-library/react-native';
import { Modal } from 'react-native';
import { wrap } from '../canvas/test-utils';
import { FACTS } from './copy';
import { FactsSheet } from './FactsSheet';
import { ProfileBadges } from './TrustBadges';
import { VerificationRow } from './VerificationRow';

const badge = (code: string, label: string) =>
  ({
    code,
    label,
    meaning: 'TEST meaning',
    basis: [],
    granted_at: '2026-12-23T03:30:00.000Z',
  }) as unknown as TrustBadge;
const none = () => undefined;

/** One verified mark on the profile: the row has it, so HZ-11's badges leave it out. */
it('the verified mark is said once, and the other badges stay', () => {
  wrap(
    <>
      <VerificationRow checks={[]} verifiedAt="2026-12-01T10:00:00.000Z" onPress={none} />
      <ProfileBadges
        badges={[badge('verified', 'Verified by Tatva'), badge('jobs_on_tatva', 'Jobs on Tatva')]}
      />
    </>,
  );
  expect(screen.getByText('Verified')).toBeTruthy();
  expect(screen.queryByText('Verified by Tatva')).toBeNull();
  fireEvent.press(screen.getByText('Jobs on Tatva'));
  expect(screen.getByText('TEST meaning')).toBeTruthy();
});

it('with no checks to list, the sheet never says "these"', () => {
  wrap(
    <FactsSheet
      visible
      onClose={none}
      firstName="Deepak"
      checks={[]}
      verifiedAt="2026-12-01T10:00:00.000Z"
      verifiedMonth="Dec 2026"
      onOrdering={none}
      onHowItWorks={none}
    />,
  );
  expect(screen.getByText("Tatva verified Deepak's profile in Dec 2026.")).toBeTruthy();
  expect(screen.queryByText(FACTS.intro('Deepak', 'Dec 2026'))).toBeNull();
});

/** Android's own sheet slide starts late; the quick one draws in the first frames. */
it('opens with the quick slide, not the system one', () => {
  wrap(
    <FactsSheet
      visible
      onClose={none}
      firstName="Deepak"
      checks={[]}
      verifiedAt="2026-12-01T10:00:00.000Z"
      verifiedMonth="Dec 2026"
      onOrdering={none}
      onHowItWorks={none}
    />,
  );
  expect(screen.UNSAFE_getByType(Modal).props).toMatchObject({ animationType: 'none' });
});
