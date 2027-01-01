import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { BoardPage } from '@/components/member/BoardPage';
import { readAppFeatures, siteFeatures } from '@/lib/site-features';

export const metadata: Metadata = { title: { absolute: 'Board | Tatva' } };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** PT-05 FR-9: one board for its owner and collaborators, behind `mvx_board_collab`. */
export default async function MemberBoard({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const f = await siteFeatures();
  if (!f.boardCollab || !UUID.test(id)) notFound();
  const flags = (await readAppFeatures())?.flags;
  return (
    <BoardPage
      boardId={id}
      lookOn={flags?.mvx_look_search?.state === 'on'}
      sectionsOn={flags?.smc_board_sections?.state === 'on'}
      ideasOn={f.ideas && f.saveV2 === true}
      projectOn={f.projectContext === true && f.projectSpine}
    />
  );
}
