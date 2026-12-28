import { FIRM_WORDS } from '@tatva/contracts';
import { AppPage } from '@/components/AppPage';
import { FeatureGate } from '@/components/NotAvailable';

/** The firms a member works in: the website's pages, inside the app. */
export default function FirmRoute() {
  return (
    <FeatureGate ids={['lab_firms']}>
      <AppPage title={FIRM_WORDS.title} page="/firm" here="/firm" />
    </FeatureGate>
  );
}
