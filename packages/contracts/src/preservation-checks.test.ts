import { describe, expect, it } from 'vitest';
import {
  AiChecksSetting,
  ConceptChecks,
  EditChecks,
  PRESERVATION_PLACEHOLDER,
  PreservationSetting,
  conceptPreservation,
  withoutQuality,
} from './index';

/** AHS-P06.7: the preservation setting and the staff-only `checks.preservation` block. */

describe('ai.checks preservation', () => {
  it('the seeded value stays as stored and means off (no preservation block, no default)', () => {
    expect(AiChecksSetting.parse({ enabled: false })).toEqual({ enabled: false });
    expect(AiChecksSetting.parse({ enabled: false }).preservation).toBeUndefined();
  });

  it('staff may store a report block; the placeholder is off and parses', () => {
    expect(PreservationSetting.parse(PRESERVATION_PLACEHOLDER).mode).toBe('off');
    const report = { ...PRESERVATION_PLACEHOLDER, mode: 'report' as const };
    expect(AiChecksSetting.parse({ enabled: false, preservation: report }).preservation).toEqual(
      report,
    );
  });

  it('there is no automatic retry mode and no unknown field', () => {
    expect(
      AiChecksSetting.safeParse({
        enabled: false,
        preservation: { ...PRESERVATION_PLACEHOLDER, mode: 'retry_once' },
      }).success,
    ).toBe(false);
    expect(PreservationSetting.safeParse({ ...PRESERVATION_PLACEHOLDER, i04: 1 }).success).toBe(
      false,
    );
  });
});

describe('AI-02: the gate', () => {
  const gate = {
    verdict: 'drifted',
    reason: 'layout_changed',
    checked: ['room_lines'],
    mode: 'report',
    thresholds_version: PRESERVATION_PLACEHOLDER.thresholds_version,
    elapsed_ms: 12,
  } as const;

  it('block is a mode, with at most one more drawing', () => {
    const block = { ...PRESERVATION_PLACEHOLDER, mode: 'block' as const };
    expect(PreservationSetting.parse(block)).toEqual(block);
    expect(PreservationSetting.safeParse({ ...block, max_auto_retries: 0 }).success).toBe(true);
    expect(PreservationSetting.safeParse({ ...block, max_auto_retries: 2 }).success).toBe(false);
  });

  it('the owner reads words, never a value, the mode or the time it took', () => {
    const words = conceptPreservation({ size: true, preservation: { i01_f1: 0.4, gate } });
    expect(words).toEqual({
      verdict: 'drifted',
      reason: 'layout_changed',
      checked: ['room_lines'],
      thresholds_version: gate.thresholds_version,
    });
    const checks = { size: true, aspect: true, blank: true, unchanged: true };
    expect(ConceptChecks.safeParse({ ...checks, preservation: words }).success).toBe(true);
    for (const none of [null, {}, { preservation: null }, { preservation: { gate: {} } }])
      expect(conceptPreservation(none)).toBeNull();
  });
});

describe('member payloads never see checks.preservation', () => {
  const preservation = { i01_f1: 1 };

  it('an edit keeps current_moved: the strict EditChecks parses after the block is dropped', () => {
    const stored = { scope: 'local', outside_mask: null, current_moved: true, preservation };
    expect(EditChecks.safeParse(stored).success).toBe(false);
    const parsed = EditChecks.safeParse(withoutQuality(stored));
    expect(parsed.success && parsed.data.current_moved).toBe(true);
  });

  it('a concept keeps its checks with both staff blocks dropped', () => {
    const stored = {
      size: true,
      aspect: true,
      blank: true,
      unchanged: true,
      quality: {},
      preservation,
    };
    expect(ConceptChecks.safeParse(withoutQuality(stored)).success).toBe(true);
  });
});
