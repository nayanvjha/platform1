import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { scene } from '@tatva/core';
import { DECLARED_AI_COPY, type DeclaredAi } from '@tatva/contracts';

vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers()) }));
const { DeclaredAiLabel } = await import('./DeclaredAiLabel');
const { LayersPanel } = await import('../canvas/LayersPanel');
const { readDocument } = await import('../canvas/canvas-client');
const { readIdea } = await import('@/lib/web-ideas');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
const text = (value: DeclaredAi | null | undefined) =>
  renderToStaticMarkup(<DeclaredAiLabel value={value} />)
    .replace(/&#x27;/g, "'")
    .replace(/<[^>]*>/g, ' ');

describe('SMC-07 C: what a picture file says about AI, on the website', () => {
  it('says whose words they are, names Tatva AI in full, and never says "verified"', () => {
    expect(text('other_tool')).toContain('Made with AI by another tool');
    expect(text('other_tool')).toContain("This picture's file says AI was used.");
    expect(text('other_tool_edited')).toContain('Edited with AI by another tool');
    expect(text('tatva_ai')).toContain('Made with Tatva AI');
    expect(JSON.stringify(DECLARED_AI_COPY)).not.toMatch(/verif|guarantee|\u2014/i);
  });

  it('draws nothing when the file said nothing or the switch is off', () => {
    expect(text(null)).toBe('');
    expect(text(undefined)).toBe('');
  });

  it('the Layers list says it beside the picture', () => {
    const pic = (id: string, file_id: string): scene.SceneElement => ({
      id,
      type: 'image',
      parent_id: null,
      z: 0,
      x: 0,
      y: 0,
      w: 10,
      h: 10,
      rotation: 0,
      props: { file_id },
      locked: false,
      version: 1,
    });
    const out = renderToStaticMarkup(
      <LayersPanel
        sc={
          new Map([
            ['a', pic('a', 'f1')],
            ['b', pic('b', 'f2')],
          ])
        }
        selected={[]}
        canEdit={false}
        onSelect={() => undefined}
        onToggleHidden={() => undefined}
        apply={() => undefined}
        declared={new Map([['f1', 'other_tool']])}
      />,
    );
    expect(out.match(/Made with AI by another tool/g)).toHaveLength(1);
  });

  it('the pages and the canvas tell the server they can read it', async () => {
    const sent: Headers[] = [];
    vi.stubEnv('API_INTERNAL_URL', 'http://api.test');
    vi.stubGlobal(
      'fetch',
      vi.fn((_u: unknown, init?: RequestInit) => {
        sent.push(new Headers(init?.headers));
        return Promise.resolve(new Response('{}', { status: 404 }));
      }),
    );
    await readIdea('x');
    await readDocument('x');
    expect(sent).toHaveLength(2);
    for (const h of sent)
      expect(h.get('x-tatva-client-features')?.split(',')).toContain('declared_ai');
  });
});
