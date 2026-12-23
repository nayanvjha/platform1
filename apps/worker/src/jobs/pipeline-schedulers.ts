import {
  badgesSwitchOn,
  communitySwitchOn,
  journeyNoticesOn,
  pipelineSwitchOn,
  type SqlRunner,
} from '@tatva/db';
import type { Queue } from 'bullmq';
import type { Sql } from 'postgres';
import { runnerOf } from '../media/portfolio-hook';
import { SCHEDULE } from '../queues';
import { LEAD_NUDGE_JOB } from './lead-nudge';
import { FOLLOW_NOTICE_JOB, QUESTION_EXPIRY_JOB, QUESTION_EXPIRY_PATTERN } from './question-expiry';
import { MILESTONE_DUE_JOB, MILESTONE_DUE_PATTERN } from './milestone-due';
import { REPLY_METRICS_JOB } from './reply-metrics';
import { TRUST_BADGES_JOB } from './trust-badges';
import {
  jobStartSwitchOn,
  WEEKLY_JOB_UPDATE_JOB,
  WEEKLY_JOB_UPDATE_PATTERN,
} from './weekly-job-update';

/**
 * HZ-10, HZ-11, PT-09: a scheduler lives in Valkey and outlasts the worker that made it, so these
 * schedules exist only while their switch is on. Off removes them and their next job: nothing is
 * queued under those names, and an older worker (which throws `unknown job`) sees none. Not a job
 * of its own, for the same reason.
 */
export const PIPELINE_SYNC_MS = 60_000;

const SWITCHED: {
  isOn: (run: SqlRunner) => Promise<boolean>;
  jobs: readonly (readonly [string, string])[];
}[] = [
  {
    isOn: pipelineSwitchOn,
    jobs: [
      [REPLY_METRICS_JOB, SCHEDULE.daily],
      [LEAD_NUDGE_JOB, SCHEDULE.hourly],
    ],
  },
  { isOn: badgesSwitchOn, jobs: [[TRUST_BADGES_JOB, SCHEDULE.daily]] },
  { isOn: journeyNoticesOn, jobs: [[MILESTONE_DUE_JOB, MILESTONE_DUE_PATTERN]] },
  { isOn: jobStartSwitchOn, jobs: [[WEEKLY_JOB_UPDATE_JOB, WEEKLY_JOB_UPDATE_PATTERN]] },
  {
    isOn: (run) => communitySwitchOn(run, 'mvx_photo_questions'),
    jobs: [[QUESTION_EXPIRY_JOB, QUESTION_EXPIRY_PATTERN]],
  },
  {
    isOn: (run) => communitySwitchOn(run, 'mvx_community_follows'),
    jobs: [[FOLLOW_NOTICE_JOB, SCHEDULE.hourly]],
  },
];

export async function syncPipelineSchedulers(sql: Sql, queue: Queue): Promise<void> {
  for (const group of SWITCHED) {
    const on = await sql.begin((tx) => group.isOn(runnerOf(tx)));
    for (const [name, pattern] of group.jobs) {
      if (!on) await queue.removeJobScheduler(name);
      else
        await queue.upsertJobScheduler(
          name,
          { pattern, tz: 'UTC' },
          { name, opts: { removeOnComplete: 100, removeOnFail: 500 } },
        );
    }
  }
}
