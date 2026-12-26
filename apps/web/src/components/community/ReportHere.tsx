'use client';

import type { CreateBlock } from '@tatva/contracts';
import { ReportBlock, type ReportBlockTarget } from './ReportBlock';

/**
 * `ReportBlock` for a page drawn on the server. After a block this page is no longer the member's to
 * read, and after a report it leaves their view (PT-10 FR-3), so the browser moves on to `leaveTo`.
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
  return (
    <ReportBlock
      target={target}
      block={block}
      name={name}
      onBlocked={() => window.location.assign(leaveTo)}
      onReportedClose={() => window.location.assign(leaveTo)}
    />
  );
}
