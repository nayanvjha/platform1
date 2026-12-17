import type { ActorRequest } from '../../common/access/access.guard';
import { ApiError } from '../../common/errors/api-error';
import { clientIp } from '../../common/http/client-ip';
import type { RateLimitService } from '../../common/rate-limit/rate-limit.service';
import { SETTING } from '../settings/keys';
import type { SettingsService } from '../settings/settings.service';

/** A signed-out reader's limit per IP address, from `limits.rate` (60 a minute when unset). */
export async function guestBucket(
  deps: { settings: SettingsService; limiter: RateLimitService; forwardSecret: Buffer | null },
  req: ActorRequest,
  id: string,
  setting: string,
): Promise<void> {
  const limits = (await deps.settings.get(
    SETTING.rateLimits.key,
    SETTING.rateLimits.schema,
  )) as Record<string, unknown>;
  const value = limits[setting];
  const limit = typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : 60;
  const result = await deps.limiter.consume(
    { id, limit, windowS: 60 },
    `ip:${clientIp(req, deps.forwardSecret)}`,
  );
  if (!result.allowed) {
    throw new ApiError('RATE_LIMITED', { retry_after_s: result.retryAfterS }, undefined, {
      'Retry-After': String(result.retryAfterS),
    });
  }
}
