'use client';

/*
 * AI-03 (FR-1): the "Looks" page, open to everyone. The looks are in the page itself; only the
 * tested marks are read. "Try it on my room" opens the guided start with the look chosen.
 */

import { LOOKS_COPY as COPY, allLooks, type AppFeatures, type StyleSlug } from '@tatva/contracts';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { buttonClass } from '@/components/ui/button-class';
import { designerOn } from './DesignerPages';
import { LookDialog, LookList, looksOn, useLooks } from './Looks';
import { WORKSPACE_PATH, designerLookPath, LOOKS_PATH } from './paths';
import styles from './workspace.module.css';
import { WorkspaceFrame } from './WorkspaceFrame';

export function LooksPage() {
  return (
    <WorkspaceFrame title={COPY.title} here={LOOKS_PATH} allowGuest>
      {(ctx) => <Gallery features={ctx.features} />}
    </WorkspaceFrame>
  );
}

function Gallery({ features }: { features: AppFeatures }) {
  const router = useRouter();
  const on = looksOn(features);
  const state = useLooks(on);
  const looks = useMemo(() => allLooks(state?.tested ?? []), [state]);
  const [open, setOpen] = useState<StyleSlug | null>(null);
  const guided = designerOn(features);
  // While the looks are off their address leads to the usual start (no dead link).
  useEffect(() => {
    if (!on) router.replace(WORKSPACE_PATH);
  }, [on, router]);
  if (!on) return null;
  return (
    <div className={styles.home}>
      <h1 className="t-title-1">{COPY.title}</h1>
      <p className={styles.lede}>{COPY.lede}</p>
      <LookList looks={looks} onOpen={setOpen} />
      <LookDialog
        look={looks.find((l) => l.slug === open) ?? null}
        confirmLabel={guided ? COPY.tryIt : COPY.startPhoto}
        onConfirm={() => {
          if (open) router.push(guided ? designerLookPath(open) : `${WORKSPACE_PATH}?new=1`);
        }}
        onClose={() => setOpen(null)}
      />
    </div>
  );
}

/** The way in from the Tatva AI home. */
export function LooksDoor() {
  return (
    <section className={styles.panel} data-looks-door="">
      <h2 className="t-title-3">{COPY.title}</h2>
      <p className={styles.lede}>{COPY.entryBody}</p>
      <p>
        <Link className={buttonClass('secondary')} href={LOOKS_PATH}>
          {COPY.title}
        </Link>
      </p>
    </section>
  );
}
