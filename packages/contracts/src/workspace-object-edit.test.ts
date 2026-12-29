import { describe, expect, it } from 'vitest';
import {
  EMPTY_OBJECT_DRAFT,
  answerLost,
  findObject,
  lockFor,
  objectEditBody,
  objectEditDone,
  objectEditMissing,
  objectEditRefusal,
  productCategoryOf,
  productWords,
  sameObjectEdit,
  type ObjectEditDraft,
  objectName,
} from './workspace-object-edit';
import { EditRegionRequest } from './workspace';

const ID = '00000000-0000-4000-8000-000000000001';
const press = { base_version_id: ID, nonce: 'n'.repeat(20) };
const sofa: ObjectEditDraft = {
  ...EMPTY_OBJECT_DRAFT,
  verb: 'replace',
  words: ' dark green velvet sofa ',
  label: 'sofa',
  selection: { kind: 'segment', segment_run_id: ID, label: 'sofa' },
};

describe('AI-05 locks', () => {
  it('match an object by the thing it is, not by a word in its name', () => {
    const locks = [{ element: 'lighting' }, { element: 'red armchair' }, { element: 'flooring' }];
    expect(lockFor('table lamp', locks)).toBe('lighting');
    expect(lockFor('armchair', locks)).toBe('red armchair');
    expect(lockFor('floor', locks)).toBe('flooring');
    expect(lockFor('table', locks)).toBeNull();
    expect(lockFor('lamp table', locks)).toBeNull();
    expect(lockFor('bookshelves', [{ element: 'storage' }])).toBe('storage');
    expect(lockFor('sofa', [])).toBeNull();
  });
});

describe('AI-05 FR-2 a listed product as words', () => {
  it('says its name and what it is made of, within the limit, and no maker', () => {
    expect(productWords({ name: 'Walnut sofa', materials: ['solid_wood', 'fabric'] })).toBe(
      'Walnut sofa, in solid wood and fabric',
    );
    expect(productWords({ name: 'Rug', materials: [] })).toBe('Rug');
    expect(productWords({ name: 'x'.repeat(300), materials: [] })).toHaveLength(200);
  });
  it('opens on the kind of thing being replaced', () => {
    expect(productCategoryOf('sofa')).toBe('sofa');
    expect(productCategoryOf('coffee table')).toBe('coffee_table');
    expect(productCategoryOf('ceiling fan')).toBeNull();
    expect(productCategoryOf(null)).toBeNull();
  });
});

describe('AI-05 a typed name', () => {
  it('writes a found TV in capitals', () => {
    expect(objectName('tv unit')).toBe('TV unit');
    expect(objectName('sofa')).toBe('Sofa');
  });

  const found = ['sofa', 'coffee table', 'side table', 'plant'].map((label) => ({ label }));
  it('finds the one object it means, and never guesses between two', () => {
    expect(findObject('The Sofa', found)).toBe('sofa');
    expect(findObject('remove the plants', found)).toBe('plant');
    expect(findObject('coffee table', found)).toBe('coffee table');
    expect(findObject('table', found)).toBeNull();
    expect(findObject('piano', found)).toBeNull();
    expect(findObject('  ', found)).toBeNull();
  });
});

describe('AI-05 the press', () => {
  it('is a preview with the words a member reads, and nothing while something is missing', () => {
    const body = objectEditBody(sofa, press);
    expect(EditRegionRequest.parse(body)).toMatchObject({
      kind: 'replace',
      instruction: 'Replace the sofa with dark green velvet sofa',
      preview: true,
    });
    expect(objectEditBody({ ...sofa, words: ' ' }, press)).toBeNull();
    expect(objectEditBody({ ...sofa, selection: null }, press)).toBeNull();
    expect(objectEditMissing({ ...sofa, words: '', referenceId: ID })).toBeNull();
    expect(objectEditMissing({ ...sofa, words: '', verb: 'remove' })).toBeNull();
    expect(objectEditDone({ ...sofa, verb: 'remove' })).toBe('Object removed: sofa');
  });
  it('is the same edit only when nothing but the key differs', () => {
    const a = objectEditBody(sofa, press)!;
    expect(sameObjectEdit(a, { ...a, nonce: 'm'.repeat(20) })).toBe(true);
    expect(sameObjectEdit(a, objectEditBody({ ...sofa, words: 'chair' }, press)!)).toBe(false);
  });
  it('may have been taken after no answer or a server fault, never after a clear refusal', () => {
    expect(answerLost({ status: 0, code: '' })).toBe(true);
    expect(answerLost({ status: 502, code: 'UNKNOWN' })).toBe(true);
    expect(answerLost({ status: 503, code: 'AI_DISABLED' })).toBe(false);
    expect(answerLost({ status: 409, code: 'INVALID_STATE' })).toBe(false);
  });
  it('says a lock and a full chain in plain words', () => {
    const r = (reason: string) => objectEditRefusal({ code: 'INVALID_STATE', details: { reason } });
    expect(r('locked_part')?.text).toBe(
      'You chose to keep this part. Take it out of your kept parts to change it.',
    );
    expect(r('edit_chain_full')?.chainFull).toBe(true);
    expect(r('locked_whole')?.text).toContain('chose to keep a part');
    expect(r('locked_light')?.text).toBe(
      'You chose to keep the lighting. Take it out of your kept parts to change the light.',
    );
    expect(r('other')).toBeNull();
  });
});
