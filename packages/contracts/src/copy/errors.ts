import { defineCopy } from './index';

/** What the phone says when the server refuses or cannot be reached, one entry per error code. */
export const ERRORS = defineCopy({
  'errors.timed_out': { en: 'Tatva took too long to answer. Try again.', review: 'draft' },
  'errors.offline': {
    en: "You're offline. Check your connection and try again.",
    review: 'draft',
  },
  'errors.unknown': { en: 'We could not complete this. Try again.', review: 'draft' },
  'errors.unknown_code': {
    en: 'We could not complete this. Try again. (Code: {code})',
    review: 'draft',
  },
  'errors.validation_failed': {
    en: 'Check the number: it should be a 10-digit Indian mobile number.',
    review: 'draft',
  },
  'errors.otp_invalid': { en: 'That code is not right.', review: 'draft' },
  'errors.otp_invalid.one_left': {
    en: 'That code is not right. {left} try left.',
    review: 'draft',
  },
  'errors.otp_invalid.some_left': {
    en: 'That code is not right. {left} tries left.',
    review: 'draft',
  },
  'errors.otp_invalid.none_left': {
    en: 'That code is not right, and it can no longer be used. Ask for a new code.',
    review: 'draft',
  },
  'errors.otp_expired': {
    en: 'This code has expired or was replaced. Ask for a new code.',
    review: 'draft',
  },
  'errors.otp_locked': {
    en: 'Too many wrong codes. Try again in {minutes} minutes.',
    review: 'draft',
  },
  'errors.otp_locked.one': {
    en: 'Too many wrong codes. Try again in {minutes} minute.',
    review: 'draft',
  },
  'errors.otp_cooldown': {
    en: 'Wait {seconds} seconds before asking for another code.',
    review: 'draft',
  },
  'errors.rate_limited.one': {
    en: 'Too many attempts. Try again in {minutes} minute.',
    review: 'draft',
  },
  'errors.rate_limited.many': {
    en: 'Too many attempts. Try again in {minutes} minutes.',
    review: 'draft',
  },
  'errors.service_unavailable': {
    en: 'Sign-in is briefly unavailable. Try again in a minute.',
    review: 'draft',
  },
  'errors.coa_required': {
    en: 'Enter your Council of Architecture registration number to continue.',
    review: 'draft',
  },
  'errors.category_inactive': {
    en: 'One of your choices is no longer offered. Choose another.',
    review: 'draft',
  },
  'errors.service_not_in_category': {
    en: 'Your categories changed. Review your services.',
    review: 'draft',
  },
  'errors.professional_profile_exists': {
    en: 'Your professional profile already exists.',
    review: 'draft',
  },
  'errors.role_required': {
    en: 'Switch to your professional role to do this.',
    review: 'draft',
  },
  'errors.deletion_already_pending': {
    en: 'Deletion is already requested for this account.',
    review: 'draft',
  },
  'errors.deletion_pending': {
    en: 'This account is scheduled for deletion. Contact Tatva support to keep it.',
    review: 'draft',
  },
  'errors.maintenance': { en: 'Tatva is being updated. Try again shortly.', review: 'draft' },
});
