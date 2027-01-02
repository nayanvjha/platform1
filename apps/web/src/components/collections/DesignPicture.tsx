import type { CollectionItemCard } from '@tatva/contracts';
import { SiteImage } from '@/components/images/SiteImage';
import { shapeOf } from './CollectionCard';
import styles from './collections.module.css';

/**
 * The picture at the top of a design's own page. A wide picture fills the 3:2 box. A square or
 * upright one is shown whole inside its box, so its top and bottom are never cut off.
 */
export function DesignPicture({ item }: { item: CollectionItemCard }) {
  const shape = item.picture ? shapeOf(item.picture) : 'landscape';
  return (
    <SiteImage
      fileId={item.file_id}
      alt={item.made_with_ai ? `Made with Tatva AI. ${item.title}` : item.title}
      ratio={shape}
      ratioMd="landscape"
      className={shape === 'landscape' ? undefined : styles.whole}
      sizes="(min-width: 1280px) 1200px, 100vw"
      priority
    />
  );
}
