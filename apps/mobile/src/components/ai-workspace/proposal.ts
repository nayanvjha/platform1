/*
 * AI-08 (founder, 21 Dec 2026): confirm before spend. A chat message that would make a new picture
 * or an edit comes back as a proposal; nothing is made and nothing is used until "Make it". The
 * words of the proposal card and of the "Another look" confirm live here, with the cost line built
 * from the server's own allowance (never an invented number). No em dashes.
 */

import { ALLOWANCE } from '@/components/ai/copy';

export const PROPOSAL_COPY = {
  make: 'Make it',
  notNow: 'Not now',
  making: 'Starting',
  wait: 'A change is being made. Make it when it is finished.',
  declined: 'Not made. Nothing was used up.',
  replaced: 'Replaced by your newer message. Nothing was used up.',
  older: 'Replaced by your newer message.',
  anotherLookTitle: 'Make another look?',
  anotherLookBody: 'Two more takes on this picture, added to the strip.',
  anotherLookMake: 'Make another look',
  designCost: 'This uses 1 design.',
  editCost: 'This uses 1 edit.',
  left: (remaining: number) => `${remaining} left.`,
  editsLeft: (remaining: number, limit: number) =>
    `${remaining} of ${limit} ${limit === 1 ? 'edit' : 'edits'} left.`,
} as const;

/** What is left of one capability, as the server says it. */
export interface Allowance {
  remaining: number;
  limit: number;
}

/**
 * The cost line on a proposal: a new picture uses 1 design (the room design allowance), an edit
 * uses 1 edit (the edit allowance). With no allowance in force the line names only the use.
 */
export function proposalCost(
  kind: 'generate' | 'edit',
  allowance: Allowance | null,
  usesLeft: number | null,
): string {
  if (kind === 'edit') {
    if (allowance)
      return `${PROPOSAL_COPY.editCost} ${PROPOSAL_COPY.editsLeft(allowance.remaining, allowance.limit)}`;
    return usesLeft !== null
      ? `${PROPOSAL_COPY.editCost} ${PROPOSAL_COPY.left(usesLeft)}`
      : PROPOSAL_COPY.editCost;
  }
  if (allowance)
    return `${PROPOSAL_COPY.designCost} ${ALLOWANCE.left(allowance.remaining, allowance.limit, ALLOWANCE.noun(allowance.limit))}`;
  return usesLeft !== null
    ? `${PROPOSAL_COPY.designCost} ${PROPOSAL_COPY.left(usesLeft)}`
    : PROPOSAL_COPY.designCost;
}

export {
  TURN_PROPOSAL_DECLINED as TURN_DECLINED,
  TURN_PROPOSAL_REPLACED as TURN_REPLACED,
} from '@tatva/contracts';
