import type { OpenAPIRegistry, ResponseConfig } from '@asteasolutions/zod-to-openapi';
import { AccessibilityPrefs } from '../accessibility';
import { LastOpened, SetLastOpened } from '../last-opened';
import {
  Badges,
  InboxSummary,
  Device,
  DeviceList,
  MarkNotificationsRead,
  NotificationList,
  NotificationPreferences,
  NotificationsQuery,
  NoticeEmail,
  PreferencesQuery,
  RegisterDevice,
  SetNoticeEmail,
  SmsStatusAck,
  UpdatePreferences,
  VerifyNoticeEmail,
} from '../notifications';
import { z } from '../zod';

interface Helpers {
  error: (description: string) => ResponseConfig;
  requestIdHeader: Record<string, { schema: { type: 'string' }; description: string }>;
}

/**
 * P3 in-app notices and P11 push (08 §2.14, 827, 845, 865; P11-PLAN §5; MVP-D-115). Devices register
 * on Android and iPhone alike, with or without a push token; a token is never returned.
 */
export function registerNotifications(
  registry: OpenAPIRegistry,
  { error, requestIdHeader }: Helpers,
) {
  const list = registry.register('NotificationList', NotificationList);
  const device = registry.register('Device', Device);
  const prefs = registry.register('NotificationPreferences', NotificationPreferences);
  const badges = registry.register('Badges', Badges);
  const inboxSummary = registry.register('InboxSummary', InboxSummary);
  const noticeEmail = registry.register('NoticeEmail', NoticeEmail);
  const tags = ['Notifications'];
  const session = [{ session: [] }];
  const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
  const ok = (description: string, schema: z.ZodType) => ({
    description,
    headers: requestIdHeader,
    ...json(schema),
  });

  registry.registerPath({
    method: 'get',
    path: '/notifications',
    operationId: 'listNotifications',
    summary: 'The notification centre, newest first (A-13)',
    tags,
    security: session,
    request: { query: NotificationsQuery },
    responses: {
      200: ok('A page of notices with the unread count', list),
      401: error('Signed out'),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/notifications/read',
    operationId: 'markNotificationsRead',
    summary: 'Mark notices read, or all of them',
    tags,
    security: session,
    request: { body: json(MarkNotificationsRead) },
    responses: {
      204: { description: 'Marked', headers: requestIdHeader },
      400: error('VALIDATION_FAILED'),
      401: error('Signed out'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/me/devices',
    operationId: 'listDevices',
    summary: "The caller's installations with platform, version and whether a token is held",
    tags,
    security: session,
    responses: {
      200: ok('Devices', registry.register('DeviceList', DeviceList)),
      401: error('Signed out'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/me/devices',
    operationId: 'registerDevice',
    summary: 'Register this installation on every launch, with or without a push token',
    tags,
    security: session,
    request: { body: json(RegisterDevice) },
    responses: {
      200: ok('Registered or refreshed', device),
      400: error('VALIDATION_FAILED'),
      401: error('Signed out'),
      429: error('Rate limited (L-29)'),
    },
  });
  registry.registerPath({
    method: 'delete',
    path: '/me/devices/{id}',
    operationId: 'removeDevice',
    summary: 'Forget one of your devices',
    tags,
    security: session,
    request: { params: z.object({ id: z.uuid() }) },
    responses: {
      204: { description: 'Removed', headers: requestIdHeader },
      401: error('Signed out'),
      404: error('Not one of your devices'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/me/notification-preferences',
    operationId: 'getNotificationPreferences',
    summary:
      "Push groups, which are locked, and this phone's state (A-19); with channels=email also the email rows and the address state (W4.05); with channels=sms (or email,sms) also the SMS rows and the phone's last four digits (W4.06)",
    tags,
    security: session,
    request: { query: PreferencesQuery },
    responses: { 200: ok('The preferences', prefs), 401: error('Signed out') },
  });
  registry.registerPath({
    method: 'put',
    path: '/me/notification-preferences',
    operationId: 'updateNotificationPreferences',
    summary:
      'Turn the messages group on or off per channel (push when channel is left out); locked groups answer 422',
    tags,
    security: session,
    request: { body: json(UpdatePreferences) },
    responses: {
      200: ok('Saved', prefs),
      400: error('VALIDATION_FAILED'),
      401: error('Signed out'),
      403: error('ACCOUNT_SUSPENDED or DELETION_PENDING'),
      422: error('LOCKED_PREFERENCE'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/me/accessibility-preferences',
    operationId: 'getAccessibilityPreferences',
    summary:
      "The member's own accessibility choices (S-26, SMC-29); an account that never saved any gets the values that follow the device",
    tags,
    security: session,
    responses: {
      200: ok('The preferences', AccessibilityPrefs),
      401: error('Signed out'),
      404: error('The feature is switched off'),
    },
  });
  registry.registerPath({
    method: 'put',
    path: '/me/accessibility-preferences',
    operationId: 'updateAccessibilityPreferences',
    summary: "Replace the member's own accessibility choices",
    tags,
    security: session,
    request: { body: json(AccessibilityPrefs) },
    responses: {
      200: ok('Saved', AccessibilityPrefs),
      400: error('VALIDATION_FAILED'),
      401: error('Signed out'),
      403: error('ACCOUNT_SUSPENDED or DELETION_PENDING'),
      404: error('The feature is switched off'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/me/last-project',
    operationId: 'getLastProject',
    summary: 'The Project or Job the member opened last (INT-08); null when it cannot be continued',
    tags,
    security: session,
    responses: {
      200: ok('Where to continue', LastOpened),
      401: error('Signed out'),
      404: error('The feature is switched off'),
    },
  });
  registry.registerPath({
    method: 'put',
    path: '/me/last-project',
    operationId: 'setLastProject',
    summary: 'Remember the Project or Job the member just opened',
    tags,
    security: session,
    request: { body: json(SetLastOpened) },
    responses: {
      204: { description: 'Remembered', headers: requestIdHeader },
      400: error('VALIDATION_FAILED'),
      401: error('Signed out'),
      403: error('ACCOUNT_SUSPENDED or DELETION_PENDING'),
      404: error("Not the member's own, or the feature is switched off"),
    },
  });
  registry.registerPath({
    method: 'put',
    path: '/me/email',
    operationId: 'setNoticeEmail',
    summary:
      'Set the address notices go to and mail it a verification code (W4.05); 404 while email notices are off',
    tags,
    security: session,
    request: { body: json(SetNoticeEmail) },
    responses: {
      202: ok('A code is on its way; the address is pending until verified', noticeEmail),
      400: error('VALIDATION_FAILED'),
      401: error('Signed out'),
      403: error('ACCOUNT_SUSPENDED or DELETION_PENDING'),
      404: error('Email notices are off (no provider, D-RM-10)'),
      429: error('RATE_LIMITED'),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/me/email/verify',
    operationId: 'verifyNoticeEmail',
    summary: 'Verify the address with the code from the mail (W4.05)',
    tags,
    security: session,
    request: { body: json(VerifyNoticeEmail) },
    responses: {
      200: ok('Verified', noticeEmail),
      400: error('VALIDATION_FAILED: a wrong or expired code'),
      401: error('Signed out'),
      403: error('ACCOUNT_SUSPENDED or DELETION_PENDING'),
      404: error('Email notices are off (no provider, D-RM-10)'),
      429: error('RATE_LIMITED'),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/webhooks/msg91/sms-status',
    operationId: 'msg91SmsStatus',
    summary:
      'MSG91 SMS delivery report (W4.06): sets provider_status and delivered_at, or failed, on the SMS row with that request id; unknown ids are ignored',
    tags,
    request: {
      headers: z.object({ 'x-tatva-webhook-secret': z.string() }),
      body: {
        content: {
          'application/json': {
            schema: z.unknown().openapi({ description: 'The delivery report as MSG91 sends it' }),
          },
        },
      },
    },
    responses: {
      200: ok('Taken (also when no row matched)', SmsStatusAck),
      401: error('UNAUTHENTICATED: missing or wrong secret'),
      429: error('RATE_LIMITED'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/me/badges',
    operationId: 'getBadges',
    summary: 'Unread notices, unread messages and conversations with unread messages',
    tags,
    security: session,
    responses: { 200: ok('The counts', badges), 401: error('Signed out') },
  });
  registry.registerPath({
    method: 'get',
    path: '/me/inbox-summary',
    operationId: 'getInboxSummary',
    summary: 'Unread messages and unread updates for the web header bell (UX-08); cached 15 s',
    tags,
    security: session,
    responses: {
      200: ok('The counts', inboxSummary),
      401: error('Signed out'),
      404: error('The web member shell is off'),
    },
  });
}
