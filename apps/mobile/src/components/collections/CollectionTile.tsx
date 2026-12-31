import { OUTPUT_LEVEL_LABELS, type CollectionItemCard } from '@tatva/contracts';
import { IdeaTile } from '../canvas/IdeaTile';
import type { MasonryItem } from '../canvas/MasonryGrid';
import { PixelRatio } from 'react-native';
import { imageUri, tileLabel, tileVariant } from '@/lib/collections';

/** Portrait 4:5 (G-01 ratio token), for a card whose picture's own shape is not known. */
export const TILE_ASPECT = 4 / 5;

/**
 * G-08 task 3: one collections card as a masonry item, on the shared IdeaTile: the photo (thumb
 * variant first, so a low-end phone never fetches the display size for a tile), the title, the
 * credit line or "Made with Tatva AI" (tag and spoken name), and a 44 point save control when it can be
 * saved. Never a price or a rating.
 */
export function collectionItem(
  c: CollectionItemCard,
  opts: { onPress: () => void; onSave?: () => void; saved: boolean },
): MasonryItem {
  // Design Library: the picture keeps its own shape (the grid clamps it to 3:4 to 4:3).
  const shape = c.picture ?? { width: 4, height: 5 };
  return {
    id: c.id,
    aspect: c.picture ? shape.width / shape.height : TILE_ASPECT,
    render: ({ width }) => (
      <IdeaTile
        image={{
          uri:
            imageUri(c.file_id, tileVariant(c, PixelRatio.getPixelSizeForLayoutSize(width))) ?? '',
          width: shape.width,
          height: shape.height,
          placeholderHash: null,
        }}
        room={c.title}
        // W1.01: plain words on a tile (the whole tile is one press target). The caption already
        // starts with the "Made with Tatva AI" mark, so this line says only the level.
        professional={c.made_with_ai ? OUTPUT_LEVEL_LABELS[1] : (c.credit ?? '')}
        aiTag={c.made_with_ai}
        name={tileLabel(c)}
        width={width}
        onPress={opts.onPress}
        onSave={opts.onSave}
        saved={opts.saved}
      />
    ),
  };
}
