import { describe, expect, it } from 'vitest';
import {
  CheckQualification,
  ProfessionalExtras,
  ProfessionalExtrasSelf,
  SetProfessionalLogo,
  SetQualifications,
  SetRates,
} from './professional-extras';
import { ResubmitVerification, SubmitVerification } from './verification';

const ID = '7d0b8b1e-1c1a-4d2a-9a55-6f0f1f1f1f1f';
const diploma = { kind: 'diploma', title: 'Diploma in Interior Design' };
const rate = { basis: 'per_sqft', amount_min_paise: 12_000 };
const ok = (schema: { safeParse: (v: unknown) => { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;
const rules = (
  schema: { safeParse: (v: unknown) => { error?: { issues: { message: string }[] } } },
  value: unknown,
) => schema.safeParse(value).error?.issues.map((i) => i.message);

describe('professional extras: what may be sent', () => {
  it('takes at most 10 qualifications, each once, and no check from the owner', () => {
    expect(ok(SetQualifications, { items: [] })).toBe(true);
    expect(ok(SetQualifications, { items: Array.from({ length: 10 }, () => diploma) })).toBe(true);
    expect(ok(SetQualifications, { items: Array.from({ length: 11 }, () => diploma) })).toBe(false);
    expect(
      rules(SetQualifications, {
        items: [
          { id: ID, ...diploma },
          { id: ID, ...diploma },
        ],
      }),
    ).toEqual(['qualification_twice']);
    expect(ok(SetQualifications, { items: [{ ...diploma, checked: true }] })).toBe(false);
    for (const title of ['x', '    '])
      expect(ok(SetQualifications, { items: [{ ...diploma, title }] }), title).toBe(false);
    expect(ok(SetQualifications, { items: [{ ...diploma, year: 1949 }] })).toBe(false);
    expect(ok(SetQualifications, { items: [{ ...diploma, year: null, institution: null }] })).toBe(
      true,
    );
    expect(ok(SetQualifications, { items: [{ kind: 'award', title: 'Best' }] })).toBe(false);
  });

  it('takes at most 8 whole-paise prices, the highest never below the lowest', () => {
    expect(ok(SetRates, { items: Array.from({ length: 8 }, () => rate) })).toBe(true);
    expect(ok(SetRates, { items: Array.from({ length: 9 }, () => rate) })).toBe(false);
    expect(rules(SetRates, { items: [{ ...rate, amount_max_paise: 11_999 }] })).toEqual([
      'max_below_min',
    ]);
    expect(ok(SetRates, { items: [{ ...rate, amount_max_paise: 12_000 }] })).toBe(true);
    expect(ok(SetRates, { items: [{ ...rate, amount_max_paise: null, note: null }] })).toBe(true);
    for (const bad of [-1, 0.5, 10_000_000_001])
      expect(ok(SetRates, { items: [{ ...rate, amount_min_paise: bad }] }), String(bad)).toBe(
        false,
      );
    expect(ok(SetRates, { items: [{ ...rate, basis: 'per_month' }] })).toBe(false);
    expect(ok(SetRates, { items: [{ ...rate, note: 'n'.repeat(121) }] })).toBe(false);
  });

  it('takes a logo id or null, and a plain yes or no for a check', () => {
    expect(ok(SetProfessionalLogo, { file_id: null })).toBe(true);
    expect(ok(SetProfessionalLogo, {})).toBe(false);
    expect(ok(CheckQualification, { checked: true })).toBe(true);
    expect(ok(CheckQualification, {})).toBe(false);
  });
});

describe('professional extras: what is answered', () => {
  it('the public answer carries no id, staff name or check date of a qualification', () => {
    const shown = { ...diploma, institution: null, year: 2015, checked: true };
    const body = { logo: null, qualifications: [shown], rates: [] };
    expect(ok(ProfessionalExtras, body)).toBe(true);
    for (const extra of [{ id: ID }, { checked_by: 'A' }, { checked_at: 'x' }])
      expect(ok(ProfessionalExtras, { ...body, qualifications: [{ ...shown, ...extra }] })).toBe(
        false,
      );
    expect(ok(ProfessionalExtrasSelf, { ...body, qualifications: [], rate_bases: [] })).toBe(true);
  });
});

describe('the declaration on the submit bodies', () => {
  const document = { slot: 'photo_id', doc_type: 'gov_photo_id', file_id: ID };
  const submit = { documents: [document], references: [] };
  const resubmit = { documents: [{ replaces_document_id: ID, file_id: ID }], references: [] };
  it('is optional, so an installed app still submits', () => {
    for (const [schema, body] of [
      [SubmitVerification, submit],
      [ResubmitVerification, resubmit],
    ] as const) {
      expect(ok(schema, body)).toBe(true);
      expect(ok(schema, { ...body, declaration: { version: 'v1' } })).toBe(true);
      expect(ok(schema, { ...body, declaration: { version: '' } })).toBe(false);
      expect(ok(schema, { ...body, declaration: { version: 'v1', accepted: true } })).toBe(false);
    }
  });
});
