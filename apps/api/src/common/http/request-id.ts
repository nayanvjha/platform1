import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { HEADER, UUID_PATTERN } from '@tatva/contracts';
import { runWithContext } from '../request-context';

/**
 * Accepts a client X-Request-Id only when it is a UUID (08 §1.1), otherwise generates one.
 * Echoes it on every response and binds it to the async context for logs and audit.
 */
export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const inbound = req.get(HEADER.requestId)?.trim();
  const requestId = inbound && UUID_PATTERN.test(inbound) ? inbound.toLowerCase() : randomUUID();
  (req as Request & { id: string }).id = requestId;
  res.setHeader('X-Request-Id', requestId);
  // TB-3 (D-TB-31): a short comma list of extra message kinds the app can draw, e.g. "brief".
  const messageKinds = (req.get(HEADER.messageKinds) ?? '')
    .slice(0, 200)
    .split(',')
    .map((k) => k.trim().toLowerCase())
    .filter((k) => /^[a-z_]{1,20}$/.test(k))
    .slice(0, 10);
  // TB-8 (D-TB-56): a short comma list of design scene versions the app can read, e.g. "1,2".
  const sceneVersions = (req.get(HEADER.sceneVersions) ?? '')
    .slice(0, 100)
    .split(',')
    .map((v) => v.trim())
    .filter((v) => /^[0-9]{1,3}$/.test(v))
    .map(Number)
    .slice(0, 10);
  // 104 V1 (option 1): a short comma list of extra job-row fields the app can read, e.g.
  // "waiting_count". Absent means none, which is what every build before this one sends.
  const jobFields = (req.get(HEADER.jobFields) ?? '')
    .slice(0, 200)
    .split(',')
    .map((f) => f.trim().toLowerCase())
    .filter((f) => /^[a-z_]{1,30}$/.test(f))
    .slice(0, 10);
  // R-05-snag: a short comma list of newer response shapes the app understands, e.g. "snag_no_due".
  const clientFeatures = (req.get(HEADER.clientFeatures) ?? '')
    .slice(0, 1600)
    .split(',')
    .map((f) => f.trim().toLowerCase())
    .filter((f) => /^[a-z_]{1,30}$/.test(f))
    .slice(0, 80);
  const backgroundRead = req.get(HEADER.backgroundRead) === '1';
  runWithContext(
    { requestId, messageKinds, sceneVersions, jobFields, clientFeatures, backgroundRead },
    () => next(),
  );
}

export function requestIdOf(req: Request): string {
  return (req as Request & { id?: string }).id ?? 'unknown';
}
