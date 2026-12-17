import { Inject, Injectable } from '@nestjs/common';
import { type AccessibilityPrefs, DEFAULT_ACCESSIBILITY_PREFS } from '@tatva/contracts';
import { type DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { FeatureFlagsService } from '../settings/feature-flags.service';

/**
 * SMC-29: the member's accessibility choices, one row per account (migration 0192). The account is
 * always the signed-in one; no id is ever taken from the request. While
 * `smc_accessibility_settings` is off both routes answer 404 and saved rows are kept.
 */
@Injectable()
export class AccessibilityService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    private readonly features: FeatureFlagsService,
  ) {}

  private async assertOn(): Promise<void> {
    if (!(await this.features.isOn('smc_accessibility_settings'))) throw new ApiError('NOT_FOUND');
  }

  async get(userId: string): Promise<AccessibilityPrefs> {
    await this.assertOn();
    const rows = (await this.db.db.execute(sql`
      SELECT text_step, motion, contrast, haptics, autoplay
        FROM accessibility_preferences WHERE user_id = ${userId}`)) as unknown as AccessibilityPrefs[];
    const row = rows[0];
    return row ? { ...row } : { ...DEFAULT_ACCESSIBILITY_PREFS };
  }

  async put(userId: string, p: AccessibilityPrefs): Promise<AccessibilityPrefs> {
    await this.assertOn();
    await this.db.db.execute(sql`
      INSERT INTO accessibility_preferences (user_id, text_step, motion, contrast, haptics, autoplay)
      VALUES (${userId}, ${p.text_step}, ${p.motion}, ${p.contrast}, ${p.haptics}, ${p.autoplay})
      ON CONFLICT (user_id) DO UPDATE SET
        text_step = EXCLUDED.text_step, motion = EXCLUDED.motion, contrast = EXCLUDED.contrast,
        haptics = EXCLUDED.haptics, autoplay = EXCLUDED.autoplay`);
    return this.get(userId);
  }
}
