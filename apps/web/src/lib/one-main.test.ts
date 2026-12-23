import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * QA-07: a page has one main landmark, and its frame draws it (PublicShell, MemberShell, the staff
 * AdminShell). A page inside a frame that draws its own makes two. The plan editors and the design
 * workspace still name their working area this way; new pages must not.
 */
const SRC = join(__dirname, '..');
const ALLOWED = [
  'app/console/(auth)/layout.tsx',
  'app/console/error.tsx',
  'app/console/not-found.tsx',
  'app/global-error.tsx',
  'app/not-found.tsx',
  'components/admin/AdminShell.tsx',
  'components/ai-workspace/WorkspaceShell.tsx',
  'components/member/MemberShell.tsx',
  'components/plan-studio/Editor.tsx',
  'components/plan-studio/SimpleWorkspace.tsx',
  'components/plan-studio/conversation/ConversationScreen.tsx',
  'components/plan-studio/editor3d/EditorShell3D.tsx',
  'components/plan-studio/phone3d/Phone3DPage.tsx',
  'components/public/PublicShell.tsx',
];

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)],
  );

describe('one main landmark on a page', () => {
  it('only the frames and full-screen workspaces draw <main>', () => {
    const found = files(SRC)
      .filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx'))
      .filter((f) => /<main[\s>]/.test(readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')))
      .map((f) => relative(SRC, f))
      .sort();
    expect(found).toEqual([...ALLOWED].sort());
  });
});
