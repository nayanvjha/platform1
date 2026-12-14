import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * SMC-17 AC-02 (founder colour rule, 30 Nov 2026): no new colour value. Every key of $type color
 * in tatva-tokens.json is pinned in a committed snapshot, so adding a colour fails here. Sizes,
 * densities and aliases may still be added. Changing the snapshot is a founder brand decision.
 */
type Node = { [k: string]: Node | unknown } & { $type?: string };
const tokens = JSON.parse(readFileSync(join(__dirname, 'tatva-tokens.json'), 'utf8')) as Node;
const snapshot = JSON.parse(
  readFileSync(join(__dirname, 'colour-keys.snapshot.json'), 'utf8'),
) as string[];

function colourKeys(o: Node, path: string[] = [], out: string[] = []): string[] {
  if (o.$type === 'color') {
    out.push(path.join('.'));
    return out;
  }
  for (const [k, v] of Object.entries(o)) {
    if (!k.startsWith('$') && v && typeof v === 'object') colourKeys(v as Node, [...path, k], out);
  }
  return out;
}

describe('colour keys (SMC-17)', () => {
  it('no colour key is added or removed', () => {
    expect(colourKeys(tokens).sort()).toEqual(snapshot);
  });
});
