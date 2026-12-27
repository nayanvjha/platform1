import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TEMPLATE_COPY as C } from './template-copy';

/** MB-02 FR-7: the gallery's words live in one copy file, and no screen writes its own. */
const SCREENS = ['TemplateGallery', 'TemplatesPage', 'TemplatesPanel', 'PageSizeTiles'];

describe('the template words', () => {
  it.each(SCREENS)('%s takes its words from the copy file', (name) => {
    const code = readFileSync(new URL(`./${name}.tsx`, import.meta.url), 'utf8');
    expect(code).toContain("from './template-copy'");
    // Words between tags, on one line or on their own.
    expect(code.match(/>[A-Z][a-z]+[^<>{}()=;]*<\//g) ?? []).toEqual([]);
    expect(code.match(/^\s+[A-Z][a-z]+( [a-z]+)*\.?$/gm) ?? []).toEqual([]);
    expect(code.match(/(aria-label|placeholder|title)="[A-Z][^"]*"/g) ?? []).toEqual([]);
  });

  it('counts read right for one and for many', () => {
    expect(C.count(1)).toBe('1 template');
    expect(C.willFill(1, 0)).toBe('1 place will be filled. Nothing has changed yet.');
    expect(C.willFill(3, 1)).toBe(
      '3 places will be filled and 1 will stay as it is. Nothing has changed yet.',
    );
  });
});
