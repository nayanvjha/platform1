import { ApiError, NetworkError } from './api';
import { t } from './t';

/** User-facing copy per error code (06 §12.37: what happened, what to do; never "something went wrong"). */
export function messageFor(err: unknown): string {
  if (err instanceof NetworkError) {
    return err.timedOut ? t('errors.timed_out') : t('errors.offline');
  }
  if (!(err instanceof ApiError)) return t('errors.unknown');
  const d = err.details;
  const seconds = typeof d.retry_after_s === 'number' ? d.retry_after_s : null;
  const minutes = seconds ? Math.max(1, Math.ceil(seconds / 60)) : null;
  switch (err.code) {
    case 'VALIDATION_FAILED':
      return t('errors.validation_failed');
    case 'OTP_INVALID': {
      const left = typeof d.attempts_left === 'number' ? d.attempts_left : null;
      if (left === null) return t('errors.otp_invalid');
      if (left === 0) return t('errors.otp_invalid.none_left');
      return left === 1
        ? t('errors.otp_invalid.one_left', { left })
        : t('errors.otp_invalid.some_left', { left });
    }
    case 'OTP_EXPIRED':
      return t('errors.otp_expired');
    case 'OTP_LOCKED':
      return minutes === 1
        ? t('errors.otp_locked.one', { minutes })
        : t('errors.otp_locked', { minutes: minutes ?? 15 });
    case 'OTP_COOLDOWN':
      return t('errors.otp_cooldown', { seconds: seconds ?? 30 });
    case 'RATE_LIMITED':
      return (minutes ?? 1) === 1
        ? t('errors.rate_limited.one', { minutes: 1 })
        : t('errors.rate_limited.many', { minutes: minutes ?? 1 });
    case 'SERVICE_UNAVAILABLE':
      return t('errors.service_unavailable');
    case 'COA_REQUIRED':
      return t('errors.coa_required');
    case 'CATEGORY_INACTIVE':
      return t('errors.category_inactive');
    case 'SERVICE_NOT_IN_CATEGORY':
      return t('errors.service_not_in_category');
    case 'PROFESSIONAL_PROFILE_EXISTS':
      return t('errors.professional_profile_exists');
    case 'ROLE_REQUIRED':
      return t('errors.role_required');
    case 'DELETION_ALREADY_PENDING':
      return t('errors.deletion_already_pending');
    case 'DELETION_PENDING':
      return t('errors.deletion_pending');
    case 'MAINTENANCE':
      return t('errors.maintenance');
    default:
      return t('errors.unknown_code', { code: err.code });
  }
}
