import type { GeometryErrorCode, GeometryExecutorId } from '@tatva/contracts';

/**
 * AHS-P11.3: what staff see of a `geom-eval` failure in Sentry, and the executor facts the worker
 * reports at start-up. Signals only (doc 27 section 10): ids, codes, numbers and the executor's
 * identity. Never the program, the part spec, part names or member text.
 *
 * The child's stderr can echo a part id or name (`manifold-child.mts` writes `<name>: <message>`
 * and some messages start with the part id), so it is reduced to its error class: the text before
 * the first colon when that is a PascalCase class name, else `unknown`. The 2 KB stderr cap the prompt
 * names is applied to that class as an outer bound; nothing longer than an identifier is sent.
 */
export const STDERR_CAP_BYTES = 2048;

/** Cuts a string to at most `cap` UTF-8 bytes without splitting a character. */
export function truncateUtf8(s: string, cap = STDERR_CAP_BYTES): string {
  const buf = Buffer.from(s, 'utf8');
  if (buf.byteLength <= cap) return s;
  let end = cap;
  // Step back over continuation bytes (10xxxxxx) so the cut lands on a character boundary.
  while (end > 0 && (buf[end]! & 0xc0) === 0x80) end--;
  return buf.subarray(0, end).toString('utf8');
}

/** The error class of a child's first stderr line (`RangeError: ...` gives `RangeError`). */
export function stderrClass(message: string | null | undefined): string {
  const head = truncateUtf8(message ?? '')
    .split(':', 1)[0]!
    .trim();
  // PascalCase letters only (`RangeError`, `ManifoldError`, `LimitPassed`): a part id such as
  // `table_1` or any lower-case word is never a class name and is never sent.
  return /^[A-Z][A-Za-z]{0,79}$/.test(head) ? head : 'unknown';
}

export interface GeomFailureFacts {
  geometry_job_id: string;
  executor_id: GeometryExecutorId;
  executor_version: string;
  compiler_version: string;
  error_code: GeometryErrorCode;
  exit_code: number | null;
  timed_out: boolean;
  wall_ms: number | null;
  peak_rss_kb: number | null;
  /** Rows this run served (one run serves every row of the same artefact). */
  rows: number;
  /** Whether a Tatva AI proposal preview was among them (`run_id` set). */
  proposal: boolean;
  /** Where the failure was decided: a fixed worker reason, or the executor's child. */
  source: 'worker' | 'executor';
  /** The child's first stderr line, when the executor failed (reduced to its class here). */
  stderr?: string | null;
}

export interface GeomFailureReport {
  message: string;
  tags: Record<string, string>;
  context: Record<string, string | number | boolean | null>;
}

/** R/20 section 6: a timeout or limit is still a geometry-class failure; INTERNAL is ours. */
export function geomFailureClass(code: GeometryErrorCode): 'geometry' | 'internal' {
  return code === 'INTERNAL' ? 'internal' : 'geometry';
}

/**
 * One Sentry event per failed `geom-eval` job. Tags are low-cardinality and searchable; the job id
 * and the measurements go in the `geometry` context (kept by the shared scrubber, which drops
 * `extra`). A cancelled job is not a failure and is never reported.
 */
export function geomFailureReport(f: GeomFailureFacts): GeomFailureReport | null {
  if (f.error_code === 'CANCELLED') return null;
  return {
    message: `geom-eval failed: ${f.error_code}`,
    tags: {
      job: 'geom-eval',
      capability: f.proposal ? 'part_model' : 'geom_eval',
      failure_class: geomFailureClass(f.error_code),
      error_code: f.error_code,
      executor_id: f.executor_id,
      executor_version: f.executor_version,
      timed_out: String(f.timed_out),
    },
    context: {
      geometry_job_id: f.geometry_job_id,
      compiler_version: f.compiler_version,
      exit_code: f.exit_code,
      wall_ms: f.wall_ms,
      peak_rss_kb: f.peak_rss_kb,
      rows: f.rows,
      source: f.source,
      stderr_class: f.source === 'executor' ? stderrClass(f.stderr) : null,
    },
  };
}

export interface ExecutorStartupFacts {
  executor_id: 'manifold';
  executor_version: string;
  /** SHA-256 of the installed `manifold.wasm`, or null when it could not be read. */
  wasm_sha256: string | null;
  expected_sha256: string;
}

export interface ExecutorStartupReport {
  ok: boolean;
  level: 'info' | 'fatal';
  message: string;
  context: Record<string, string | null>;
}

/**
 * Doc 27 section 10: the executor's identity at start-up, as a log line and Sentry context. A
 * checksum mismatch (or an unreadable wasm) is reported at the `fatal` level with a message that
 * names the fix. The worker process keeps running: it also sends email, push and media jobs, so
 * exiting would stop those too, and the executor already refuses every job while the check fails
 * (`manifold.ts` answers INTERNAL). See AHS-P11.3 decision 1.
 */
export function executorStartupReport(f: ExecutorStartupFacts): ExecutorStartupReport {
  const ok = f.wasm_sha256 !== null && f.wasm_sha256 === f.expected_sha256;
  return {
    ok,
    level: ok ? 'info' : 'fatal',
    message: ok
      ? `geometry executor ${f.executor_id} ${f.executor_version} checksum ok`
      : f.wasm_sha256 === null
        ? `geometry executor ${f.executor_id} ${f.executor_version}: manifold.wasm could not be read; every Manifold preview will fail INTERNAL. See docs/runbooks/geometry-executor.md, "Checksum mismatch".`
        : `geometry executor ${f.executor_id} ${f.executor_version}: manifold.wasm checksum mismatch; every Manifold preview will fail INTERNAL. See docs/runbooks/geometry-executor.md, "Checksum mismatch".`,
    context: {
      executor_id: f.executor_id,
      executor_version: f.executor_version,
      wasm_sha256: f.wasm_sha256,
      expected_sha256: f.expected_sha256,
    },
  };
}
