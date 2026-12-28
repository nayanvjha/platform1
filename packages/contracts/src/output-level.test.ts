import { describe, expect, it } from 'vitest';
import { DesignOutputStatus } from './design-status';
import {
  AI_PICTURE_FOOTER,
  OUTPUT_LEVEL_LABELS,
  OutputLevel,
  PlanVersionStatus,
  PLAN_NOT_CHECKED,
  OUTPUT_LEVEL_REASONS,
  planLabel,
  planLabelLines,
  outputLevel,
  outputLevelHint,
  outputLevelLabel,
} from './output-level';

describe('outputLevel (W1.01)', () => {
  it('a Tatva AI picture is level 1 whatever else is said', () => {
    for (const designStatus of DesignOutputStatus.options)
      for (const planStatus of PlanVersionStatus.options)
        expect(
          outputLevel({ madeWithAi: true, designStatus, planStatus, hasApproval: true }),
        ).toEqual({ output_level: 1, output_level_reason: 'Made with Tatva AI' });
  });

  it.each([
    ['visual_concept', 1],
    ['preliminary_design', 2],
    ['dimensioned_design', 2],
    ['auto_checked', 3],
    ['professionally_reviewed', 3],
    ['approved_for_production', 3],
  ] as const)('design status %s without an approval is level %i', (designStatus, level) => {
    expect(outputLevel({ designStatus }).output_level).toBe(level);
  });

  it.each([
    ['ai_generated', 2],
    ['user_edited', 2],
    ['rule_checked', 2],
    ['geometry_validated', 3],
    ['professionally_reviewed', 3],
    ['site_verified', 3],
    ['execution_approved', 3],
  ] as const)('plan status %s without an approval is level %i', (planStatus, level) => {
    expect(outputLevel({ planStatus }).output_level).toBe(level);
  });

  it('AC-03: professionally_reviewed with no approval is 3, "No professional approval recorded"', () => {
    expect(outputLevel({ planStatus: 'professionally_reviewed', hasApproval: false })).toEqual({
      output_level: 3,
      output_level_reason: 'No professional approval recorded',
    });
  });

  it('level 4 needs an approvals row', () => {
    expect(outputLevel({ planStatus: 'execution_approved', hasApproval: true })).toEqual({
      output_level: 4,
      output_level_reason: 'Professional approval recorded',
    });
    // An approval never lifts a lower status.
    expect(outputLevel({ planStatus: 'user_edited', hasApproval: true }).output_level).toBe(2);
  });

  it('AC-06: missing or unknown input is level 1 "Not checked", never higher', () => {
    expect(outputLevel({})).toEqual({ output_level: 1, output_level_reason: 'Not checked' });
    expect(outputLevel({ planStatus: null })).toEqual(outputLevel({}));
    expect(outputLevel({ planStatus: 'architect_says_ok', hasApproval: true }).output_level).toBe(
      1,
    );
  });

  it('the lower of a design and a plan level wins', () => {
    expect(
      outputLevel({ designStatus: 'visual_concept', planStatus: 'geometry_validated' })
        .output_level,
    ).toBe(1);
    expect(
      outputLevel({ designStatus: 'auto_checked', planStatus: 'user_edited' }).output_level,
    ).toBe(2);
  });

  it('never returns level 5 yet, and labels say Tatva AI, never bare AI', () => {
    expect(OutputLevel.safeParse(0).success).toBe(false);
    expect(OutputLevel.safeParse(6).success).toBe(false);
    expect(AI_PICTURE_FOOTER).toBe('Made with Tatva AI. Level 1: Visual idea only');
    for (const label of Object.values(OUTPUT_LEVEL_LABELS)) expect(label).not.toMatch(/—/);
  });
});

describe('PS-05 FR-7: sizes not measured', () => {
  it('a level 2 plan whose scale is not known never reads "Measured layout"', () => {
    for (const planStatus of ['ai_generated', 'user_edited', 'rule_checked'] as const) {
      const r = outputLevel({ planStatus, scaleKnown: false });
      expect(r).toEqual({
        output_level: 2,
        output_level_reason: 'Sizes not measured: scale not set',
      });
      expect(outputLevelLabel(r)).toBe('Level 2: Sizes not measured');
      expect(outputLevelLabel(r)).not.toContain('Measured layout');
      expect(outputLevelHint(r)).toContain('scale was never set');
    }
  });

  it('a known scale, or no scale input (older readers), keeps "Measured layout"', () => {
    for (const scaleKnown of [true, null, undefined]) {
      const r = outputLevel({ planStatus: 'user_edited', scaleKnown });
      expect(r.output_level_reason).toBe('Sizes are estimates or not checked');
      expect(outputLevelLabel(r)).toBe(OUTPUT_LEVEL_LABELS[2]);
    }
  });

  it('the level number never changes with the scale input', () => {
    for (const planStatus of PlanVersionStatus.options)
      expect(outputLevel({ planStatus, scaleKnown: false }).output_level).toBe(
        outputLevel({ planStatus }).output_level,
      );
  });
});

describe('PS-05 FR-8: the words every plan surface prints', () => {
  it('denies an approval only where it was read and none was found', () => {
    const at = { planStatus: 'professionally_reviewed', scaleKnown: true };
    expect(planLabel(at).output_level_reason).toBe(OUTPUT_LEVEL_REASONS.approvalUnread);
    expect(planLabel(at).hint).not.toContain('Not a professional review');
    expect(planLabel({ ...at, hasApproval: false }).output_level_reason).toBe(
      OUTPUT_LEVEL_REASONS.noApproval,
    );
    expect(planLabel({ ...at, hasApproval: true }).output_level).toBe(4);
  });

  it("a plan Tatva's rules have read is not told that nothing is checked", () => {
    const ruled = planLabel({ planStatus: 'rule_checked', scaleKnown: true });
    expect(ruled.output_level).toBe(2);
    expect(ruled.hint).toContain("Checked by Tatva's rules, not by a professional.");
    expect(ruled.hint).not.toContain('nothing is checked');
    expect(planLabel({ planStatus: 'user_edited', scaleKnown: true }).hint).toContain(
      'nothing is checked yet',
    );
    expect(planLabel({ planStatus: 'rule_checked', scaleKnown: false }).hint).toContain(
      'scale was never set',
    );
  });

  it('says the sizes were not measured at every level, and what was not checked', () => {
    const two = planLabel({ planStatus: 'user_edited', scaleKnown: false, version: 7 });
    expect(planLabelLines(two)).toEqual([
      'Level 2: Sizes not measured.',
      two.hint,
      'Plan version 7.',
      PLAN_NOT_CHECKED,
    ]);
    const three = planLabel({ planStatus: 'geometry_validated', scaleKnown: false });
    expect(planLabelLines(three)).toContain('Sizes not measured: scale not set.');
    expect(planLabel({ planStatus: 'user_edited', scaleKnown: true }).label).toBe(
      OUTPUT_LEVEL_LABELS[2],
    );
  });
});
