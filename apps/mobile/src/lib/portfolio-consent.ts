import {
  PortfolioConsentDetail,
  PortfolioConsentList,
  PortfolioConsentOwn,
  PortfolioConsentOwnList,
  PortfolioConsentWaitingList,
  type PortfolioConsentDecision,
} from '@tatva/contracts';
import { api, ApiError, NetworkError } from './api';
import { featureState, type Features } from './features';
import { dropCache, readCache, writeCache } from './offline-cache';

/**
 * P2.6 design parity (screens 092 and 093): portfolio consent. A professional asks the homeowner
 * of one of their jobs whether a portfolio project may be shown; the homeowner reads the photos
 * and the agreement and answers. Behind `portfolio_consent` (a legal gate, off everywhere until
 * counsel reads the wording); every route answers 404 while it is off.
 */
const enc = encodeURIComponent;
const PRO_BASE = '/professionals/me/portfolio-projects';
/** Existing screen ids (the ScreenId list is a contract): Privacy for the homeowner, P-14 for the editor. */
const SCREEN = { detail: 'A-18', list: 'A-18', pro: 'P-14', manager: 'P-13' } as const;

export function portfolioConsentOn(f: Features): boolean {
  return featureState(f, 'portfolio_consent') === 'on';
}

export const portfolioConsentApi = {
  /** The homeowner's requests, newest first. */
  list: () =>
    api.request('/me/portfolio-consents', { schema: PortfolioConsentList, screenId: SCREEN.list }),
  /** 092: one request, its photos and words, and the agreement text with its version. */
  get: (id: string) =>
    api.request(`/me/portfolio-consents/${enc(id)}`, {
      schema: PortfolioConsentDetail,
      screenId: SCREEN.detail,
    }),
  /** Agree, decline, or withdraw an earlier agreement (which hides the project). */
  decide: (id: string, body: PortfolioConsentDecision) =>
    api.request(`/me/portfolio-consents/${enc(id)}/decision`, {
      method: 'POST',
      body,
      schema: PortfolioConsentDetail,
      screenId: SCREEN.detail,
    }),
  /** The professional's requests on one portfolio project, newest first. */
  listOwn: (portfolioProjectId: string) =>
    api.request(`${PRO_BASE}/${enc(portfolioProjectId)}/consent-requests`, {
      schema: PortfolioConsentOwnList,
      screenId: SCREEN.pro,
    }),
  /** HZ-04: the professional's projects whose client has not answered yet. */
  waiting: () =>
    api.request('/professionals/me/portfolio-consents', {
      schema: PortfolioConsentWaitingList,
      screenId: SCREEN.manager,
    }),
  /** The professional asks the homeowner of one of their jobs. */
  ask: (portfolioProjectId: string, projectId: string) =>
    api.request(`${PRO_BASE}/${enc(portfolioProjectId)}/consent-requests`, {
      method: 'POST',
      body: { project_id: projectId },
      schema: PortfolioConsentOwn,
      screenId: SCREEN.pro,
    }),
  /** The professional takes back an unanswered request. */
  cancel: (portfolioProjectId: string, requestId: string) =>
    api.request(
      `${PRO_BASE}/${enc(portfolioProjectId)}/consent-requests/${enc(requestId)}/cancel`,
      { method: 'POST', schema: PortfolioConsentOwn, screenId: SCREEN.pro },
    ),
};

export interface LoadedConsent {
  value: PortfolioConsentDetail;
  loadedAt: string;
  fromCache: boolean;
}

const cacheKey = (id: string) => `portfolio-consent:${id}`;

/**
 * 092 with 093's offline copy: a good read is saved; with no connection the last copy is shown to
 * read (never to answer: a decision is never queued offline); a 404 forgets the copy.
 */
export async function loadConsent(id: string, now = Date.now()): Promise<LoadedConsent> {
  try {
    const value = await portfolioConsentApi.get(id);
    writeCache(cacheKey(id), value, new Date(now));
    return { value, loadedAt: new Date(now).toISOString(), fromCache: false };
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) dropCache(cacheKey(id));
    if (err instanceof NetworkError) {
      const copy = await readCache(cacheKey(id), PortfolioConsentDetail, now);
      if (copy) return { value: copy.value, loadedAt: copy.savedAt, fromCache: true };
    }
    throw err;
  }
}

/** Saves the answer's result so the offline copy never shows a decision that was undone. */
export function rememberConsent(value: PortfolioConsentDetail, now = Date.now()): void {
  writeCache(cacheKey(value.id), value, new Date(now));
}

/** The server's reason for refusing a decision, as a rule name. */
export function refusalRule(err: unknown): string | null {
  if (!(err instanceof ApiError) || err.code !== 'INVALID_STATE') return null;
  const rule = (err.details as { rule?: unknown } | undefined)?.rule;
  return typeof rule === 'string' ? rule : null;
}

/** The latest request decides what the professional sees, as it decides publishing on the server. */
export function latestOpen(requests: PortfolioConsentOwn[]): PortfolioConsentOwn | null {
  return requests.find((r) => r.status !== 'cancelled') ?? null;
}

/** What a provenance badge may claim: the job the homeowner agreed for, and the day they agreed. */
export interface Provenance {
  /** The job's title as the professional knows it; null once the job is gone. */
  projectTitle: string | null;
  grantedAt: string;
}

/**
 * P2.16 design parity (screen 094): the provenance a portfolio project may show, read only from
 * its consent requests. Fails closed: only the latest request, only when the homeowner agreed,
 * and only while the project still shows exactly what they agreed to. Pending, declined,
 * withdrawn or changed-after-asking requests claim nothing.
 */
export function provenanceOf(requests: PortfolioConsentOwn[]): Provenance | null {
  const latest = latestOpen(requests);
  if (!latest || latest.status !== 'granted' || !latest.content_current || !latest.granted_at) {
    return null;
  }
  return { projectTitle: latest.project_title, grantedAt: latest.granted_at };
}
