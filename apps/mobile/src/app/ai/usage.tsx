import { AiUsageScreen } from '@/components/ai/AiUsageScreen';
import { FeatureGate } from '@/components/NotAvailable';

/** AI-10 (SCR-37): the member's allowance and recent runs, behind `mvx_ai_allowance`. */
export default function AiUsageRoute() {
  return (
    <FeatureGate ids={['mvx_ai_allowance']}>
      <AiUsageScreen />
    </FeatureGate>
  );
}
