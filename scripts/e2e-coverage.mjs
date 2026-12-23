// Every web Playwright spec must run in CI. Fails when a file under apps/web/e2e is listed by no
// CI step, or when every test in it is skipped in every step that lists it (22 Dec 2026: the Tatva
// AI workspace specs ran nowhere and a keyboard fault went unnoticed).
//
// What runs comes from Playwright's own `--list`, with the env and arguments of each test step in
// .github/workflows/ci.yml. `--list` already marks file and `describe` level `test.skip` as skipped;
// skips inside a test body or `beforeEach` are read from the spec's source (bodyGates).
//
//   node scripts/e2e-coverage.mjs [--workflow <ci.yml>] [--web <apps/web with node_modules>]
//
// A job that runs only on the schedule counts, and its files are named in the output. A job or step
// that runs only by hand does not count: its files are "manual only, waiting to pass", named on
// every run without failing it. A file in no job at all fails.
// Limit: a `test.skip(({ isMobile }) => ...)` fixture gate is not evaluated, so a step that lists
// only phone projects could hide one; no step does that today.
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Specs that no CI job should run, each with why. Nothing else belongs here. */
export const ALLOWED = {
  'ahs-staging.spec.ts':
    'walks the deployed staging host with staging test numbers and writes to it; run by hand',
  'pro-registration.spec.ts':
    'registers on staging and needs a staging test number and code, which CI does not hold',
  'web-vitals.spec.ts':
    'timing under CPU throttling; only meaningful on a quiet machine (WEB_VITALS=1)',
};

/** Env names that change what Playwright lists; a developer's shell must not leak into the answer. */
const GATE_ENV =
  /(_E2E($|_)|^PLAN_|^WEB_VITALS$|^SMC_|^CANVAS_|^PRO_REG|^AHS_|^REAL_API|^CI$|_SHOTS$)/;

const TEST_COMMAND =
  /^((?:[A-Z][A-Z0-9_]*=[\w.-]*\s+)*)pnpm --filter @tatva\/web (?:exec playwright test|(?:run )?e2e)(?=\s|$)(.*)$/;
const MENTIONS_TESTS = /playwright(\s+|.*\s)test(\s|$)|@tatva\/web(\s+run)?\s+e2e(\s|$)/;

/** The matrix combinations of a job: list keys are crossed, `include` rows are added. */
export function matrixRows(matrix) {
  if (matrix === undefined) return [{}];
  if (typeof matrix === 'string') return [null]; // fromJSON(...): known only on the runner
  const { include, exclude, ...keys } = matrix;
  if (exclude) throw new Error('matrix.exclude is not handled');
  let rows = [{}];
  for (const [k, values] of Object.entries(keys)) {
    if (!Array.isArray(values)) return [null];
    rows = rows.flatMap((r) => values.map((v) => ({ ...r, [k]: v })));
  }
  if (include === undefined) return rows;
  if (!Array.isArray(include)) return [null];
  return Object.keys(keys).length ? [...rows, ...include] : include;
}

function fill(text, row) {
  return String(text).replace(/\$\{\{\s*matrix\.([\w-]+)\s*\}\}/g, (_, k) => {
    if (!row || !(k in row)) throw new Error(`matrix.${k} has no value`);
    return String(row[k]);
  });
}

