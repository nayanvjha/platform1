import { FeatureGate } from '@/components/NotAvailable';
import { LooksScreen } from '@/components/ai-workspace/LooksScreen';

/** AI-03: the looks gallery, opened from Ideas. Both switches must be on. */
export default function LooksRoute() {
  return (
    <FeatureGate ids={['ai_workspace']}>
      <FeatureGate ids={['mvx_ai_looks']}>
        <LooksScreen />
      </FeatureGate>
    </FeatureGate>
  );
}
