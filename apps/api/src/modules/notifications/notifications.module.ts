import { Module } from '@nestjs/common';
import { AccessibilityController } from './accessibility.controller';
import { AccessibilityService } from './accessibility.service';
import { DevicesService } from './devices.service';
import { MeNotificationsController } from './me-notifications.controller';
import { NoticeEmailService } from './notice-email.service';
import { NoticeSmsService } from './notice-sms.service';
import { NotificationService } from './notification.service';
import { NotificationsController } from './notifications.controller';
import { PreferencesService } from './preferences.service';
import { SmsStatusWebhookController } from './sms-status-webhook.controller';

@Module({
  controllers: [
    NotificationsController,
    MeNotificationsController,
    AccessibilityController,
    SmsStatusWebhookController,
  ],
  providers: [
    NotificationService,
    DevicesService,
    PreferencesService,
    AccessibilityService,
    NoticeEmailService,
    NoticeSmsService,
  ],
  exports: [NotificationService, DevicesService],
})
export class NotificationsModule {}
