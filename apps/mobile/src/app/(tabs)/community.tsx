import { CommunityScreen } from '@/components/community/CommunityScreen';
import { FeatureGate } from '@/components/NotAvailable';

/** SMC-16 S-18m, first release: the Community tab (`tatva://community?segment=`), behind V3. */
export default function CommunityTab() {
  return (
    <FeatureGate ids={['smc_nav_v3']}>
      <CommunityScreen />
    </FeatureGate>
  );
}
