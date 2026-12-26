'use client';

import type { CreateBlock } from '@tatva/contracts';
import { ReportBlock, type ReportBlockTarget } from './ReportBlock';

/**
 * `ReportBlock` for a page drawn on the server. After a block this page is no longer the member's to
 * read, and after a report it leaves their view (PT-10 FR-3), so the browser moves on to `leaveTo`.
 * One review is only a part of its page, which is read again; a reported person stays reachable.
 */
export function ReportHere({
  target,
  block,
  name,
  leaveTo = '/',
}: {
  target: ReportBlockTarget;
  block?: CreateBlock;
  name?: string;
  leaveTo?: string;
}) {
  const reported =
    target.type === 'user'
      ? undefined
      : target.type === 'review'
        ? () => window.location.reload()
        : () => window.location.assign(leaveTo);
  return (
    <ReportBlock
      target={target}
      block={block}
      name={name}
      onBlocked={() => window.location.assign(leaveTo)}
      onReportedClose={reported}
    />
  );
}
