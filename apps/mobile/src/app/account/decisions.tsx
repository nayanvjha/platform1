import { FeatureGate } from '@/components/NotAvailable';
import { DecisionsScreen } from '@/components/safety/DecisionsScreen';
import { featureOn, useFeatures } from '@/lib/features';

/**
 * PT-10: decisions about the member's own content (`mvx_moderation_appeals`) and the complaints
 * waiting for their answer (`mvx_rights_notice`); the page is there while either is on.
 */
export default function Decisions() {
  const features = useFeatures();
  return (
    <FeatureGate ids={['mvx_moderation_appeals', 'mvx_rights_notice']}>
      <DecisionsScreen
        decisions={featureOn(features, 'mvx_moderation_appeals')}
        rights={featureOn(features, 'mvx_rights_notice')}
      />
    </FeatureGate>
  );
}
