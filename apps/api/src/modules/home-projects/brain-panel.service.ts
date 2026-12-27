import { Inject, Injectable } from '@nestjs/common';
import {
  bandOfPaise,
  BudgetDecision,
  PlanBrief,
  type BrainPanel,
  type ResolvePanelConflict,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import type { Runner } from '../conversations/conversation-views';
import { answersFrom } from '../me/onboarding-homeowner.rules';
import { AiSelectionsService } from '../projects/ai-selections.service';
import { projectAccess } from '../projects/project-access';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import {
  budgetConflicts,
  buildPanel,
  decisionText,
  type PanelInput,
  type PanelQuote,
  type PanelSelection,
} from './brain-panel.rules';
import { ProjectBrainService } from './project-brain.service';
import { readRequestBrief } from './project-context.service';

const DECISIONS_MAX = 20;
const json = (v: unknown): unknown => (typeof v === 'string' ? JSON.parse(v) : v);
const readDecisions = (stored: unknown): BudgetDecision[] => {
  const r = z.array(BudgetDecision).safeParse(json(stored) ?? []);
  return r.success ? r.data : [];
};

/**
 * INT-07 FR-4 to FR-7: `GET /home-projects/:id/brain-panel` and `POST .../resolve`, behind
 * `features.mvx_brain_panel`. A route of its own, so the Brain read installed apps parse strictly is
 * unchanged. The Brain's gate and access check run first (a stranger gets 404).
 */
@Injectable()
export class BrainPanelService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly brain: ProjectBrainService,
    private readonly features: FeatureFlagsService,
    private readonly audit: AuditService,
    private readonly chosen: AiSelectionsService,
  ) {}

  async read(actor: UserActor, id: string): Promise<BrainPanel> {
    if (!(await this.features.isOn('mvx_brain_panel'))) throw new ApiError('FEATURE_OFF');
    const { input: brain, role } = await this.brain.gather(actor, id);
    const db = this.handle.db;
    const pro = role === 'professional';
    const edits = role === 'owner' || role === 'editor';
    const [kept, quotes, selections, notes, remembered, sharedBrief] = await Promise.all([
      this.kept(db, id),
      this.quotes(db, actor.userId, id),
      pro ? [] : this.selected(id),
      role === 'owner' ? this.notes(actor.userId, id) : [],
      brain.remembered === null || pro ? null : this.remembered(actor.userId, id),
      pro ? this.shared(actor.userId, id) : null,
    ]);
    const input: PanelInput = {
      brain,
      role,
      requestBrief: edits ? kept.requestBrief : null,
      statedCity: edits ? kept.city : null,
      selections,
      notes,
      quotes,
      budgetDecisions: role === 'owner' ? kept.decisions : [],
      remembered,
      sharedBrief,
    };
    return buildPanel(input);
  }

  /** FR-5: the owner's answer. Keeping the quote moves the budget band to the one that holds it. */
  async resolve(actor: UserActor, id: string, body: ResolvePanelConflict): Promise<BrainPanel> {
    if (!(await this.features.isOn('mvx_brain_panel'))) throw new ApiError('FEATURE_OFF');
    await this.handle.db.transaction(async (tx) => {
      await projectAccess(tx, actor.userId, id, 'owner', { lock: true, missing: 'NOT_FOUND' });
      const kept = await this.kept(tx, id);
      const quotes = await this.quotes(tx, actor.userId, id);
      const conflict = budgetConflicts(
        quotes,
        kept.requestBrief?.budget_band ?? null,
        kept.decisions,
      ).find((c) => c.key === body.key);
      if (!conflict) {
        // The same answer sent twice changes nothing.
        if (kept.decisions.some((d) => d.key === body.key && d.keep === body.keep)) return;
        throw new ApiError('NOT_FOUND');
      }
      const total = quotes.find((q) => q.job_id === conflict.job_id)!.total_paise;
      const next: BudgetDecision[] = [
        ...kept.decisions,
        {
          key: conflict.key,
          keep: body.keep,
          text: decisionText(conflict, body.keep),
          at: new Date().toISOString(),
        },
      ].slice(-DECISIONS_MAX);
      await tx.execute(sql`
        UPDATE home_projects SET budget_decisions = ${JSON.stringify(next)}::jsonb
         WHERE id = ${id}`);
      if (body.keep === 'b')
        await tx.execute(sql`
          UPDATE home_projects
             SET request_brief = coalesce(request_brief, '{}'::jsonb)
                 || jsonb_build_object('budget_band', ${bandOfPaise(total)}::text)
           WHERE id = ${id}`);
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: actor.userId },
        action: 'project.budget_conflict_resolved',
        entityType: 'home_project',
        entityId: id,
        after: { key: conflict.key, keep: body.keep },
      });
    });
    return this.read(actor, id);
  }

  private async kept(run: Runner, id: string) {
    const [row] = (await run.execute(sql`
      SELECT request_brief, budget_decisions FROM home_projects WHERE id = ${id}`)) as unknown as {
      request_brief: unknown;
      budget_decisions: unknown;
    }[];
    return {
      requestBrief: readRequestBrief(row?.request_brief),
      city: (await this.features.isOn('mvx_onboarding_intent'))
        ? answersFrom(row?.request_brief).city
        : null,
      decisions: readDecisions(row?.budget_decisions),
    };
  }

  /** The newest answered or waiting quote of each job where the reader is one of its two people. */
  private async quotes(run: Runner, userId: string, id: string): Promise<PanelQuote[]> {
    if (!(await this.features.isOn('project_management'))) return [];
    const rows = (await run.execute(sql`
      SELECT p.id AS job_id, coalesce(p.professional_name, pr.display_name, 'Professional')
               AS professional_name,
             e.version, e.status::text AS status, e.quote_number,
             -- An answered quote counts the fee agreed with it.
             e.total_paise + coalesce((SELECT o.total_paise
                FROM project_estimate_fee_choices c
                JOIN project_estimate_fee_options o ON o.project_id = c.project_id
                 AND o.version = c.version AND o.option_key = c.option_key
               WHERE c.project_id = p.id AND c.version = e.version AND c.kind = 'accepted'
               ORDER BY c.at DESC LIMIT 1), 0) AS total_paise,
             (SELECT count(*) FROM project_milestones m
               WHERE m.project_id = p.id AND m.status <> 'withdrawn')::int AS milestones,
             (SELECT count(*) FROM project_milestones m
               WHERE m.project_id = p.id AND m.status = 'confirmed')::int AS confirmed
        FROM projects p
        JOIN professionals pr ON pr.id = p.professional_id
        JOIN LATERAL (SELECT * FROM project_estimates x
                       WHERE x.project_id = p.id AND x.status IN ('sent', 'accepted', 'declined')
                       ORDER BY x.version DESC LIMIT 1) e ON true
       WHERE p.home_project_id = ${id} AND p.status <> 'cancelled'
         AND (p.homeowner_user_id = ${userId} OR pr.user_id = ${userId})
       ORDER BY p.updated_at DESC, p.id LIMIT 50`)) as unknown as (Omit<
      PanelQuote,
      'total_paise'
    > & { total_paise: string })[];
    return rows.map((r) => ({ ...r, total_paise: Number(r.total_paise) }));
  }

  private async selected(id: string): Promise<PanelSelection[]> {
    const [held, chosen] = await Promise.all([
      this.selections(id),
      this.chosen.chosenProducts(id),
    ]);
    return held.map((s) => (chosen.has(s.id) ? { ...s, chosen: true } : s));
  }

  private async selections(id: string): Promise<PanelSelection[]> {
    if (!(await this.features.isOn('project_spine'))) return [];
    return (await this.handle.db.execute(sql`
      SELECT a.id, CASE WHEN a.kind = 'product' THEN 'product' ELSE 'concept' END AS kind,
             -- A row a moodboard links has no title of its own: it is called what it points at.
             coalesce(nullif(btrim(a.title), ''), nullif(btrim(cp.name), ''),
                      nullif(btrim(dp.title), ''), nullif(btrim(d.title), ''),
                      CASE WHEN a.kind = 'product' THEN 'Product' ELSE 'Concept' END) AS title,
             (a.made_with_ai OR a.kind IN ('redesign_version', 'ai_output')) AS made_with_ai
        FROM project_assets a
        LEFT JOIN catalogue_products cp ON cp.id = a.catalogue_product_id
        LEFT JOIN redesign_versions rv ON rv.id = a.redesign_version_id
        LEFT JOIN design_projects dp ON dp.id = rv.project_id AND dp.deleted_at IS NULL
        LEFT JOIN studio_designs d ON d.id = a.studio_design_id
       WHERE a.project_id = ${id} AND a.deleted_at IS NULL
         AND a.kind IN ('studio_design', 'redesign_version', 'ai_output', 'product')
       ORDER BY a.created_at DESC, a.id LIMIT 60`)) as unknown as PanelSelection[];
  }

  private async notes(userId: string, id: string) {
    return (await this.handle.db.execute(sql`
      SELECT i.id, i.board_id, i.item_note AS text
        FROM board_items i JOIN boards b ON b.id = i.board_id
       WHERE b.owner_user_id = ${userId} AND b.deleted_at IS NULL AND i.item_note IS NOT NULL
         AND EXISTS (SELECT 1 FROM project_assets a
                      WHERE a.project_id = ${id} AND a.kind = 'board'
                        AND a.board_id = b.id AND a.deleted_at IS NULL)
       ORDER BY i.created_at DESC, i.id LIMIT 40`)) as unknown as PanelInput['notes'];
  }

  private async remembered(userId: string, id: string): Promise<number> {
    const [r] = (await this.handle.db.execute(sql`
      SELECT count(*)::int AS n FROM design_project_memory m
        JOIN design_projects p ON p.id = m.project_id
       WHERE p.home_project_id = ${id} AND p.owner_user_id = ${userId}
         AND p.kind = 'workspace' AND p.deleted_at IS NULL
         AND m.removed_at IS NULL AND m.approved_by_member`)) as unknown as { n: number }[];
    return r!.n;
  }

  /** The brief the owner put in the share record of a conversation with this professional. */
  private async shared(userId: string, id: string): Promise<PlanBrief | null> {
    const [r] = (await this.handle.db.execute(sql`
      SELECT s.brief FROM enquiry_project_shares s
        JOIN conversations c ON c.id = s.conversation_id
        JOIN professionals pr ON pr.id = c.professional_id AND pr.user_id = ${userId}
       WHERE s.project_id = ${id} AND s.brief IS NOT NULL
       ORDER BY s.shared_at DESC, s.id LIMIT 1`)) as unknown as { brief: unknown }[];
    const brief = PlanBrief.safeParse(json(r?.brief));
    return brief.success ? brief.data : null;
  }
}
