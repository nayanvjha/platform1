import { describe, expect, it } from 'vitest';
import { IDEA_SOURCE_LABEL, ideaSourceLabel, type IdeaSourceFacts } from './idea-source';

const none: IdeaSourceFacts = {
  declaredAi: null,
  provenanceLabelsOn: true,
  aiEdited: false,
  licensed: false,
  portfolioRightsConfirmed: false,
};

describe('ideaSourceLabel (PT-03 FR-2)', () => {
  it('follows the priority table', () => {
    const all: IdeaSourceFacts = {
      declaredAi: 'tatva_ai',
      provenanceLabelsOn: true,
      aiEdited: true,
      licensed: true,
      portfolioRightsConfirmed: true,
    };
    expect(ideaSourceLabel(all)).toEqual({ code: 'tatva_ai', label: 'Made with Tatva AI' });
    expect(ideaSourceLabel({ ...all, declaredAi: 'other_tool' }).code).toBe('other_tool');
    expect(ideaSourceLabel({ ...all, declaredAi: 'other_tool_edited' }).code).toBe(
      'other_tool_edited',
    );
    expect(ideaSourceLabel({ ...all, declaredAi: null }).code).toBe('ai_edited');
    expect(ideaSourceLabel({ ...all, declaredAi: null, aiEdited: false }).code).toBe(
      'licensed_photo',
    );
    expect(ideaSourceLabel({ ...all, declaredAi: null, aiEdited: false, licensed: false })).toEqual(
      { code: 'real_project', label: 'Real project' },
    );
  });

  it('never says "Real project" without a published portfolio project with rights', () => {
    expect(ideaSourceLabel(none)).toEqual({ code: 'not_stated', label: 'Source not stated' });
  });

  it('a Tatva AI concept is labelled even while the provenance switch is off', () => {
    const r = ideaSourceLabel({
      ...none,
      declaredAi: 'tatva_ai',
      provenanceLabelsOn: false,
      portfolioRightsConfirmed: true,
    });
    expect(r.code).toBe('tatva_ai');
  });

  it('another tool, with its label off, is never "Real project"', () => {
    const r = ideaSourceLabel({
      ...none,
      declaredAi: 'other_tool',
      provenanceLabelsOn: false,
      portfolioRightsConfirmed: true,
    });
    expect(r.code).toBe('not_stated');
  });

  it('the new labels are short, and none uses bare wording for Tatva AI', () => {
    for (const code of ['ai_edited', 'licensed_photo', 'real_project', 'not_stated'] as const) {
      expect(IDEA_SOURCE_LABEL[code].length).toBeLessThanOrEqual(24);
    }
    expect(IDEA_SOURCE_LABEL.tatva_ai).toBe('Made with Tatva AI');
  });
});
