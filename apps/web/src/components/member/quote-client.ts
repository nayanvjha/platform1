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
const job = (id: string) => `/projects/${enc(id)}/estimates`;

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
  draft: (id: string) =>
    memberFetch(`${job(id)}/draft/priced`, QuoteDraft, {
      headers: { [HEADER.clientFeatures]: CLIENT_FEATURE.confirmedStages },
    }),
  /** The lines, then the fee options: both are the draft, so both are saved or neither is called so. */
  saveDraft: async (id: string, body: QuoteDraftBody, fees: DraftFeeOption[]) => {
    const lines = await memberFetch(`${job(id)}/draft/priced`, QuoteDocument, {
      method: 'PUT',
      body,
    });
    if (!lines.ok) return lines;
    return memberFetch(`${job(id)}/draft/fee-options`, QuoteDocument, {
      method: 'PUT',
      body: { options: fees },
    });
  },
  send: (id: string, reason: string) =>
    memberFetch(`${job(id)}/draft/send`, null, {
      method: 'POST',
      body: reason.trim() ? { change_reason: reason.trim() } : {},
      headers: { [HEADER.clientFeatures]: CLIENT_FEATURE.jobStarted },
    }),
  document: (id: string, version: number) =>
    memberFetch(`${job(id)}/${version}/document`, QuoteDocument),
  share: (id: string, version: number) =>
    memberFetch(`${job(id)}/${version}/shares`, QuoteShareCreated, { method: 'POST', body: {} }),
  link: (token: string) => memberFetch(`/quote-links/${enc(token)}`, QuoteDocument),
  indicate: (token: string, fee_option_id: string) =>
    memberFetch(`/quote-links/${enc(token)}/indicate`, QuoteIndicated, {
      method: 'POST',
      body: { fee_option_id },
    }),
};

/** The PDF is made in the background; its short-lived link, or null when it did not come. */
export async function quotePdf(
  id: string,
  version: number,
  pauseMs = 2_000,
): Promise<string | null> {
  const base = `${job(id)}/${version}/exports`;
  let r: MemberResult<EstimateExport> = await memberFetch(base, EstimateExport, { method: 'POST' });
  for (let i = 0; i < 20 && r.ok; i += 1) {
    if (r.data.status === 'ready') return r.data.url;
    if (r.data.status === 'failed') return null;
    await new Promise((done) => setTimeout(done, pauseMs));
    r = await memberFetch(`${base}/${enc(r.data.id)}`, EstimateExport);
  }
  return null;
}
