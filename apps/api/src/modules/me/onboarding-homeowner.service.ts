import { Inject, Injectable } from '@nestjs/common';
import type {
  OnboardingHomeownerRequest,
  OnboardingHomeownerResult,
  OnboardingHomeownerState,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { HomeProjectsService } from '../home-projects/home-projects.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { answersFrom, briefChange, storedIntent } from './onboarding-homeowner.rules';

/** The first project's name; the member can rename it (UX-07). */
export const FIRST_PROJECT_NAME = 'My home';

type Runner = DbHandle['db'] | Tx;

interface ProjectRow {
  id: string;
  request_brief: unknown;
}

/**
 * UX-05: the first intent and the first project. Finishing twice, or at the same moment from two
 * requests, still makes one project: the member's row is locked first and the project is looked for
 * again under that lock. "The same project" for a later change is the oldest live one the member
 * owns, one that is not archived first.
 */
@Injectable()
export class OnboardingHomeownerService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly projects: HomeProjectsService,
    private readonly flags: FeatureFlagsService,
  ) {}

  async state(userId: string): Promise<OnboardingHomeownerState> {
    await this.assertOn();
    const db = this.handle.db;
    await this.assertHomeowner(db, userId);
    const profile = await this.profile(db, userId);
    const own = await this.ownProject(db, userId);
    const [shared] = own
      ? [own]
      : ((await db.execute(sql`
          SELECT hp.id FROM project_members m
            JOIN home_projects hp ON hp.id = m.project_id AND hp.deleted_at IS NULL
           WHERE m.user_id = ${userId} AND m.status = 'active'
           LIMIT 1`)) as unknown as { id: string }[]);
    const completed = profile.completed;
    return {
      needed: !completed && !shared,
      completed,
      project_id: own?.id ?? null,
      intent: storedIntent(profile.intent),
      answers: answersFrom(own?.request_brief),
    };
  }

  async complete(
    userId: string,
    body: OnboardingHomeownerRequest,
  ): Promise<OnboardingHomeownerResult> {
    await this.assertOn();
    await this.projects.assertOn();
    return this.handle.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`);
      await this.assertHomeowner(tx, userId);
      const projectId =
        (await this.ownProject(tx, userId))?.id ??
        (await this.projects.insertProject(tx, userId, { name: FIRST_PROJECT_NAME }));
      const { set, clear } = briefChange(body);
      if (Object.keys(set).length > 0 || clear.length > 0) {
        const kept = clear.reduce(
          (acc, key) => sql`(${acc} - ${key}::text)`,
          sql`coalesce(request_brief, '{}'::jsonb)`,
        );
        await tx.execute(sql`
          UPDATE home_projects
             SET request_brief = ${kept} || ${JSON.stringify(set)}::jsonb, last_activity_at = now()
           WHERE id = ${projectId} AND owner_user_id = ${userId}`);
      }
      await tx.execute(sql`
        INSERT INTO homeowner_profiles (user_id, primary_intent, onboarding_completed_at)
        VALUES (${userId}, ${body.intent}, now())
        ON CONFLICT (user_id) DO UPDATE SET
          primary_intent = EXCLUDED.primary_intent,
          onboarding_completed_at =
            coalesce(homeowner_profiles.onboarding_completed_at, EXCLUDED.onboarding_completed_at)`);
      // These steps replace the area step, so it is not asked again (the web welcome reads this).
      await tx.execute(sql`
        UPDATE users SET homeowner_onboarded_at = coalesce(homeowner_onboarded_at, now())
         WHERE id = ${userId}`);
      return { project_id: projectId, landing: body.intent };
    });
  }

  private assertOn() {
    return this.flags.assertOn('mvx_onboarding_intent');
  }

  private async assertHomeowner(runner: Runner, userId: string): Promise<void> {
    const held = (await runner.execute(sql`
      SELECT 1 FROM user_roles WHERE user_id = ${userId} AND role = 'homeowner'`)) as unknown as unknown[];
    if (held.length === 0) throw new ApiError('ROLE_NOT_HELD');
  }

  private async profile(runner: Runner, userId: string) {
    const [row] = (await runner.execute(sql`
      SELECT primary_intent, onboarding_completed_at IS NOT NULL AS completed
        FROM homeowner_profiles WHERE user_id = ${userId}`)) as unknown as {
      primary_intent: string | null;
      completed: boolean;
    }[];
    return { intent: row?.primary_intent ?? null, completed: row?.completed === true };
  }

  private async ownProject(runner: Runner, userId: string): Promise<ProjectRow | null> {
    const [row] = (await runner.execute(sql`
      SELECT id, request_brief FROM home_projects
       WHERE owner_user_id = ${userId} AND deleted_at IS NULL
       ORDER BY (archived_at IS NOT NULL), created_at, id
       LIMIT 1`)) as unknown as ProjectRow[];
    return row ?? null;
  }
}
