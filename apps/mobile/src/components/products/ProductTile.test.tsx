import type { CatalogueCard } from '@tatva/contracts';
import { render, screen } from '@testing-library/react-native';
import { PRODUCTS_APP } from './copy';
import { ProductTile } from './ProductTile';

/** U2: at 1.3 text the honest price line wraps under the photo; it is never cut mid-word. */
const CARD = {
  id: 'p1',
  name: 'Teak low console',
  brand: 'Asha Works',
  size_count: 2,
  data_state: 'verified',
  cover: null,
} as unknown as CatalogueCard;

describe('ProductTile', () => {
  it('lets the price line take a second line', () => {
    render(<ProductTile card={CARD} width={160} onPress={() => undefined} />);
    expect(screen.getByText(PRODUCTS_APP.price).props.numberOfLines).toBe(2);
  });
});
