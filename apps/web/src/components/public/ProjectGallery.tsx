import type { PublicProjectImage } from '@tatva/contracts';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { SIZES, siteImageSrcSet } from '@/components/images/site-image';
import { imagePath } from '@/lib/public-paths';
import { PROFILE } from './copy';
import styles from './public.module.css';

/** The first six photos show; the rest sit in a native disclosure that opens without script. */
export const GALLERY_FOLDED = 6;

/**
 * The project photographs on the web project page: full width at 360, two across from 768, three
 * from 1280, each in a fixed aspect box (its own size, else 4:3) on the sunken ground. A failed
 * photo keeps its alt text on the subtle ground, with no broken-image icon and no retry. A before
 * and after pair is labelled under each photo.
 */
export function ProjectGallery({
  images,
  title,
  signedFirst = false,
  askHref,
  under,
}: {
  images: readonly PublicProjectImage[];
  title: string;
  /**
   * The first photo uses its fresh signed link (no redirect hop) on a page that is never stored
   * (D-P8-118); the rest load lazily through the stable route, which outlives five minutes.
   */
  signedFirst?: boolean;
  /** INT-03 FR-7: where "Ask about this photo" goes; without it there is no such link. */
  askHref?: (imageId: string) => string;
  /** PT-09: what goes under a photo on a home story; it takes the place of `askHref`. */
  under?: (image: PublicProjectImage, alt: string) => ReactNode;
}) {
  const n = images.length;
  const shown = images.slice(0, GALLERY_FOLDED);
  const rest = images.slice(GALLERY_FOLDED);
  const item = (img: PublicProjectImage, i: number) => (
    <li key={img.id}>
      <figure className={styles.photo}>
        <span className={under ? `${styles.photoBox} ${styles.photoFixed}` : styles.photoBox}>
          {/* eslint-disable-next-line @next/next/no-img-element -- signed redirect route, sizes from variants_meta */}
          <img
            src={signedFirst && i === 0 ? img.url : imagePath(img.file_id)}
            srcSet={signedFirst && i === 0 ? undefined : siteImageSrcSet(img.file_id)}
            sizes={SIZES.third}
            alt={img.alt || PROFILE.photoAlt(i + 1, n, title)}
            width={img.width ?? 4}
            height={img.height ?? 3}
            loading={i === 0 ? 'eager' : 'lazy'}
            fetchPriority={i === 0 ? 'high' : undefined}
            decoding="async"
          />
        </span>
        {img.pair || img.caption ? (
          <figcaption className="t-small t-secondary">
            {img.pair ? (
              <span className={styles.pairLabel}>
                {img.pair.role === 'before' ? PROFILE.before : PROFILE.after}
              </span>
            ) : null}
            {img.caption}
          </figcaption>
        ) : null}
        {under ? (
          under(img, img.alt || PROFILE.photoAlt(i + 1, n, title))
        ) : askHref ? (
          <Link href={askHref(img.id)} rel="nofollow" className={styles.askPhoto}>
            {PROFILE.askPhoto}
            <span className="visually-hidden">
              : {img.alt || PROFILE.photoAlt(i + 1, n, title)}
            </span>
          </Link>
        ) : null}
      </figure>
    </li>
  );
  return (
    <div className={styles.gallery}>
      <ul className={styles.photos}>{shown.map(item)}</ul>
      {rest.length > 0 ? (
        <details className={styles.more}>
          <summary className={styles.moreSummary}>{PROFILE.showAll(n)}</summary>
          <ul className={styles.photos}>{rest.map((img, i) => item(img, i + GALLERY_FOLDED))}</ul>
        </details>
      ) : null}
    </div>
  );
}
