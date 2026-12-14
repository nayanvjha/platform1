import { useLocalSearchParams } from 'expo-router';
import { ProposalReviewScreen } from '@/components/part-proposals/ProposalReviewScreen';
import { PartProposalGate } from '@/components/part-proposals/PartProposalGate';

/**
 * AHS-P08.4 (D-AHS-13, C20): review one Tatva AI change to a piece and Accept change or Reject it.
 * Opens only while the Tatva AI part switches are on (an old deep link after staff turn them off
 * shows "Not available"). Checked by the founder's phone walks (TestFlight and the low-end
 * Android), never on a simulator.
 */
export default function PartProposalRoute() {
  const { planId = '', proposalId = '' } = useLocalSearchParams<{
    planId: string;
    proposalId: string;
  }>();
  return (
    <PartProposalGate>
      <ProposalReviewScreen planId={planId} proposalId={proposalId} />
    </PartProposalGate>
  );
}
