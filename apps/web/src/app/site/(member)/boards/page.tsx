import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { BoardsHome } from '@/components/member/BoardsHome';
import { siteFeatures } from '@/lib/site-features';

export const metadata: Metadata = { title: { absolute: 'Boards | Tatva' } };

/** PT-05: `/boards`, behind `mvx_board_collab` (a switched-off page is a plain 404). */
export default async function MemberBoards() {
  const f = await siteFeatures();
  if (!f.boardCollab) notFound();
  return (
    <BoardsHome toProject={f.journey && f.projectSpine} ideasOn={f.ideas && f.saveV2 === true} />
  );
}
