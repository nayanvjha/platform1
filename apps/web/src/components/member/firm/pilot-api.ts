import {
  FirmActuals,
  FirmTiming,
  FirmTimingExport,
  FirmTimingList,
  QuoteCheckList,
  type FirmActualCreate,
  type FirmTimingStart,
  type FirmTimingTap,
  type QuoteCheckCreate,
} from '@tatva/contracts';
import { memberFetch } from '@/lib/member-api';

const enc = encodeURIComponent;
const at = (firmId: string, jobId: string) => `/firms/${enc(firmId)}/jobs/${enc(jobId)}`;

/** The timer of a job. */
export const timingApi = (firmId: string, jobId: string) => ({
  list: () => memberFetch(`${at(firmId, jobId)}/timings`, FirmTimingList),
  start: (body: FirmTimingStart) =>
    memberFetch(`${at(firmId, jobId)}/timings`, FirmTiming, { method: 'POST', body }),
  taps: (id: string, taps: FirmTimingTap[]) =>
    memberFetch(`${at(firmId, jobId)}/timings/${enc(id)}/taps`, FirmTiming, {
      method: 'POST',
      body: { taps },
    }),
  export: () => memberFetch(`/firms/${enc(firmId)}/timing-export`, FirmTimingExport),
});
export type TimingApi = ReturnType<typeof timingApi>;

/** A person's check of a quote, and what the job cost. */
export const actualsApi = (firmId: string, jobId: string) => ({
  checks: (version: number) =>
    memberFetch(`${at(firmId, jobId)}/estimates/${version}/checks`, QuoteCheckList),
  check: (version: number, body: QuoteCheckCreate) =>
    memberFetch(`${at(firmId, jobId)}/estimates/${version}/checks`, QuoteCheckList, {
      method: 'POST',
      body,
    }),
  /** Of one agreed version; without it, the one agreed to last. */
  compare: (version?: number) =>
    memberFetch(`${at(firmId, jobId)}/actuals${version ? `?version=${version}` : ''}`, FirmActuals),
  add: (version: number, body: FirmActualCreate) =>
    memberFetch(`${at(firmId, jobId)}/actuals?version=${version}`, FirmActuals, {
      method: 'POST',
      body,
    }),
});
export type ActualsApi = ReturnType<typeof actualsApi>;
