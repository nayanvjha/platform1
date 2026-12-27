import {
  CLIENT_FEATURE,
  EstimateExport,
  ProfessionalExtrasSelf,
  HEADER,
  ProQuoteList,
  QuoteDocument,
  QuoteDraft,
  QuoteIndicated,
  QuoteProfile,
  QuoteShareCreated,
  RateLibrary,
  RateNodeCreated,
  type DraftFeeOption,
  type QuoteDraftBody,
  type QuoteProfilePut,
} from '@tatva/contracts';
import { memberFetch, type MemberResult } from '@/lib/member-api';

const enc = encodeURIComponent;

/** The routes one job's quote is built and read on, whichever kind of job it is. */
export interface QuoteJobApi {
  draft: () => Promise<MemberResult<QuoteDraft>>;
  /** The lines, then the fee options: both are the draft, so both are saved or neither is called so. */
  saveDraft: (body: QuoteDraftBody, fees: DraftFeeOption[]) => Promise<MemberResult<QuoteDocument>>;
  /** Sends the draft, or, for a firm's outside client, makes it final. */
  send: (reason: string) => Promise<MemberResult<unknown>>;
  document: (version: number) => Promise<MemberResult<QuoteDocument>>;
  share: (version: number) => Promise<MemberResult<QuoteShareCreated>>;
  /** The PDF is made in the background; its short-lived link, or null when it did not come. */
  pdf: (version: number, pauseMs?: number) => Promise<string | null>;
}
export const quoteJobApi = (base: string, last: 'send' | 'finalise'): QuoteJobApi => ({
  draft: () =>
    memberFetch(`${base}/draft/priced`, QuoteDraft, {
      headers: { [HEADER.clientFeatures]: CLIENT_FEATURE.confirmedStages },
    }),
  saveDraft: async (body, fees) => {
    const lines = await memberFetch(`${base}/draft/priced`, QuoteDocument, { method: 'PUT', body });
    if (!lines.ok) return lines;
    return memberFetch(`${base}/draft/fee-options`, QuoteDocument, {
      method: 'PUT',
      body: { options: fees },
    });
  },
  send: (reason) =>
    memberFetch<unknown>(`${base}/draft/${last}`, null, {
      method: 'POST',
      body: reason.trim() ? { change_reason: reason.trim() } : {},
      headers: { [HEADER.clientFeatures]: CLIENT_FEATURE.jobStarted },
    }),
  document: (version) => memberFetch(`${base}/${version}/document`, QuoteDocument),
  share: (version) =>
    memberFetch(`${base}/${version}/shares`, QuoteShareCreated, { method: 'POST', body: {} }),
  pdf: async (version, pauseMs = 2_000) => {
    const at = `${base}/${version}/exports`;
    let r: MemberResult<EstimateExport> = await memberFetch(at, EstimateExport, { method: 'POST' });
    for (let i = 0; i < 20 && r.ok; i += 1) {
      if (r.data.status === 'ready') return r.data.url;
      if (r.data.status === 'failed') return null;
      await new Promise((done) => setTimeout(done, pauseMs));
      r = await memberFetch(`${at}/${enc(r.data.id)}`, EstimateExport);
    }
    return null;
  },
});
/** The quote of a marketplace job. */
export const jobQuote = (jobId: string): QuoteJobApi =>
  quoteJobApi(`/projects/${enc(jobId)}/estimates`, 'send');

/** INT-05: the professional's side of a quote, on the routes the phone calls. */
export const quoteClient = {
  list: () =>
    memberFetch('/pro/quotes', ProQuoteList, {
      headers: { [HEADER.clientFeatures]: CLIENT_FEATURE.quoteFees },
    }),
  profile: () => memberFetch('/pro/quote-profile', QuoteProfile),
  saveProfile: (body: QuoteProfilePut) =>
    memberFetch('/pro/quote-profile', QuoteProfile, { method: 'PUT', body }),
  /** The logo on the professional's own profile, which a quote may print. */
  extras: () => memberFetch('/professionals/me/extras', ProfessionalExtrasSelf),
  rates: () => memberFetch('/pro/rate-library', RateLibrary),
  addRate: (kind: 'types' | 'rooms' | 'items', body: object) =>
    memberFetch(`/pro/rate-library/${kind}`, RateNodeCreated, { method: 'POST', body }),
  changeRate: (kind: 'types' | 'rooms' | 'items', id: string, body: object) =>
    memberFetch(`/pro/rate-library/${kind}/${enc(id)}`, RateNodeCreated, { method: 'PATCH', body }),
  link: (token: string) => memberFetch(`/quote-links/${enc(token)}`, QuoteDocument),
  indicate: (token: string, fee_option_id: string) =>
    memberFetch(`/quote-links/${enc(token)}/indicate`, QuoteIndicated, {
      method: 'POST',
      body: { fee_option_id },
    }),
};
