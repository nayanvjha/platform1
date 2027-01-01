import { describe, expect, it } from 'vitest';
import { settingChange } from './setting-change';

const flags = (overrides: Record<string, boolean>) => ({
  key: 'features.flags',
  value: { overrides },
});

describe('settingChange (QA-09 section 6)', () => {
  it('names each switch that changed, with its old and new value', () => {
    expect(settingChange(flags({ a: true, b: false }), flags({ a: true, b: true, c: false }))).toBe(
      'b: off to on, c: not set to off',
    );
  });
  it('says "not set" when a stored value is taken away', () => {
    expect(settingChange(flags({ a: true }), flags({}))).toBe('a: on to not set');
  });
  it('gives only the name of any other setting, never its value', () => {
    expect(settingChange({ key: 'ai.budget', value: 5 }, { key: 'ai.budget', value: 9 })).toBe(
      'ai.budget',
    );
    expect(settingChange(null, null)).toBeNull();
  });
});
