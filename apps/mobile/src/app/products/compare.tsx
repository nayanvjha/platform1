import { useLocalSearchParams } from 'expo-router';
import { ProductCompareScreen } from '@/components/products/ProductCompareScreen';
import { parseCompareIds } from '@/lib/product-compare';

/** Design parity P2.14, screen 070: `tatva://products/compare?ids=<a>,<b>[,<c>]`. */
export default function ProductCompareRoute() {
  const { ids } = useLocalSearchParams<{ ids?: string }>();
  const list = parseCompareIds(ids);
  // A new set of ids starts a fresh comparison (its own load and its own removed columns).
  return <ProductCompareScreen key={list.join(',')} ids={list} />;
}
