import { Inject, Injectable } from '@nestjs/common';
import {
  PROJECT_CONTEXT_AI_TEXT_MAX,
  PROJECT_CONTEXT_VERSION,
  READING_ROOM_LABELS,
  type BrainEvidence,
  type ProjectContext,
  type ProjectContextAudience,
  type ProjectContextLine,
  type ProjectContextLinks,
  type ProjectContextRoom,
  ProjectRequestBrief,
  type ProjectRole,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { containsAddress } from '@tatva/core';
import { areaAbout, redactPersonal, simpleUnits } from '@tatva/design';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { answersFrom } from '../me/onboarding-homeowner.rules';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { buildBrain, ProjectBrainService, type BrainInput } from './project-brain.service';

const MM2_PER_SQFT = 92_903.04;
const IDS_MAX = 50;
const LINES_MAX = 60;

type Linked = NonNullable<ProjectContext['linked']>;

/** Everything one context read gathered, before an audience's limits are applied. */
export interface ContextInput {
  brain: BrainInput;
  role: ProjectRole;
  requestBrief: ProjectRequestBrief | null;
  /** UX-05: the city typed at onboarding, when the plan requirements name none. */
  statedCity?: string | null;
  /** Null: not read, because the reader is not the owner. */
  styles: string[] | null;
  linked: Linked;
}

/**
 * Text that carries a way to find or reach a person: a phone number or an email (the rule every
 * design prompt already uses), a pincode, or the words of a street address.
 */
const ADDRESS =
  /(?<!\d)[1-9]\d{2}\s?\d{3}(?!\d)|\b(?:flat|house|plot|door|shop|villa|h)\s*\.?\s*(?:(?:no|number)\b|#)|\b(?:street|road|marg|gali|lane|nagar|colony|sector|apartments?|society)\b/i;
export function carriesContact(text: string): boolean {
  return redactPersonal(text) !== text || ADDRESS.test(text) || containsAddress(text);
}

/**
 * The stored answers, key by key: one value this server cannot read (a later release wrote it) is
 * left out and the rest still prefill. Null when nothing readable is there.
 */
export function readRequestBrief(stored: unknown): ProjectRequestBrief | null {
  const raw: unknown = typeof stored === 'string' ? JSON.parse(stored) : stored;
  if (typeof raw !== 'object' || raw === null) return null;
  const kept = Object.entries(raw as Record<string, unknown>).filter(
    ([k, v]) => k in ProjectRequestBrief.shape && ProjectRequestBrief.safeParse({ [k]: v }).success,
  );
  return kept.length > 0 ? ProjectRequestBrief.parse(Object.fromEntries(kept)) : null;
}

const mayEdit = (role: ProjectRole) => role === 'owner' || role === 'editor';

/** INT-01: the context for one audience. Pure, so the limits are tested without a database. */
export function buildContext(
  input: ContextInput,
  audience: ProjectContextAudience,
): ProjectContext {
  const ai = audience === 'tatva_ai';
  const brain = buildBrain(input.brain);
  const scene = input.brain.plan?.scene ?? null;
  const typeOf = new Map(scene?.rooms.map((r) => [r.id, r.type]) ?? []);
  const units = scene ? simpleUnits(scene.display_units) : 'imperial';

  const rooms = brain.rooms.flatMap((r): ProjectContextRoom[] => {
    const type = typeOf.get(r.key);
    if (!type) return [];
    const area = r.floor_area_mm2;
    const sqft = area === null ? 0 : Math.round(area / MM2_PER_SQFT);
    return [
      {
        ...(ai ? {} : { id: r.key }),
        name: ai ? READING_ROOM_LABELS[type] : r.text.slice(0, 120),
        type,
        ...(area !== null && sqft > 0
          ? { size_label: areaAbout(area, units).slice(0, 80), area_sqft: sqft }
          : {}),
        evidence: r.evidence,
      },
    ];
  });

  // For Tatva AI a line that could identify or locate someone is left out whole, not patched.
  const lines = (list: { text: string; evidence: BrainEvidence }[]): ProjectContextLine[] =>
    list
      .filter((l) => !ai || !carriesContact(l.text))
      .slice(0, LINES_MAX)
      .map((l) => ({
        text: ai ? l.text.slice(0, PROJECT_CONTEXT_AI_TEXT_MAX) : l.text,
        evidence: l.evidence,
      }));
  const decisions = lines(brain.decisions.map((d) => ({ text: d.label, evidence: d.evidence })));
  const open = lines(
    brain.attention.map((a) => {
      // A room's own name can be a person's name ("Aryan's room").
      const type = a.kind === 'room_no_size' ? typeOf.get(a.key.slice('room:'.length)) : undefined;
      const text =
        ai && a.kind === 'room_no_size'
          ? `A ${type ? READING_ROOM_LABELS[type] : 'room'} has no size yet`
          : a.text;
      return { text, evidence: a.evidence };
    }),
  );

  const kept = mayEdit(input.role) ? input.requestBrief : null;
  const city =
    input.brain.requirements?.city ?? (mayEdit(input.role) ? (input.statedCity ?? null) : null);
  const cityOk = city !== null && (!ai || !carriesContact(city));
  const place = {
    ...(cityOk ? { city: city.slice(0, 120) } : {}),
    ...(kept?.pincode ? { pincode_area: kept.pincode.slice(0, 3) } : {}),
  };
  const { pincode: _pincode, locality_id: _locality, ...plain } = kept ?? {};
  const requestBrief = ai ? plain : kept;
  const counts = (l: ProjectContextLinks): ProjectContextLinks =>
    ai ? { count: l.count, ids: [] } : l;

  return {
    context_version: PROJECT_CONTEXT_VERSION,
    project: {
      ...(ai ? {} : { id: input.brain.project.id, name: input.brain.project.name }),
      kind: 'project',
    },
    ...(Object.keys(place).length > 0 ? { place } : {}),
    ...(requestBrief && Object.keys(requestBrief).length > 0
      ? { request_brief: requestBrief }
      : {}),
    ...(scene ? { rooms } : {}),
    ...(input.styles && input.styles.length > 0 ? { style_hints: input.styles.slice(0, 20) } : {}),
    linked: {
      boards: counts(input.linked.boards),
      concepts: counts(input.linked.concepts),
      plans: counts(input.linked.plans),
      products: counts(input.linked.products),
    },
    decisions,
    open_questions: open,
    sources: [
      ...brain.sources,
      ...(kept ? (['request_brief'] as const) : []),
      ...(input.styles ? (['interests'] as const) : []),
      'links',
    ],
    generated_at: input.brain.generatedAt,
  };
}

/**
 * INT-01: `GET /home-projects/:id/context`. The Brain's own gate and access check run first
 * (`features.plan_studio`, then `view`; a stranger gets 404). `tatva_ai` is for the owner and
 * editors only and answers anyone else the same 404. No new store, no model.
 */
@Injectable()
export class ProjectContextService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly brain: ProjectBrainService,
    private readonly features: FeatureFlagsService,
  ) {}

  async read(
    actor: UserActor,
    id: string,
    audience: ProjectContextAudience,
  ): Promise<ProjectContext> {
    const { input, role } = await this.brain.gather(actor, id);
    if (audience === 'tatva_ai' && !mayEdit(role)) throw new ApiError('NOT_FOUND');
    const [linked, kept, styles] = await Promise.all([
      this.linked(id),
      mayEdit(role) ? this.kept(id) : null,
      role === 'owner' ? this.styles(actor.userId) : null,
    ]);
    return buildContext(
      {
        brain: input,
        role,
        requestBrief: kept?.requestBrief ?? null,
        statedCity: kept?.city ?? null,
        styles,
        linked,
      },
      audience,
    );
  }

  /** The project's live links, newest first, as `GET /home-projects/:id/assets` lists them. */
  private async linked(id: string): Promise<Linked> {
    const [spine, plansOn] = await Promise.all([
      this.features.isOn('project_spine'),
      this.features.isOn('plan_generation'),
    ]);
    const rows = (await this.handle.db.execute(sql`
      SELECT 'boards' AS k, board_id::text AS id, created_at AS at FROM project_assets
       WHERE ${spine} AND project_id = ${id} AND deleted_at IS NULL AND kind = 'board'
      UNION ALL
      SELECT 'concepts', id::text, created_at FROM project_assets
       WHERE ${spine} AND project_id = ${id} AND deleted_at IS NULL
         AND kind IN ('redesign_version', 'ai_output')
      UNION ALL
      SELECT 'products', id::text, created_at FROM project_assets
       WHERE ${spine} AND project_id = ${id} AND deleted_at IS NULL AND kind = 'product'
      UNION ALL
      SELECT 'plans', id::text, updated_at FROM home_plans
       WHERE ${plansOn} AND project_id = ${id} AND deleted_at IS NULL
       ORDER BY at DESC, id`)) as unknown as { k: keyof Linked; id: string }[];
    const of = (k: keyof Linked): ProjectContextLinks => {
      const ids = rows.filter((r) => r.k === k).map((r) => r.id);
      return { count: ids.length, ids: ids.slice(0, IDS_MAX) };
    };
    return {
      boards: of('boards'),
      concepts: of('concepts'),
      plans: of('plans'),
      products: of('products'),
    };
  }

  /**
   * The answers kept on the project: "Update my project too" (HZ-09 FR-2) and, while
   * `mvx_onboarding_intent` is on, the city typed at onboarding (UX-05).
   */
  private async kept(
    id: string,
  ): Promise<{ requestBrief: ProjectRequestBrief | null; city: string | null }> {
    const [row] = (await this.handle.db.execute(sql`
      SELECT request_brief FROM home_projects WHERE id = ${id}`)) as unknown as {
      request_brief: unknown;
    }[];
    const requestBrief = readRequestBrief(row?.request_brief);
    if (!(await this.features.isOn('mvx_onboarding_intent'))) return { requestBrief, city: null };
    return { requestBrief, city: answersFrom(row?.request_brief).city };
  }

  /** Styles the member picked themselves (`chosen`), never one guessed from behaviour. */
  private async styles(userId: string): Promise<string[]> {
    const rows = (await this.handle.db.execute(sql`
      SELECT key FROM user_interests
       WHERE user_id = ${userId} AND axis = 'style' AND source = 'chosen' AND weight > 0
       ORDER BY key LIMIT 20`)) as unknown as { key: string }[];
    return rows.map((r) => r.key);
  }
}
