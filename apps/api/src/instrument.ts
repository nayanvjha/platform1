import * as Sentry from '@sentry/node';
import { releaseName } from '@tatva/core';
import { scrubSentryEvent } from './common/logging/sentry-scrub';

/**
 * Sentry initialises before anything else loads. Only 5xx errors are captured (by the
 * exception filter); no request bodies, headers or user data are sent.
 */
const dsn = process.env.SENTRY_DSN;
if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.APP_ENV,
    release: releaseName(process.env),
    sendDefaultPii: false,
    tracesSampleRate: 0,
    beforeSend: scrubSentryEvent,
  });
}
