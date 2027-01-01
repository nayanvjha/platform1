import { useLocalSearchParams } from 'expo-router';
import { PublishedConceptScreen } from '@/components/publications/PublishedConceptScreen';

/** PT-08 FR-5: a Tatva AI concept a member published. */
export default function PublishedConceptRoute() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  return <PublishedConceptScreen id={id} />;
}
