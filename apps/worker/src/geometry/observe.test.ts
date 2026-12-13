import { scrubReportEvent } from '@tatva/core';
import { MANIFOLD_EXECUTOR_VERSION, MANIFOLD_WASM_SHA256 } from '@tatva/design';
import { describe, expect, it } from 'vitest';
import { manifoldWasmSha256, manifoldWasmVerified } from './executor/manifold';
import {
  STDERR_CAP_BYTES,
  executorStartupReport,
  geomFailureReport,
  stderrClass,
  truncateUtf8,
  type GeomFailureFacts,
} from './observe';

const base: GeomFailureFacts = {
  geometry_job_id: '6f1c1f53-6b0a-4a43-9a56-2f0f8f3c9a10',
  executor_id: 'manifold',
  executor_version: MANIFOLD_EXECUTOR_VERSION,
  compiler_version: 'c1',
  error_code: 'GEOMETRY_FAILED',
  exit_code: 4,
  timed_out: false,
  wall_ms: 120,
  peak_rss_kb: 40_000,
  rows: 2,
  proposal: true,
  source: 'executor',
  stderr: 'ManifoldError: shelf_2 "Asha study desk" is not manifold',
};

describe('AHS-P11.3 geom-eval failure report', () => {
  it('tags the run with capability, class, code, executor and timeout; ids and numbers in context', () => {
    const r = geomFailureReport(base)!;
    expect(r.message).toBe('geom-eval failed: GEOMETRY_FAILED');
    expect(r.tags).toEqual({
      job: 'geom-eval',
      capability: 'part_model',
      failure_class: 'geometry',
      error_code: 'GEOMETRY_FAILED',
      executor_id: 'manifold',
      executor_version: MANIFOLD_EXECUTOR_VERSION,
      timed_out: 'false',
    });
    expect(r.context).toEqual({
      geometry_job_id: base.geometry_job_id,
      compiler_version: 'c1',
      exit_code: 4,
      wall_ms: 120,
      peak_rss_kb: 40_000,
      rows: 2,
      source: 'executor',
      stderr_class: 'ManifoldError',
    });
  });

  it('never carries stderr text, part ids or names', () => {
    const text = JSON.stringify(geomFailureReport(base));
    expect(text).not.toContain('Asha');
    expect(text).not.toContain('shelf_2');
    expect(text).not.toContain('is not manifold');
  });

  it('a stand-alone preview is geom_eval; INTERNAL is the internal class; a timeout is tagged', () => {
    const r = geomFailureReport({
      ...base,
      proposal: false,
      error_code: 'INTERNAL',
      source: 'worker',
      stderr: null,
    })!;
    expect(r.tags.capability).toBe('geom_eval');
    expect(r.tags.failure_class).toBe('internal');
    expect(r.context.stderr_class).toBeNull();
    const t = geomFailureReport({ ...base, error_code: 'TIMED_OUT', timed_out: true })!;
    expect(t.tags).toMatchObject({ error_code: 'TIMED_OUT', timed_out: 'true' });
  });

  it('a cancelled job is not a failure and is never reported', () => {
    expect(geomFailureReport({ ...base, error_code: 'CANCELLED' })).toBeNull();
  });

  it('survives the shared Sentry scrubber (tags and contexts kept, extra dropped)', () => {
    const r = geomFailureReport(base)!;
    const event = scrubReportEvent({
      message: r.message,
      tags: r.tags,
      contexts: { geometry: r.context },
      extra: { spec: '{"parts":[]}' },
    });
    expect(event.tags).toEqual(r.tags);
    expect(event.contexts).toEqual({ geometry: r.context });
    expect((event as { extra?: unknown }).extra).toBeUndefined();
  });
});

describe('AHS-P11.3 stderr handling', () => {
  it('cuts to 2 KB on a character boundary', () => {
    expect(STDERR_CAP_BYTES).toBe(2048);
    const long = 'é'.repeat(2_000); // 4,000 bytes
    const cut = truncateUtf8(long);
    expect(Buffer.byteLength(cut)).toBeLessThanOrEqual(2048);
    expect(cut).toBe('é'.repeat(1_024));
    expect(truncateUtf8('short')).toBe('short');
    expect(truncateUtf8('ab€', 4)).toBe('ab');
  });

  it('keeps only a plain error class', () => {
    expect(stderrClass('RangeError: invalid array length')).toBe('RangeError');
    expect(stderrClass('LimitPassed: table_1: 201 faces')).toBe('LimitPassed');
    expect(stderrClass('table_1: 201 faces')).toBe('unknown');
    expect(stderrClass('argv: --max-faces must be an integer')).toBe('unknown');
    expect(stderrClass('my desk: broke')).toBe('unknown');
    expect(stderrClass('')).toBe('unknown');
    expect(stderrClass(null)).toBe('unknown');
    expect(stderrClass('x'.repeat(5_000))).toBe('unknown');
  });
});

describe('AHS-P11.3 executor start-up report', () => {
  const facts = {
    executor_id: 'manifold' as const,
    executor_version: MANIFOLD_EXECUTOR_VERSION,
    expected_sha256: MANIFOLD_WASM_SHA256,
  };

  it('reports the id, version and checksum when it matches', () => {
    const r = executorStartupReport({ ...facts, wasm_sha256: MANIFOLD_WASM_SHA256 });
    expect(r).toMatchObject({ ok: true, level: 'info' });
    expect(r.context).toEqual({
      executor_id: 'manifold',
      executor_version: MANIFOLD_EXECUTOR_VERSION,
      wasm_sha256: MANIFOLD_WASM_SHA256,
      expected_sha256: MANIFOLD_WASM_SHA256,
    });
  });

  it('a mismatch is fatal with a message that names the runbook', () => {
    const r = executorStartupReport({ ...facts, wasm_sha256: '0'.repeat(64) });
    expect(r).toMatchObject({ ok: false, level: 'fatal' });
    expect(r.message).toContain('checksum mismatch');
    expect(r.message).toContain('docs/runbooks/geometry-executor.md');
    const missing = executorStartupReport({ ...facts, wasm_sha256: null });
    expect(missing).toMatchObject({ ok: false, level: 'fatal' });
    expect(missing.message).toContain('could not be read');
  });

  it('the installed wasm hashes to the pinned build', async () => {
    expect(await manifoldWasmSha256()).toBe(MANIFOLD_WASM_SHA256);
    expect(await manifoldWasmVerified()).toBe(true);
  });
});