/** Every Playwright test command in a workflow, once per matrix row. */
export function testRuns(workflow) {
  const runs = [];
  for (const [jobId, job] of Object.entries(workflow.jobs ?? {})) {
    for (const step of job.steps ?? []) {
      if (!step.run || !MENTIONS_TESTS.test(step.run)) continue;
      if (step.if === false) continue;
      const lines = String(step.run).replace(/\\\n/g, ' ').split(/\n|&&/);
      for (const line of lines.map((l) => l.trim())) {
        if (line.startsWith('#') || !MENTIONS_TESTS.test(line)) continue;
        for (const row of matrixRows(job.strategy?.matrix)) {
          const where = `${jobId}: ${step.name ?? line}`;
          const command = fill(line, row);
          const found = TEST_COMMAND.exec(command);
          if (!found || command.includes('${{'))
            throw new Error(`cannot read the test command in "${where}": ${command}`);
          const env = {};
          for (const [k, v] of Object.entries({ ...workflow.env, ...job.env, ...step.env })) {
            const value = GATE_ENV.test(k) ? fill(v, row) : String(v);
            if (GATE_ENV.test(k) && value.includes('${{') && !/_OUT|_DIR|_SHOTS$/.test(k))
              throw new Error(`cannot resolve ${k} in "${where}": ${value}`);
            env[k] = value.replace(/\$\{\{[^}]*\}\}/g, 'ci');
          }
          // `NAME=value` in front of a command wins over the step's env, as it does in the shell.
          for (const pair of found[1].trim().split(/\s+/).filter(Boolean)) {
            const [name, value] = pair.split(/=(.*)/s);
            env[name] = value;
          }
          const { args, shard } = splitArgs(found[2]);
          const conditions = [job.if, step.if].map((c) => String(c ?? ''));
          const manual = conditions.some(byHandOnly);
          const onlyScheduled =
            !manual && conditions.some((c) => c.includes("github.event_name == 'schedule'"));
          runs.push({ where, args, env, shard, manual, onlyScheduled });
        }
      }
    }
  }
  checkShards(runs);
  return runs;
}

/** True when an `if` can only hold in a run someone starts. `||` is not read: it counts as not. */
export function byHandOnly(condition) {
  if (condition.includes('||')) return false;
  return /github\.event_name == 'workflow_dispatch'|(?<![!\w.])inputs\./.test(condition);
}

