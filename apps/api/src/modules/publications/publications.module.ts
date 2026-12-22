import { Module } from '@nestjs/common';
import { PublicationsController } from './publications.controller';
import { PublicationsService } from './publications.service';

/** PT-08: publishing with rights (switches `mvx_publish_v2` and `mvx_member_publish`, off). */
@Module({ controllers: [PublicationsController], providers: [PublicationsService] })
export class PublicationsModule {}
