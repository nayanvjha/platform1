import { Redirect, useLocalSearchParams } from 'expo-router';
import { discoverTarget } from '@/lib/nav-v3';

/** The website's "/professionals": opens where professionals are found, with the trade kept. */
export default function ProfessionalsRoute() {
  const { category } = useLocalSearchParams<{ category?: string }>();
  return <Redirect href={discoverTarget(typeof category === 'string' ? { category } : {})} />;
}