/** The arguments that choose tests; how they are split or reported does not. */
export function splitArgs(text) {
  const words = (text.match(/'[^']*'|"[^"]*"|\S+/g) ?? []).map((w) =>
    w.replace(/^(['"])(.*)\1$/, '$2').replace(/^([^=]+=)(['"])(.*)\2$/, '$1$3'),
  );
  const args = [];
  let shard;
  for (let i = 0; i < words.length; i += 1) {
    const [flag, inline] = words[i].split(/=(.*)/s);
    if (flag === '--shard') shard = inline ?? words[(i += 1)];
    else if (flag === '--workers' || flag === '--reporter') {
      if (inline === undefined) i += 1;
    } else if (words[i] === '||' || words[i] === ';' || words[i] === '|') {
      throw new Error(`shell operator in a test command: ${text.trim()}`);
    } else args.push(words[i]);
  }
  return { args, shard };
}

/** Sharded commands count only when every part is run. */
export function checkShards(runs) {
  const groups = new Map();
  for (const run of runs) {
    if (!run.shard) continue;
    const key = JSON.stringify([run.args, run.env]);
    const [part, total] = run.shard.split('/').map(Number);
    const group = groups.get(key) ?? { where: run.where, total, parts: new Set() };
    if (group.total !== total) throw new Error(`mixed shard totals in "${run.where}"`);
    group.parts.add(part);
    groups.set(key, group);
  }
  for (const { where, total, parts } of groups.values())
    for (let i = 1; i <= total; i += 1)
      if (!parts.has(i)) throw new Error(`shard ${i}/${total} is never run: "${where}"`);
}

/** `test.skip(condition)` inside a test body or a beforeEach, with the source lines it covers. */
export function bodyGates(ts, source, name = 'spec.ts') {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
  const lineOf = (pos) => file.getLineAndCharacterOfPosition(pos).line + 1;
  const consts = new Map();
  for (const s of file.statements)
    if (ts.isVariableStatement(s))
      for (const d of s.declarationList.declarations)
        if (ts.isIdentifier(d.name) && d.initializer) consts.set(d.name.text, d.initializer);
  const gates = [];
  const callee = (n) => (ts.isCallExpression(n) ? n.expression.getText(file) : '');
  const visit = (node) => {
    if (/^test\.(skip|fixme)$/.test(callee(node)) && node.arguments.length) {
      const [condition] = node.arguments;
      let fn = node.parent;
      while (fn && !ts.isArrowFunction(fn) && !ts.isFunctionExpression(fn)) fn = fn.parent;
      const owner = fn?.parent;
      const kind = owner ? callee(owner) : '';
      // The body of a test covers that test; a beforeEach covers its describe block or file.
      let covered = null;
      if (/^test(\.only|\.slow)?$/.test(kind)) covered = owner;
      else if (kind === 'test.beforeEach') {
        let block = owner.parent;
        while (block && !/^test\.describe(\.\w+)?$/.test(callee(block))) block = block.parent;
        covered = block ?? file;
      }
      if (covered)
        gates.push({
          from: covered === file ? 1 : lineOf(covered.getStart(file)),
          to: lineOf(covered.getEnd()),
          condition,
          consts,
        });
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return gates;
}

/** true, false, or undefined when it depends on something only the running test knows. */
export function evaluate(ts, node, scope, seen = new Set()) {
  const next = (n) => evaluate(ts, n, scope, seen);
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node))
    return next(node.expression);
  const text = node.getText();
  const env = /^process\.env(?:\.(\w+)|\['(\w+)'\])$/.exec(text);
  if (env) return scope.env[env[1] ?? env[2]] ?? '';
  if (text === 'info.project.name') return scope.project;
  if (ts.isIdentifier(node)) {
    const init = scope.consts.get(node.text);
    if (!init || seen.has(node.text)) return undefined;
    return evaluate(ts, init, scope, new Set([...seen, node.text]));
  }
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
    const v = next(node.operand);
    return v === undefined ? undefined : !v;
  }
  if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind;
    const a = next(node.left);
    const b = next(node.right);
    const K = ts.SyntaxKind;
    if (op === K.AmpersandAmpersandToken) {
      if ((a !== undefined && !a) || (b !== undefined && !b)) return false;
      return a === undefined || b === undefined ? undefined : true;
    }
    if (op === K.BarBarToken || op === K.QuestionQuestionToken) {
      if (a || b) return true;
      return a === undefined || b === undefined ? undefined : false;
    }
    if (a === undefined || b === undefined) return undefined;
    if (op === K.EqualsEqualsEqualsToken) return a === b;
    if (op === K.ExclamationEqualsEqualsToken) return a !== b;
  }
  return undefined;
}

/** Specs that fail the rule, those waiting on a manual job, and tests that run in no job. */
export function verdict(files, tests, allowed = ALLOWED) {
  const uncovered = [];
  const waiting = [];
  const waitingTests = [];
  const skippedTests = [];
  const onlyScheduled = [];
  const stale = Object.keys(allowed).filter((f) => !files.includes(f));
  for (const file of files) {
    const mine = tests.filter((t) => t.file === file);
    const running = mine.filter((t) => t.runs);
    if (file in allowed) {
      if (running.length) stale.push(file);
      continue;
    }
    if (!running.length) {
      uncovered.push({
        file,
        why: mine.length ? 'every test is skipped wherever it is listed' : 'no CI step lists it',
      });
      continue;
    }
    const automatic = running.filter((t) => !t.manual);
    const lines = new Set(running.map((t) => t.line));
    for (const line of new Set(mine.map((t) => t.line)))
      if (!lines.has(line)) skippedTests.push(`${file}:${line}`);
    if (!automatic.length) {
      waiting.push(file);
      continue;
    }
    if (automatic.every((t) => t.onlyScheduled)) onlyScheduled.push(file);
    const covered = new Set(automatic.map((t) => t.line));
    for (const line of lines) if (!covered.has(line)) waitingTests.push(`${file}:${line}`);
  }
  return { uncovered, waiting, waitingTests, skippedTests, onlyScheduled, stale };
}

/** Every test of one `--list --reporter=json` report. */
export function listedTests(report) {
  const out = [];
  const walk = (suite) => {
    for (const spec of suite.specs ?? [])
      for (const t of spec.tests)
        out.push({
          file: spec.file,
          line: spec.line,
          project: t.projectName,
          skipped: t.expectedStatus === 'skipped',
        });
    (suite.suites ?? []).forEach(walk);
  };
  (report.suites ?? []).forEach(walk);
  return out;
}

export function specFiles(dir) {
  return readdirSync(dir, { recursive: true })
    .map((f) => String(f).split(path.sep).join('/'))
    .filter((f) => /\.(spec|test)\.[cm]?[jt]sx?$/.test(f))
    .sort();
}

function list(webDir, cli, run) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !GATE_ENV.test(k)));
  const done = spawnSync(
    process.execPath,
    [cli, 'test', ...run.args, '--list', '--reporter=json'],
    { cwd: webDir, env: { ...env, ...run.env }, encoding: 'utf8', maxBuffer: 1 << 28 },
  );
  let report;
  try {
    report = JSON.parse(done.stdout);
  } catch {
    throw new Error(`--list failed for "${run.where}":\n${done.stderr || done.stdout}`);
  }
  if (done.status !== 0 || report.errors?.length)
    throw new Error(
      `--list failed for "${run.where}":\n${JSON.stringify(report.errors)}\n${done.stderr}`,
    );
  return listedTests(report);
}

