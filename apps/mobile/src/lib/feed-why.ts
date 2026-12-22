import { FeedWhy, SeeFewerResult, type SeeFewerReason } from '@tatva/contracts';
import { z } from 'zod';
import { api } from './api';

const enc = encodeURIComponent;

/**
 * PT-02 (`mvx_feed_personalise`): "Why am I seeing this" and "See fewer like this". The feed itself
 * is ordered by the server; the phone never sends `personalise`, so a server rolled back to a
 * strict query never refuses the feed.
 */
export const feedWhyApi = {
  why: (ideaId: string) => api.request(`/canvas/feed/why/${enc(ideaId)}`, { schema: FeedWhy }),
  seeFewer: (ideaId: string, reason: SeeFewerReason) =>
    api.request(`/ideas/${enc(ideaId)}/see-fewer`, {
      method: 'POST',
      body: { reason },
      schema: SeeFewerResult,
    }),
  undo: (ideaId: string, reason: SeeFewerReason) =>
    api.request(`/ideas/${enc(ideaId)}/see-fewer?reason=${enc(reason)}`, {
      method: 'DELETE',
      schema: z.undefined(),
    }),
};

/** FR-5: the undo toast stays 5 seconds. */
export const SEE_FEWER_UNDO_MS = 5000;
