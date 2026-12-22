'use client';

import { EmptyState } from '@tatva/ui-web/states/EmptyState';
import { tabId, tabPanelId, Tabs } from '@tatva/ui-web/ui/Tabs';
import { useSearchParams } from 'next/navigation';
import { filtersFrom } from '@/lib/project-spine';
import { BoardsHome } from './BoardsHome';
import { SpineLibrary } from './SpineLibrary';
import styles from './spine.module.css';

type Segment = 'boards' | 'files';

/**
 * UX-08 FR-3: `/library`, called "Saved". Segments show only what has a store behind it: Boards
 * (saved ideas live on them) and Project files. Saved products and saved professionals have none
 * yet, so they are absent. UX-06 adds the project chip and "make a project from this" header here,
 * above the segments.
 */
export function SavedPage({ boards, files }: { boards: boolean; files: boolean }) {
  const params = useSearchParams();
  const q = new URLSearchParams(params.toString());
  const filtered = ['kind', 'source', 'made_with_ai'].some((k) => q.has(k));
  const segment: Segment =
    boards && !(files && (q.get('segment') === 'files' || filtered)) ? 'boards' : 'files';
  const both = boards && files;
  const body =
    segment === 'boards' ? (
      <BoardsHome embedded />
    ) : files ? (
      <SpineLibrary initial={filtersFrom(q)} embedded />
    ) : (
      <EmptyState icon="saved" title="Nothing saved yet">
        Pictures, plans and files from your projects will collect here.
      </EmptyState>
    );
  return (
    <section className={styles.page} aria-labelledby="saved-title">
      <h1 id="saved-title" className="t-title-1">
        Saved
      </h1>
      {both ? (
        <>
          <Tabs<Segment>
            label="Saved"
            idPrefix="saved"
            value={segment}
            onChange={(k) =>
              window.history.pushState(
                null,
                '',
                k === 'files' ? '/library?segment=files' : '/library',
              )
            }
            tabs={[
              { key: 'boards', label: 'Boards' },
              { key: 'files', label: 'Project files' },
            ]}
          />
          <div
            role="tabpanel"
            id={tabPanelId('saved', segment)}
            aria-labelledby={tabId('saved', segment)}
          >
            {body}
          </div>
        </>
      ) : (
        body
      )}
    </section>
  );
}
