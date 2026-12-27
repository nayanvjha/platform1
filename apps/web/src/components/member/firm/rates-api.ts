import {
  FirmQuoteRates,
  FirmRateBook,
  FirmRateBookList,
  FirmRateExport,
  FirmRepriced,
  RateFileCheck,
  type FirmRateBookCreate,
  type RateFileCheckBody,
} from '@tatva/contracts';
import { memberFetch, type MemberResult } from '@/lib/member-api';
import { firmProblem } from './firm-client';

const enc = encodeURIComponent;

/**
 * A firm's own rate file. The server reads the file each time; the browser only holds it
 * until the version is saved, and works out no rate. The private preview swaps this object.
 */
export const ratesApi = (firmId: string) => {
  const books = `/firms/${enc(firmId)}/rate-books`;
  const quote = (jobId: string) => `/firms/${enc(firmId)}/jobs/${enc(jobId)}/estimates`;
  return {
    list: () => memberFetch(books, FirmRateBookList),
    check: (body: RateFileCheckBody) =>
      memberFetch(`${books}/check`, RateFileCheck, { method: 'POST', body }),
    create: (body: FirmRateBookCreate) =>
      memberFetch(books, FirmRateBook, { method: 'POST', body }),
    get: (version: number) => memberFetch(`${books}/${version}`, FirmRateBook),
    export: (version: number) => memberFetch(`${books}/${version}/export`, FirmRateExport),
    withdraw: (version: number) =>
      memberFetch(`${books}/${version}/withdraw`, FirmRateBookList, { method: 'POST' }),
    reprice: (jobId: string) =>
      memberFetch(`${quote(jobId)}/draft/reprice`, FirmRepriced, { method: 'POST' }),
    quoteRates: (jobId: string, version: number) =>
      memberFetch(`${quote(jobId)}/${version}/rates`, FirmQuoteRates),
  };
};
export type RatesApi = ReturnType<typeof ratesApi>;

/** The server's own words for a file it cannot read are the most useful ones. */
export function rateFileProblem(r: Extract<MemberResult<unknown>, { ok: false }>): string {
  if (r.status === 413) return 'That file is over 1 MB. Save only the rates sheet and try again.';
  if (r.code === 'FIRM_RATE_FILE') {
    switch (r.details.reason) {
      case 'format':
        return 'Tatva reads CSV and Excel (.xlsx) files. Save your rates as one of these.';
      case 'too_many_rows':
        return 'The file has more than 2,000 rows. Split it in two.';
      case 'too_many_columns':
        return 'The file has more than 40 columns. Keep only the rate columns.';
      case 'unclosed_quote':
      case 'bad_quote':
        return 'A quote mark in the file is not closed. Save it again from your spreadsheet.';
      default:
        return 'That file could not be read. Save it again as CSV or Excel and try once more.';
    }
  }
  return firmProblem(r);
}

/** What a person typed as rupees, in whole paise, or null. */
export function paiseOf(text: string): number | null {
  const t = text.replace(/[,\s₹]/g, '');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(t)) return null;
  const [whole, part = ''] = t.split('.');
  const paise = Number(whole) * 100 + Number(part.padEnd(2, '0'));
  return paise > 0 ? paise : null;
}
