'use client';

import { EmptyState } from '@tatva/ui-web/states/EmptyState';
import { tabId, tabPanelId, Tabs } from '@tatva/ui-web/ui/Tabs';
import { useSearchParams } from 'next/navigation';
import { filtersFrom } from '@/lib/project-spine';
import { SavedProfessionals } from '../directory/SavedProfessionals';
import { BoardsHome } from './BoardsHome';
import { SAVED_ITEMS, SavedItemsList } from './SavedItemsList';
import { SpineLibrary } from './SpineLibrary';
import styles from './spine.module.css';

type Segment = 'boards' | 'ideas' | 'products' | 'files' | 'professionals';

const LABELS: Record<Segment, string> = {
  boards: 'Boards',
  ideas: SAVED_ITEMS.ideas,
  products: SAVED_ITEMS.products,
  files: 'Project files',
  professionals: 'Professionals',
};

/**
 * UX-08 FR-3: `/library`, called "Saved". Segments show only what has a store behind it: Boards
 * (saves live on them), the Ideas and Products on those boards thing by thing, Project files, and the
 * professionals kept without a home project (HZ-08). With `toProject` (UX-06) the boards say
 * which project they are in and can be turned into one.
 */
export function SavedPage({
  boards,
  ideas = false,
  products = false,
  files,
  professionals = false,
  toProject = false,
  ideasOn = false,
}: {
  boards: boolean;
  /** Whether the public Ideas and Products pages are on. Saved ideas show either way, as on the phone. */
  ideas?: boolean;
  products?: boolean;
  files: boolean;
  professionals?: boolean;
  toProject?: boolean;
  /** Ideas are on the web and can be saved to a board from there. */
  ideasOn?: boolean;
}) {
  const params = useSearchParams();
  const q = new URLSearchParams(params.toString());
  const filtered = ['kind', 'source', 'made_with_ai'].some((k) => q.has(k));
  const shown: Segment[] = [
    ...(boards ? (['boards', 'ideas'] as const) : []),
    ...(boards && products ? (['products'] as const) : []),
    ...(files ? (['files'] as const) : []),
    ...(professionals ? (['professionals'] as const) : []),
  ];
  const asked = q.get('segment') ?? (filtered ? 'files' : null);
  const segment = shown.find((s) => s === asked) ?? shown[0];
  const body =
    segment === 'boards' ? (
      <BoardsHome embedded toProject={toProject} ideasOn={ideasOn} />
    ) : segment === 'ideas' || segment === 'products' ? (
      <SavedItemsList
        key={segment}
        kind={segment === 'ideas' ? 'idea' : 'product'}
        canFind={segment === 'ideas' ? ideas : products}
      />
    ) : segment === 'files' ? (
      <SpineLibrary initial={filtersFrom(q)} embedded />
    ) : segment === 'professionals' ? (
      <SavedProfessionals showEmpty />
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
      {segment && shown.length > 1 ? (
        <>
          <Tabs<Segment>
            label="Saved"
            idPrefix="saved"
            value={segment}
            onChange={(k) =>
              window.history.pushState(
                null,
                '',
                k === shown[0] ? '/library' : `/library?segment=${k}`,
              )
            }
            tabs={shown.map((key) => ({ key, label: LABELS[key] }))}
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
