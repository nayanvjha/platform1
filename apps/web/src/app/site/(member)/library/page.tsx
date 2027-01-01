import type { Metadata } from 'next';
import { SavedPage } from '@/components/member/SavedPage';
import { readAppFeatures, siteFeatures } from '@/lib/site-features';

export const metadata: Metadata = { title: { absolute: 'Saved | Tatva' } };

/**
 * G-03, G-10 and UX-08: the path stays `/library`, the page is "Saved". Boards need
 * `mvx_board_collab` (their web pages), project files `project_spine`, professionals (HZ-08)
 * `mvx_shortlist`.
 */
export default async function MemberSaved() {
  const f = await siteFeatures();
  const professionals = (await readAppFeatures())?.flags.mvx_shortlist?.state === 'on';
  return (
    <SavedPage
      boards={f.boardCollab === true}
      ideas={f.ideas}
      products={f.products}
      files={f.projectSpine}
      professionals={professionals}
      toProject={f.journey && f.projectSpine}
      ideasOn={f.ideas && f.saveV2 === true}
    />
  );
}
