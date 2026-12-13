import { useLocalSearchParams } from 'expo-router';
import { PortfolioConsentScreen } from '@/components/portfolio-consent/PortfolioConsentScreen';

/** P2.6 (092, 093): one portfolio request; NTF-68 opens it (`/account/portfolio-requests/{id}`). */
export default function PortfolioConsentRoute() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  return <PortfolioConsentScreen id={id} />;
}
