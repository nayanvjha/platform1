import { FIRM_WORDS } from '@tatva/contracts';
import { useLocalSearchParams } from 'expo-router';
import { AppPage } from '@/components/AppPage';
import { FeatureGate } from '@/components/NotAvailable';

/** One page of a firm, for a link that names it. */
export default function FirmPageRoute() {
  const { path } = useLocalSearchParams<{ path?: string[] }>();
  const page = `/firm/${[path ?? []].flat().map(encodeURIComponent).join('/')}`;
  return (
    <FeatureGate ids={['lab_firms']}>
      <AppPage title={FIRM_WORDS.title} page={page} here={page} />
    </FeatureGate>
  );
}
