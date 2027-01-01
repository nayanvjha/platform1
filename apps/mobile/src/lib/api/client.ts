import {
  CLIENT_FEATURE,
  EXTRA_MESSAGE_KINDS,
  ErrorEnvelope,
  HEADER,
  type ErrorCode,
} from '@tatva/contracts';

import { uuidV4 } from '@tatva/core';
import type { ZodType } from 'zod';
import { steadyPhotos } from '../steady-photos';
import type { KeptReads } from './kept-reads';

/**
 * The extra message kinds this app can draw. BF-140 added `plan` to the contract's list, but the
 * app has no plan card until DS-041, so it does not claim it: the server then sends the plain line
 * with a web link instead (D-TB-31).
 */
export const APP_MESSAGE_KINDS = EXTRA_MESSAGE_KINDS.filter((k) => k !== 'plan');

/** Design scene versions this build reads (TB-8, `x-tatva-scene-versions`). */
export const SCENE_VERSIONS = '1,2';

/** Newer response shapes this build understands (`x-tatva-client-features`). */
export const CLIENT_FEATURES = [
  CLIENT_FEATURE.snagNoDue,
  CLIENT_FEATURE.handoverWaits,
  CLIENT_FEATURE.aiRunProject,
  CLIENT_FEATURE.noticeProject,
  CLIENT_FEATURE.declaredAi,
  CLIENT_FEATURE.openFlags,
  CLIENT_FEATURE.jobPhoto,
  CLIENT_FEATURE.personTrade,
  CLIENT_FEATURE.ideaSource,
  CLIENT_FEATURE.cardPicture,
  CLIENT_FEATURE.consentFacts,
  CLIENT_FEATURE.aiJobs,
  CLIENT_FEATURE.sourceRemoved,
  CLIENT_FEATURE.moodboardCards,
  CLIENT_FEATURE.aiSurfaces,
  CLIENT_FEATURE.aiResults,
  CLIENT_FEATURE.planLabel,
  CLIENT_FEATURE.siteBasis,
  CLIENT_FEATURE.siteSketch,
  CLIENT_FEATURE.jobStarted,
  CLIENT_FEATURE.jobWeekly,
  CLIENT_FEATURE.cardOption,
  CLIENT_FEATURE.quoteFees,
  CLIENT_FEATURE.confirmedStages,
  CLIENT_FEATURE.compareAccepted,
  CLIENT_FEATURE.aiReferences,
  CLIENT_FEATURE.selectionFacts,
  CLIENT_FEATURE.selectionSource,
  CLIENT_FEATURE.conceptStyle,
  CLIENT_FEATURE.likeAspects,
  CLIENT_FEATURE.boardActivity,
  CLIENT_FEATURE.lookNearby,
  CLIENT_FEATURE.milestoneOwner,
  CLIENT_FEATURE.designProject,
  CLIENT_FEATURE.shortlistSample,
  CLIENT_FEATURE.aiRunCover,
  CLIENT_FEATURE.chatStanding,
  CLIENT_FEATURE.onboardingAnswers,
  CLIENT_FEATURE.rightsHeld,
  CLIENT_FEATURE.aiGate,
  // New words go last: a server from before 2 Jan 2027 reads only the first 40.
  CLIENT_FEATURE.libraryReferences,
].join(',');

/**
 * Extra job-row fields this build reads (104 V1 option 1, `x-tatva-job-fields`). The server leaves
 * a field off unless the client names it here, because a job row is parsed with `.strict()` and an
 * unknown key fails the whole read, not just that field.
 */
export const APP_JOB_FIELDS = ['waiting_count', 'agreed_total_paise'] as const;

/**
 * Bearer-session API client (ported from Rapidry customer-app/src/services/api.ts with its
 * defects fixed): a cryptographic X-Request-Id that stays the same across the one retry,
 * a retry only for GET after a connection failure (never after a timeout, never for writes),
 * errors normalised to the API envelope code, and responses validated against the contract.
 */
export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode | 'UNEXPECTED_RESPONSE',
    readonly status: number,
    readonly requestId: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(code);
    this.name = 'ApiError';
  }
}

/** No response reached the app (offline, DNS, refused, timed out, or the caller aborted). */
export class NetworkError extends Error {
  constructor(
    readonly requestId: string,
    readonly timedOut: boolean,
    /** ARD 04B: the caller's own `signal` stopped the request (a screen left or moved on). */
    readonly aborted = false,
  ) {
    super(aborted ? 'Request aborted' : timedOut ? 'Request timed out' : 'Network request failed');
    this.name = 'NetworkError';
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  getToken: () => Promise<string | null>;
  appVersion: string;
  platform: 'android' | 'ios' | 'web';
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  /** Sees every error response before it is thrown (A-23 maintenance, A-17 suspended). */
  onError?: (err: ApiError) => void;
  /** A good answer came back from the server (UX-03 "Last synced"); a kept copy does not count. */
  onSuccess?: () => void;
  /** Reads that stay readable offline (`kept-reads.ts`), used only while `isOffline` says so. */
  kept?: KeptReads;
  isOffline?: () => Promise<boolean>;
}

export interface RequestOptions<T> {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  schema: ZodType<T>;
  idempotencyKey?: string;
  /** The screen that made the request (`X-Tatva-Screen-Id`, server events' `source_screen_id`). */
  screenId?: string;
  /** The app reads again by itself: the server counts it as nothing the person did. */
  background?: boolean;
  /**
   * ARD 04B: the caller's abort. It is linked to the client's own timeout controller, so aborting
   * it stops the fetch and the request throws a `NetworkError` with `aborted` set (never retried).
   */
  signal?: AbortSignal;
}

/** A read still waiting after this long gives up when the phone has no connection. */
const OFFLINE_GIVE_UP_MS = 8_000;

export function createApiClient(options: ApiClientOptions) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 12_000;

