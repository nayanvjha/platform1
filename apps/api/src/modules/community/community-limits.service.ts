import { Injectable } from '@nestjs/common';
import { askOpen, CommunityLimitsSetting, type QuestionStats } from '@tatva/contracts';
import { sql } from 'drizzle-orm';
import type { Tx } from '../../common/database/transaction';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';

/** PT-09: the one settings row of limits, and the answer-rate rule read against it. */
@Injectable()
export class CommunityLimitsService {
  constructor(private readonly settings: SettingsService) {}

  async get(): Promise<CommunityLimitsSetting> {
    const s = SETTING.communityLimits;
    return (await this.settings.getOptional(s.key, s.schema)) ?? CommunityLimitsSetting.parse({});
  }

  /** FR-8, from the figures the worker keeps: may this professional still be asked? */
  async askOpen(runner: Pick<Tx, 'execute'>, professionalId: string): Promise<boolean> {
    const [stats] = (await runner.execute(sql`
      SELECT sample, answered FROM professional_question_stats
       WHERE professional_id = ${professionalId}`)) as unknown as QuestionStats[];
    return askOpen(stats ?? null, await this.get());
  }
}
