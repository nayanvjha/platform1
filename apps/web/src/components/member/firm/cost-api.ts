import {
  CostChange,
  CostSheetRead,
  CostTry,
  IntelligenceProjectList,
  type CostRatePut,
  type CostSwap,
} from '@tatva/contracts';
import { memberFetch, type MemberResult } from '@/lib/member-api';
import { firmProblem } from './firm-client';

const enc = encodeURIComponent;

/** The server works out every quantity and amount; the browser adds nothing up. */
export const costApi = (firmId: string, projectId: string) => {
  const at = `/firms/${enc(firmId)}/intelligence/projects/${enc(projectId)}/cost`;
  return {
    read: (version?: number) =>
      memberFetch(`${at}${version ? `?version=${version}` : ''}`, CostSheetRead),
    /** The change of the room that waits for an answer, as asked and in each other way. */
    change: () => memberFetch(`${at}/change`, CostChange),
    setRate: (body: CostRatePut) =>
      memberFetch(`${at}/rate`, CostSheetRead, { method: 'PUT', body }),
    try: (version: number, swap: CostSwap) =>
      memberFetch(`${at}/try`, CostTry, { method: 'POST', body: { version, swap } }),
    swap: (version: number, swap: CostSwap, total_paise: number | null) =>
      memberFetch(`${at}/swap`, CostSheetRead, {
        method: 'POST',
        body: { version, swap, total_paise },
      }),
  };
};
export type CostApi = ReturnType<typeof costApi>;
export const firmDesigns = (firmId: string) =>
  memberFetch(`/firms/${enc(firmId)}/intelligence/projects`, IntelligenceProjectList);

export function costProblem(r: Extract<MemberResult<unknown>, { ok: false }>): string {
  switch (r.details.reason) {
    case 'rate_changed':
      return 'Someone in your firm has just changed this rate. The page now shows theirs.';
    case 'not_the_newest_version':
      return 'A newer version of this design was made. Open it to change rates.';
    case 'not_the_current_version':
      return 'The design stands on another version now. Open that one to change it.';
    case 'total_changed':
      return 'A rate has changed since you looked. Try the material again.';
    case 'change_waiting':
      return 'A change of this design is waiting for an answer. Accept or drop it first.';
    case 'refused':
      return 'The design does not hold with that material. Nothing was changed.';
    case 'too_many_rates':
      return 'Your firm has set as many rates as Tatva can hold.';
    default:
      return firmProblem(r);
  }
}
