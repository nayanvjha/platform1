import { z } from 'zod';
import { api } from './api';
import { API_BASE_URL } from './config';

/**
 * `GET /files/{id}/link` (LIVE-03): the owner's 5-minute picture link, as data. `path` (relative
 * to the API base) is the same picture served by the API itself; the phone prefers it, because
 * iOS did not show the picture from the storage link. `url` alone is the older server's answer.
 */
export const FileLink = z.object({
  url: z.string().url(),
  path: z
    .string()
    .regex(/^\/files\/[0-9a-f-]{36}\/content\?/)
    .optional(),
  expires_at: z.string(),
});

export async function fetchPrivateLink(
  fileId: string,
  variant: 'display' | 'thumb',
  /** A picture the member sees through something they are on (a home project): its own route. */
  via?: string,
): Promise<{ url: string; expiresAt: number }> {
  const route = via ?? `/files/${encodeURIComponent(fileId)}/link`;
  const link = await api.request(`${route}${route.includes('?') ? '&' : '?'}variant=${variant}`, {
    schema: FileLink,
  });
  return {
    url: link.path ? `${API_BASE_URL}${link.path}` : link.url,
    expiresAt: Date.parse(link.expires_at),
  };
}