  async function once(
    path: string,
    init: RequestInit,
    requestId: string,
    outer?: AbortSignal,
    read = false,
  ): Promise<Response> {
    if (outer?.aborted) throw new NetworkError(requestId, false, true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    // OX-7: with no network a page says so within 10 s. A slow connection keeps the full time.
    const early = read
      ? setTimeout(() => {
          void options.isOffline?.().then((off) => off && controller.abort());
        }, OFFLINE_GIVE_UP_MS)
      : undefined;
    const stop = () => controller.abort();
    outer?.addEventListener('abort', stop);
    try {
      return await fetchImpl(`${options.baseUrl}${path}`, { ...init, signal: controller.signal });
    } catch {
      if (outer?.aborted) throw new NetworkError(requestId, false, true);
      throw new NetworkError(requestId, controller.signal.aborted);
    } finally {
      clearTimeout(timer);
      clearTimeout(early);
      outer?.removeEventListener('abort', stop);
    }
  }

  async function request<T>(path: string, req: RequestOptions<T>): Promise<T> {
    const method = req.method ?? 'GET';
    const requestId = uuidV4();
    const token = await options.getToken();
    const headers: Record<string, string> = {
      Accept: 'application/json',
      [HEADER.requestId]: requestId,
      [HEADER.appVersion]: options.appVersion,
      [HEADER.platform]: options.platform,
      // TB-3 (D-TB-31): this build draws `brief` cards; without this header the server sends a brief
      // as a plain text line, so older builds keep parsing message lists.
      [HEADER.messageKinds]: APP_MESSAGE_KINDS.join(','),
      // TB-8 (D-TB-56): this build reads and edits scene v2 (L-shaped rooms, columns, beams,
      // service points, overrides); without this header the server sends v1 scenes only.
      [HEADER.sceneVersions]: SCENE_VERSIONS,
      // 104 V1 (option 1): this build reads `waiting_count` on a job row, so the project hub can
      // draw the job's badge before the job read returns. Without this header the server leaves the
      // key off, which is what keeps already-installed builds parsing the jobs list at all.
      [HEADER.jobFields]: APP_JOB_FIELDS.join(','),
      [HEADER.clientFeatures]: CLIENT_FEATURES,
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (req.idempotencyKey) headers[HEADER.idempotencyKey] = req.idempotencyKey;
    if (req.screenId) headers[HEADER.screenId] = req.screenId;
    if (req.background) headers[HEADER.backgroundRead] = '1';
    if (req.body !== undefined) headers['Content-Type'] = 'application/json';
    const init: RequestInit = {
      method,
      headers,
      body: req.body === undefined ? undefined : JSON.stringify(req.body),
    };

    let res: Response;
    try {
      try {
        res = await once(path, init, requestId, req.signal, method === 'GET');
      } catch (err) {
        const retryable =
          method === 'GET' && err instanceof NetworkError && !err.timedOut && !err.aborted;
        if (!retryable) throw err;
        res = await once(path, init, requestId, req.signal, method === 'GET');
      }
    } catch (err) {
      // No connection: what was last loaded, for the pages that stay readable.
      if (method === 'GET' && options.kept && err instanceof NetworkError && !err.aborted) {
        if (await options.isOffline?.()) {
          const copy = await options.kept.read(path, req.schema, token);
          if (copy !== null) return copy;
        }
      }
      throw err;
    }

    const payload: unknown =
      res.status === 204 ? undefined : await res.json().catch(() => undefined);
    const serverRequestId = res.headers.get(HEADER.requestId) ?? requestId;
    if (!res.ok) {
      const envelope = ErrorEnvelope.safeParse(payload);
      const err = envelope.success
        ? new ApiError(
            envelope.data.error.code,
            res.status,
            envelope.data.error.request_id,
            envelope.data.error.details,
          )
        : new ApiError('UNEXPECTED_RESPONSE', res.status, serverRequestId);
      if (method === 'GET' && [401, 403, 404, 410].includes(res.status)) options.kept?.drop(path);
      options.onError?.(err);
      throw err;
    }
    const parsed = req.schema.safeParse(method === 'GET' ? steadyPhotos(payload) : payload);
    if (!parsed.success) throw new ApiError('UNEXPECTED_RESPONSE', res.status, serverRequestId);
    if (method === 'GET') options.kept?.write(path, payload, token);
    options.onSuccess?.();
    return parsed.data;
  }

  return { request };
}

export type ApiClient = ReturnType<typeof createApiClient>;
