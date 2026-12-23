'use client';

import { buttonClass, ImageFrame } from '@tatva/ui-web';
import { useState } from 'react';
import { SiteNavLink } from '@/components/public/SiteNavLink';
import frame from '@/components/site/site.module.css';
import styles from './home-lead.module.css';

const SIZES = '(min-width: 1024px) 50vw, 100vw';

/**
 * UX-08, the phone's Home lead (approved prototype 1): a sample room to compare before and after,
 * its words underneath, then Home's one filled button. Tatva's own sample pictures, the same two the
 * app carries; the line under them says the after was made with Tatva AI. The compare frame is the
 * site's own (G-04), so no words sit on the picture.
 */
export function HomeLead({ href }: { href: string }) {
  const [pos, setPos] = useState(50);
  return (
    <section className={styles.lead} aria-labelledby="home-lead-title" data-testid="home-lead">
      <figure className={styles.photo}>
        <div className={frame.compareFrame}>
          <ImageFrame
            src="/brand/sample-room-before.jpg"
            alt="Sample room before"
            ratio="landscape"
            sizes={SIZES}
            priority
          />
          <div className={frame.compareAfter} style={{ clipPath: `inset(0 0 0 ${pos}%)` }}>
            <ImageFrame
              src="/brand/sample-room-after.jpg"
              alt="Sample room, redesigned with Tatva AI"
              ratio="landscape"
              sizes={SIZES}
              priority
            />
          </div>
          <span className={frame.compareDivider} style={{ left: `${pos}%` }} aria-hidden="true" />
        </div>
        <input
          type="range"
          min={0}
          max={100}
          value={pos}
          className={`${frame.range} ${styles.range}`}
          aria-label="Before and after divider"
          aria-valuetext={`Before ${pos}%, After ${100 - pos}%`}
          onChange={(e) => setPos(Number(e.target.value))}
        />
        <figcaption className={styles.caption}>
          <span className={styles.sides} aria-hidden="true">
            <span>Before</span>
            <span>After</span>
          </span>
          <span className={styles.muted}>Sample room. After made with Tatva AI.</span>
        </figcaption>
      </figure>
      <div className={styles.words}>
        <h1 id="home-lead-title" className="t-title-1">
          See your room in a new style
        </h1>
        <p className={styles.muted}>Start from a photo of your room.</p>
        <SiteNavLink
          item="redesign"
          placement="home"
          href={href}
          className={buttonClass('primary', 'md')}
        >
          Redesign my room with Tatva AI
        </SiteNavLink>
      </div>
    </section>
  );
}
