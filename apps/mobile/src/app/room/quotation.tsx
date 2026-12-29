import { RoomAppPage } from '@/components/AppPage';
import { FeatureGate } from '@/components/NotAvailable';
import { NEXT } from '@/components/room/copy';

/** A quotation read against a kept bedroom. */
export default function QuotationRoute() {
  return (
    <FeatureGate ids={['lab_quote_check']}>
      <RoomAppPage title={NEXT.quotation} path="quotation" />
    </FeatureGate>
  );
}
