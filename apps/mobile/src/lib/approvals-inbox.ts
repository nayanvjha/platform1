import { ApprovalInbox } from '@tatva/contracts';
import { ApiError, NetworkError, api } from './api';
import type { Cached } from './boards';
import { dropCache, readCache, writeCache } from './offline-cache';

/**
 * Design parity P2.17 (screen 073): the approvals inbox on the phone, one read of
 * `GET /me/approvals` (a read over the existing sources: sent estimates and submitted milestones on
 * the person's jobs, and the approvals record). The decisions themselves stay on the job's own
 * screens, which already carry the accept and confirm flows.
 */
export const approvalsInboxApi = {
  read: () => api.request('/me/approvals', { schema: ApprovalInbox, screenId: 'APPROVALS' }),
};

/**
 * One offline copy per person and side: a second account on the same phone never sees the first's,
 * and someone who is both homeowner and professional never sees the other side's list.
 */
export const approvalsInboxCacheKey = (userId: string, role: string | null) =>
  `approvals:inbox:${userId}:${role ?? 'none'}`;

/**
 * The inbox, with the last loaded copy when the phone is offline (the boards and activity
 * pattern). A 404 means both sources are switched off: the copy is dropped and the error passes on.
 */
export async function loadApprovalsInbox(
  userId: string,
  role: string | null,
  now = Date.now(),
): Promise<Cached<ApprovalInbox>> {
  const key = approvalsInboxCacheKey(userId, role);
  try {
    const value = await approvalsInboxApi.read();
    writeCache(key, value, new Date(now));
    return { value, loadedAt: new Date(now).toISOString(), fromCache: false };
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) dropCache(key);
    if (err instanceof NetworkError) {
      const copy = await readCache(key, ApprovalInbox, now);
      if (copy) return { value: copy.value, loadedAt: copy.savedAt, fromCache: true };
    }
    throw err;
  }
}