function main(argv) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const option = (name, fallback) => {
    const at = argv.indexOf(name);
    return at === -1 ? fallback : path.resolve(argv[at + 1]);
  };
  const webDir = option('--web', path.join(root, 'apps/web'));
  const workflowPath = option('--workflow', path.join(root, '.github/workflows/ci.yml'));
  const require = createRequire(path.join(webDir, 'package.json'));
  const ts = require('typescript');
  const cli = require.resolve('@playwright/test/cli');
  const runs = testRuns(require('yaml').parse(readFileSync(workflowPath, 'utf8')));
  const e2e = path.join(webDir, 'e2e');

  const gatesOf = new Map();
  const gates = (file) => {
    if (!gatesOf.has(file))
      gatesOf.set(file, bodyGates(ts, readFileSync(path.join(e2e, file), 'utf8'), file));
    return gatesOf.get(file);
  };
  const listed = new Map();
  const tests = [];
  for (const run of runs) {
    const key = JSON.stringify([run.args, run.env]);
    if (!listed.has(key)) listed.set(key, list(webDir, cli, run));
    for (const t of listed.get(key)) {
      const gated = gates(t.file).some(
        (g) =>
          t.line >= g.from &&
          t.line <= g.to &&
          Boolean(
            evaluate(ts, g.condition, { env: run.env, project: t.project, consts: g.consts }),
          ),
      );
      tests.push({
        ...t,
        runs: !t.skipped && !gated,
        manual: run.manual,
        onlyScheduled: run.onlyScheduled,
      });
    }
  }

  const files = specFiles(e2e);
  const result = verdict(files, tests);
  console.log(`${files.length} web spec files, ${runs.length} test commands in the workflow.`);
  const show = (title, rows) => {
    if (rows.length) console.log(`\n${title} (${rows.length}):\n  ${rows.join('\n  ')}`);
  };
  show(
    'Allowed to run nowhere',
    Object.entries(ALLOWED).map(([f, why]) => `${f}: ${why}`),
  );
  show('Run only on the schedule, not on pull requests', result.onlyScheduled);
  show('Manual only, waiting to pass', result.waiting);
  show('Single tests that run only by hand, waiting to pass', result.waitingTests);
  show('Single tests skipped in every step (not a failure)', result.skippedTests);
  show(
    'NOT RUN IN CI',
    result.uncovered.map((u) => `${u.file}: ${u.why}`),
  );
  show('Allowed list is out of date (file runs, or is gone)', result.stale);
  return result.uncovered.length || result.stale.length ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
