import type { MilestoneList, StartChecklist } from '@tatva/contracts';
import { quoteApi } from '@/lib/quotes';
import { milestoneApi } from '../project-record/milestone-api';

interface Ahead {
  id: string;
  at: number;
  start: Promise<StartChecklist> | null;
  stages: Promise<MilestoneList> | null;
}
/** Older than this, the page asks again. */
const FRESH_MS = 10_000;
let ahead: Ahead | null = null;

/**
 * INT-06 AC-3: asks for "Your job has started" the moment the quote is accepted, not after the page
 * has been drawn. Each answer is used once, by that job's page; a failed one is asked again there.
 */
export function readJobStartAhead(id: string): void {
  const start = quoteApi.checklist(id);
  const stages = milestoneApi.peek(id);
  start.catch(() => undefined);
  stages.catch(() => undefined);
  ahead = { id, at: Date.now(), start, stages };
}

function take<K extends 'start' | 'stages'>(key: K, id: string): Ahead[K] {
  if (ahead?.id !== id || Date.now() - ahead.at > FRESH_MS) return null;
  const asked = ahead[key];
  ahead[key] = null;
  return asked;
}

export const readJobStart = (id: string) => {
  const again = () => quoteApi.checklist(id);
  return take('start', id)?.catch(again) ?? again();
};
export const readJobStages = (id: string) => {
  const again = () => milestoneApi.peek(id);
  return take('stages', id)?.catch(again) ?? again();
};
