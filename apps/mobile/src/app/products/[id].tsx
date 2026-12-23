import { useLocalSearchParams } from 'expo-router';
import { ProductScreen } from '@/components/products/ProductScreen';

/** EC-P-04: `tatva://products/<id>`, one product page. */
export default function ProductRoute() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  // A second link reuses this route: start again, or a bad link would keep the last product.
  return <ProductScreen key={id} id={id} />;
}
