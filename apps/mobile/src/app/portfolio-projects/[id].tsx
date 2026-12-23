import { useLocalSearchParams } from 'expo-router';
import { ProjectScreen } from '@/components/discovery/ProjectScreen';

/** UX-07 FR-3: a professional's past work by id; `image` opens it at a photo (A2 C-02). */
export default function PortfolioWorkRoute() {
  const {
    id = '',
    image,
    from,
  } = useLocalSearchParams<{ id: string; image?: string; from?: string }>();
  return <ProjectScreen id={id} image={image} from={from} />;
}
