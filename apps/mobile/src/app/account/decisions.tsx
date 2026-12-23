import { FeatureGate } from '@/components/NotAvailable';
import { DecisionsScreen } from '@/components/safety/DecisionsScreen';

/** PT-10 part 3: decisions about the member's own content, behind `mvx_moderation_appeals`. */
export default function Decisions() {
  return (
    <FeatureGate ids={['mvx_moderation_appeals']}>
      <DecisionsScreen />
    </FeatureGate>
  );
}
