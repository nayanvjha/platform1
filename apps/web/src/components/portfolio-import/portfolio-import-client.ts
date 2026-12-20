import {
  ImportableJobList,
  ImportableJobPhotoList,
  PortfolioConsentDetail,
  PortfolioConsentList,
  PortfolioConsentOwn,
  PortfolioImportResult,
  PortfolioJobFacts,
  type PortfolioConsentDecision,
  type PortfolioImportInput,
  type PortfolioJobFactsPatch,
} from '@tatva/contracts';
import { memberFetch } from '@/lib/member-api';

/**
 * HZ-04 on the web: the member API calls of the import flow and of the homeowner's portfolio
 * requests. Every route answers 404 while its switch is off; callers read that as "not open yet".
 */
const enc = encodeURIComponent;
const PRO = '/professionals/me';

export const importApi = {
  jobs: () => memberFetch(`${PRO}/importable-jobs`, ImportableJobList),
  photos: (jobId: string) =>
    memberFetch(`${PRO}/importable-jobs/${enc(jobId)}/photos`, ImportableJobPhotoList),
  import: (body: PortfolioImportInput) =>
    memberFetch(`${PRO}/portfolio-projects/import`, PortfolioImportResult, {
      method: 'POST',
      body,
    }),
  facts: (id: string) =>
    memberFetch(`${PRO}/portfolio-projects/${enc(id)}/job-facts`, PortfolioJobFacts),
  patchFacts: (id: string, body: PortfolioJobFactsPatch) =>
    memberFetch(`${PRO}/portfolio-projects/${enc(id)}/job-facts`, PortfolioJobFacts, {
      method: 'PATCH',
      body,
    }),
  ask: (portfolioProjectId: string, jobId: string) =>
    memberFetch(
      `${PRO}/portfolio-projects/${enc(portfolioProjectId)}/consent-requests`,
      PortfolioConsentOwn,
      {
        method: 'POST',
        body: { project_id: jobId },
      },
    ),
};

export const requestsApi = {
  list: () => memberFetch('/me/portfolio-consents', PortfolioConsentList),
  get: (id: string) => memberFetch(`/me/portfolio-consents/${enc(id)}`, PortfolioConsentDetail),
  decide: (id: string, body: PortfolioConsentDecision) =>
    memberFetch(`/me/portfolio-consents/${enc(id)}/decision`, PortfolioConsentDetail, {
      method: 'POST',
      body,
    }),
};
