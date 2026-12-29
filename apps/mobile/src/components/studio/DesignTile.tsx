import type { LibraryDesign, StudioDesign, StudioFeedItem } from '@tatva/contracts';
import { router } from 'expo-router';
import { ideaSourceProps, tileUri } from '@/lib/ideas';
import { IdeaTile } from '../canvas/IdeaTile';
import type { MasonryItem } from '../canvas/MasonryGrid';
import { shortName } from '../ideas/shortName';
import { STUDIO } from './copy';

/**
 * One Studio design as a masonry item (the ST-01 tile, D-TC-09): the photo with the design title
 * as its caption, the maker's short name, the "Sample" tag for seed designs, and the spoken name
 * "{title}, by {maker}" with ", sample" for a seed design. Used by ST-01, ST-02 related, the one
 * Canvas feed and ST-03, so a design reads the same everywhere. In the one feed (`inFeed`) its
 * caption matches the ideas beside it: the title on up to two lines (032).
 */
export function designItem(
  d: StudioDesign,
  opts: {
    onPress: () => void;
    onSave?: () => void;
    saved: boolean;
    onMore?: () => void;
    inFeed?: boolean;
  },
): MasonryItem {
  const img = d.idea.image;
  const maker = shortName(d.idea.professional.display_name);
  const seed = d.is_seed || d.idea.is_sample;
  return {
    id: d.id,
    aspect: img.width && img.height ? img.width / img.height : 1,
    render: ({ width }) => (
      <IdeaTile
        image={{
          uri: tileUri(img),
          width: img.width ?? 4,
          height: img.height ?? 3,
          placeholderHash: img.placeholder_hash,
        }}
        room={d.title}
        title={opts.inFeed ? d.title : undefined}
        professional={maker}
        sample={seed}
        {...ideaSourceProps(d.idea, (slug) => router.push(`/professionals/${slug}`))}
        name={STUDIO.tileLabel(d.title, maker, seed)}
        width={width}
        onPress={opts.onPress}
        onSave={opts.onSave}
        saved={opts.saved}
        onMore={opts.onMore}
      />
    ),
  };
}

/**
 * One library design as a masonry item (TC3.3, D-TC-48): the photo with its title, the source name
 * in place of the maker, one kind tag ("Sample" instead on a seed design), and the spoken name
 * "{title}, from {source}". The Studio feed passes no save control; "Find this look" does (PT-07).
 * The image is Tatva's own public address for the file, never an external URL.
 */
export function libraryItem(
  d: LibraryDesign,
  opts: { onPress: () => void; onMore?: () => void; onSave?: () => void },
): MasonryItem {
  const img = d.image;
  // A concept always says so, on the tile and aloud, even beside "Sample" (PT-02 FR-6).
  const concept = d.label === 'ai_concept' ? STUDIO.kind.ai_concept : undefined;
  return {
    id: d.id,
    aspect: img.width && img.height ? img.width / img.height : 1,
    render: ({ width }) => (
      <IdeaTile
        image={{
          uri: tileUri(img),
          width: img.width ?? 4,
          height: img.height ?? 3,
          placeholderHash: img.placeholder_hash,
        }}
        room={d.title}
        professional={d.source_name}
        sample={d.is_seed}
        tag={STUDIO.kind[d.label]}
        source={concept}
        name={STUDIO.libraryTileLabel(d.title, d.source_name, d.is_seed)}
        width={width}
        onPress={opts.onPress}
        onSave={opts.onSave}
        onMore={opts.onMore}
      />
    ),
  };
}

/** One mixed feed item (ST-01, ST-02 related): each kind drawn by its own tile. */
export function feedItem(
  item: StudioFeedItem,
  opts: { onPress: () => void; onSave?: () => void; saved: boolean; onMore?: () => void },
): MasonryItem {
  return item.kind === 'library_design'
    ? libraryItem(item.design, { onPress: opts.onPress, onMore: opts.onMore })
    : designItem(item.design, opts);
}
