#!/usr/bin/env node
/**
 * QA-08 FR-6 (AI-Q10): every place that shows a Tatva AI concept says "Tatva AI concept, not
 * measured", from the one shared constant. Reads source only. A surface is a file and the code that
 * must draw the words there; drawing them is what counts, so an import alone does not pass.
 *
 *   node scripts/qa/label-scan.mjs            prints one row per surface, exits 1 when one is missing
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const LABEL = 'Tatva AI concept, not measured';
const web = 'apps/web/src/components';
const phone = 'apps/mobile/src/components';
const pdf = 'apps/worker/src/exports';

/** [surface, file, what draws the words] */
export const SURFACES = [
  ['result (phone)', `${phone}/ai-workspace/DesignCanvas.tsx`, /<HonestyLabel kind="ai_concept"/],
  ['result (web)', `${web}/ai-workspace/DesignCanvas.tsx`, /<HonestyLabel kind="ai_concept"/],
  ['share card (phone)', `${phone}/ai-workspace/SaveShareSheet.tsx`, /\{aiConceptLabelLine\(/],
  ['share card (web)', `${web}/ai-workspace/SaveShareDialog.tsx`, /=\{aiConceptLabelLine\(/],
  [
    'saved concept (phone)',
    `${phone}/projects/HubSelections.tsx`,
    /<HonestyLabel kind="ai_concept"/,
  ],
  [
    'saved concept (web)',
    `${web}/member/FromTatvaAi.tsx`,
    /<HonestyLabel\s[^>]*kind="ai_concept"\s+line=\{aiConceptLabelLine\(/,
  ],
  ['PNG export, one picture', `${pdf}/redesign-png.ts`, /[^{,\s]\s*aiConceptLabelLine\(madeAt\)/],
  [
    'PNG export, before and after',
    `${pdf}/redesign-png.ts`,
    /pairFooterText = [^`]*`[^`]*\$\{aiConceptLabelLine\(madeAt\)\}`/,
  ],
  ['PDF export, moodboard', `${pdf}/canvas-footer.ts`, /hasAi \? AI_LABEL/],
  ['PDF export, board', `${pdf}/board-pdf.ts`, /\['Made with Tatva AI', AI_CONCEPT_LABEL\]/],
  ['PDF export, design specification', `${pdf}/spec-pdf.ts`, /`[^`]*\$\{AI_CONCEPT_LABEL\}/],
  [
    'public share page, design',
    `${web}/sharing/RoomShareView.tsx`,
    /<HonestyLabel kind="ai_concept" line=\{aiConceptLabelLine\(/,
  ],
  [
    'public share page, moodboard',
    'apps/web/src/app/site/shared/canvas/[token]/page.tsx',
    /<HonestyLabel kind="ai_concept"/,
  ],
  // No Tatva AI concept is ever offered for a portfolio; a downloaded one has the words in the picture.
  [
    'portfolio entry (none is offered)',
    'apps/api/src/modules/portfolio/import-rules.ts',
    /f\.purpose === 'project_evidence' &&[\s\S]*!f\.declaredAi/,
  ],
];

/** The words themselves: each constant the surfaces draw must still say them. */
export const WORDS = [
  [
    'AI_CONCEPT_LABEL',
    'packages/contracts/src/ai-label.ts',
    "AI_CONCEPT_LABEL = LABELS['labels.ai_concept.text'].en;",
  ],
  // UX-09: the words are kept once, in the copy catalogue.
  [
    'labels.ai_concept.text',
    'packages/contracts/src/copy/labels.ts',
    `'labels.ai_concept.text': {\n    en: '${LABEL}'`,
  ],
  ['TATVA_AI_LABEL', 'packages/core/src/scene/outside.ts', `TATVA_AI_LABEL = '${LABEL}'`],
];

export function scan(read) {
  const code = (file) => {
    try {
      // Comments say things the screen does not.
      return read(file)
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|\s)\/\/.*$/gm, '$1');
    } catch {
      return '';
    }
  };
  return [
    ...SURFACES.map(([surface, file, draws]) => ({ surface, file, ok: draws.test(code(file)) })),
    ...WORDS.map(([name, file, words]) => ({
      surface: `the words of ${name}`,
      file,
      ok: code(file).includes(words),
    })),
  ];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = new URL('../../', import.meta.url);
  const rows = scan((f) =>
    readFileSync(new URL(encodeURI(f).replace(/\[/g, '%5B').replace(/\]/g, '%5D'), root), 'utf8'),
  );
  for (const r of rows) console.log(`${r.ok ? 'ok     ' : 'MISSING'} ${r.surface}  ${r.file}`);
  const missing = rows.filter((r) => !r.ok).length;
  console.log(`${rows.length - missing} of ${rows.length} say "${LABEL}"`);
  process.exit(missing ? 1 : 0);
}
