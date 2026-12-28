import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * PS-02: every place that turns millimetres into words, counted per file. A new one fails here: give
 * it `shownUnits` (or `isUnscaled`) when it reads the plan's own geometry, so an unscaled plan shows
 * no figure, then record the count. Sizes a person typed, or a product's own, need no gate.
 */
const APPS = join(__dirname, '..', '..', '..', '..');
const ROOTS = [
  'web/src/components/plan-studio',
  'mobile/src/components/plans',
  'mobile/src/components/plan-edit',
  'mobile/src/components/plan-review',
  'mobile/src/lib',
];
const CALL = /(?<!function )\b(len|lenBoth|area|areaText|roomSize|lengthWords)\(/g;

/** Calls per file, as last reviewed. */
const KNOWN: Record<string, number> = {
  'mobile/src/components/plans/PlanView2D.tsx': 1,
  'mobile/src/lib/plan-conversation.ts': 2,
  'mobile/src/lib/plan-review.ts': 2,
  'mobile/src/lib/plan-view-model.ts': 2,
  'web/src/components/plan-studio/BriefWizard.tsx': 10,
  'web/src/components/plan-studio/Canvas2D.tsx': 4,
  'web/src/components/plan-studio/CeilingHeightField.tsx': 1,
  'web/src/components/plan-studio/ChangePreview.tsx': 5,
  'web/src/components/plan-studio/Editor.tsx': 3,
  'web/src/components/plan-studio/ExampleHomes.tsx': 1,
  'web/src/components/plan-studio/FurniturePanels.tsx': 4,
  'web/src/components/plan-studio/FurniturePicker.tsx': 2,
  'web/src/components/plan-studio/Inspector.tsx': 9,
  'web/src/components/plan-studio/KitchenConfigurator.tsx': 2,
  'web/src/components/plan-studio/LevelPartInspector.tsx': 3,
  'web/src/components/plan-studio/SitePanel.tsx': 1,
  'web/src/components/plan-studio/SiteSetup.tsx': 6,
  'web/src/components/plan-studio/WardrobeConfigurator.tsx': 2,
  'web/src/components/plan-studio/WetAreasPanel.tsx': 4,
  'web/src/components/plan-studio/a11y/describe.ts': 4,
  'web/src/components/plan-studio/a11y/names.ts': 5,
  'web/src/components/plan-studio/a11y/outline.ts': 8,
  'web/src/components/plan-studio/canvas/ActiveLayer.tsx': 7,
  'web/src/components/plan-studio/canvas/AnnotationLayer.tsx': 3,
  'web/src/components/plan-studio/canvas/OpenSpace.tsx': 1,
  'web/src/components/plan-studio/canvas/SiteLayer.tsx': 2,
  'web/src/components/plan-studio/canvas/StaticLayer.tsx': 5,
  'web/src/components/plan-studio/conversation/LineEditor.tsx': 1,
  'web/src/components/plan-studio/conversation/understanding.ts': 1,
  'web/src/components/plan-studio/editor3d/ObjectInspector3D.tsx': 10,
  'web/src/components/plan-studio/editor3d/PartOpsPanel.tsx': 1,
  'web/src/components/plan-studio/editor3d/clearance-overlay.ts': 2,
  'web/src/components/plan-studio/editor3d/inspector3d.ts': 3,
  'web/src/components/plan-studio/editor3d/measure3d.ts': 1,
  'web/src/components/plan-studio/editor3d/part-ops.ts': 5,
  'web/src/components/plan-studio/format.ts': 5,
  'web/src/components/plan-studio/furniture-copy.ts': 5,
  'web/src/components/plan-studio/pack/summary.ts': 2,
  'web/src/components/plan-studio/selected-actions.ts': 1,
  'web/src/components/plan-studio/site-form.ts': 2,
  'web/src/components/plan-studio/tape-words.ts': 3,
};

function counts(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const root of ROOTS)
    for (const name of readdirSync(join(APPS, root), { recursive: true, encoding: 'utf8' })) {
      if (!/\.tsx?$/.test(name) || /\.test\.|test-/.test(name)) continue;
      const file = join(APPS, root, name);
      if (root === 'mobile/src/lib' && !/plan/.test(name)) continue;
      const n = readFileSync(file, 'utf8')
        .split('\n')
        .filter((l) => !/^\s*(\/\/|\*|\/\*|import )/.test(l))
        .join('\n')
        .match(CALL)?.length;
      if (n) out[relative(APPS, file)] = n;
    }
  return out;
}

describe('PS-02 surfaces that print a size', () => {
  it('are all known', () => {
    expect(counts()).toEqual(KNOWN);
  });
});
