#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
// QA-01: walk a journey script on the USB phone through tatva-live, one step at a time.
// Five rules (also in README.md): a screenshot before every tap; never touch Pay, Subscribe, Buy or
// Purchase; sign-ins and codes are the founder's; staging only; evidence stays on the SSD.
// usage: node scripts/qa/journey-runner.mjs <journey.yaml> --evidence <ID> [--owner <name>] [--dry-run]
import { execFileSync, spawn } from 'node:child_process';
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseYaml, validateJourney } from './journey-format.mjs';

export const EVIDENCE_ROOT = '/Volumes/WD GREEN/Tatva/TATVA-MVP-EXPERIENCE/EVIDENCE';
export const LIVE_ENV = '/Volumes/WD GREEN/Tatva/.wt-live/apps/mobile/.env';
export const PKG = 'in.tatva.app.development';
export const MONEY_WORDS = /\b(pay|subscribe|buy|purchase)\b/i;
export const FATAL_LINE =
  /FATAL EXCEPTION|AndroidRuntime: FATAL|Fatal signal|\bE\/AndroidRuntime\b/;

/** Who holds the phone, read from `tatva-live status`. */
export function claimHolder(statusText) {
  const m = /claimed by:\s*(\S+)/.exec(statusText);
  return m && m[1] !== '(nobody)' && m[1] !== 'nobody' && m[1] !== '-' ? m[1] : null;
}

/** The API host the live app talks to must be staging. */
export function apiHostIsStaging(envText) {
  const m = /^EXPO_PUBLIC_API_BASE_URL=(.+)$/m.exec(envText ?? '');
  if (!m) return false;
  try {
    const host = new URL(m[1].trim()).host;
    return /staging/.test(host) && !/prod/.test(host);
  } catch {
    return false;
  }
}

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (s) =>
  s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, d, x, name) =>
    d || x ? String.fromCodePoint(parseInt(d ?? x, d ? 10 : 16)) : (ENTITY[name] ?? all),
  );

/** The phone's screen tree (`tatva-live ui --xml`) as nodes in the order they are drawn. */
export function screenNodes(xml) {
  const nodes = [];
  const open = [];
  for (const [tag, close, attrs, empty] of (xml ?? '').matchAll(
    /<(\/?)node\b((?:\s+[\w:-]+="[^"]*")*)\s*(\/?)>/g,
  )) {
    if (close) {
      open.pop();
      continue;
    }
    const a = Object.fromEntries(
      [...attrs.matchAll(/([\w:-]+)="([^"]*)"/g)].map((m) => [m[1], unescapeXml(m[2])]),
    );
    const at = /\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/.exec(a.bounds ?? '');
    if (!at) throw new Error(`a control has no place on the screen: ${tag.slice(0, 80)}`);
    const node = {
      text: a.text ?? '',
      description: a['content-desc'] ?? '',
      id: a['resource-id'] ?? '',
      clickable: a.clickable === 'true',
      box: at.slice(1).map(Number),
      parent: open.at(-1) ?? null,
    };
    nodes.push(node);
    if (!empty) open.push(node);
  }
  return nodes;
}

/**
 * QA-01 FR-3: the control a tap on `target` would press, and every word it says. The first item on
 * the screen that holds the text is pressed (the rule `tatva-live tap` keeps), so the words are its
 * own, those of the button it sits in, and those of any button drawn over the same point. Null when
 * nothing on the screen says it.
 */
export function controlFor(xml, target) {
  const nodes = screenNodes(xml);
  const q = target.trim().toLowerCase();
  const says = (n) => [n.text, n.description, n.id].join(' ').toLowerCase();
  const hit = q
    ? nodes.find((n) => (n.text || n.description || n.clickable) && says(n).includes(q))
    : null;
  if (!hit) return null;
  const [x1, y1, x2, y2] = hit.box;
  const x = Math.floor((x1 + x2) / 2);
  const y = Math.floor((y1 + y2) / 2);
  const up = (n) => (n ? [n, ...up(n.parent)] : []);
  const button = up(hit).find((n) => n.clickable) ?? hit;
  const over = nodes.filter(
    (n) => n.clickable && n.box[0] <= x && x <= n.box[2] && n.box[1] <= y && y <= n.box[3],
  );
  const words = [hit, ...nodes.filter((n) => up(n).includes(button)), ...over].flatMap((n) => [
    n.text,
    n.description,
  ]);
  return { x, y, label: [...new Set(words.filter(Boolean))].join(' / ') };
}

/** Parse the janky-frames percentage from `dumpsys gfxinfo` text. */
export function jankPercent(gfx) {
  const m = /Janky frames:\s*\d+\s*\(([\d.]+)%\)/.exec(gfx);
  return m ? Number(m[1]) : null;
}

export function shotName(id, step, offline) {
  const slug = String(step.evidence ?? step.do ?? 'step')
    .replace(/\.png$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  return `${String(step.n).padStart(2, '0')}-${slug}${offline ? '-offline' : ''}`;
}

/**
 * Walk a journey. `io` carries every side effect so tests can run it without a phone:
 * live(args) -> stdout of tatva-live; screen() -> the screen tree as XML; adb(args) -> stdout; ask(question) -> answer; log(line);
 * readEnv() -> the live app's .env text; save(name, srcPath) copies a capture into the evidence folder.
 */
export async function runJourney(journey, io, opts = {}) {
  const problems = validateJourney(journey);
  if (problems.length)
    throw new Error(`journey ${journey?.id ?? '?'} is not valid:\n  ${problems.join('\n  ')}`);
  const holder = claimHolder(io.live(['status']));
  if (holder && holder !== opts.owner)
    throw new Error(
      `the phone is claimed by ${holder}; the runner never takes over a claimed phone`,
    );
  if (!apiHostIsStaging(io.readEnv()))
    throw new Error('the live app is not pointed at staging; refusing to run');

  const results = [];
  for (const step of journey.steps) {
    const label = `[${journey.id} ${String(step.n).padStart(2, '0')}] ${step.screen}`;
    io.log(`${label} ${step.do}  (expect: ${step.expect})`);
    const target = String(step.target ?? '');
    if (MONEY_WORDS.test(target) || (step.kind === 'tap' && MONEY_WORDS.test(String(step.do)))) {
      io.log(
        `${label} STOP: this step touches a payment control (${target || step.do}). The runner never taps it.`,
      );
      results.push({ n: step.n, outcome: 'stopped', note: 'payment control' });
      return { results, stopped: 'payment', step: step.n };
    }
    if (step.kind === 'founder') {
      await io.ask(`${label} Founder needed: ${step.do}. Press Enter when done.`);
      results.push({ n: step.n, outcome: 'founder' });
      continue;
    }
    const offline = step.network === 'offline';
    if (offline) {
      io.adb(['shell', 'cmd', 'connectivity', 'airplane-mode', 'enable']);
      io.sleep?.(2000); // give the app time to notice before the screenshot
    }
    // Rule 1: the screenshot comes before any action on the phone.
    const name = shotName(journey.id, step, offline);
    const path = io.live(['shot', `${opts.evidenceId ?? journey.id}/${name}`]).trim();
    if (path) io.save(`${name}.png`, path);
    if (step.kind === 'tap') {
      // Rule 2 again, on what is really there: the script may say "Continue" where the button says "Pay".
      const control = controlFor(io.screen(), target);
      if (!control) throw new Error(`${label} nothing on the screen says: ${target}`);
      if (MONEY_WORDS.test(control.label)) {
        io.log(`${label} STOP: the control says "${control.label}". The runner never taps it.`);
        results.push({ n: step.n, outcome: 'stopped', note: 'payment control' });
        return { results, stopped: 'payment', step: step.n };
      }
      // The place that was read is the place that is pressed.
      io.live(['tap', String(control.x), String(control.y)]);
    } else if (step.kind === 'scroll') {
      if (step.timing === 'scroll20s') {
        io.adb(['shell', 'dumpsys', 'gfxinfo', PKG, 'reset']);
        for (let i = 0; i < 10; i++) io.live(['scroll', 'down']);
        const gfx = io.adb(['shell', 'dumpsys', 'gfxinfo', PKG]);
        io.saveText(`gfxinfo-${name}.txt`, gfx);
        io.log(`${label} janky frames: ${jankPercent(gfx) ?? 'not found'}%`);
      } else io.live(['scroll', step.direction ?? 'down']);
    } else if (step.kind === 'back') io.live(['back']);
    else if (step.kind === 'type') {
      await io.ask(
        `${label} Type "${step.text ?? ''}" into ${target} on the phone, then press Enter.`,
      );
    } else if (step.kind === 'wait') io.sleep?.(Number(step.seconds ?? 2) * 1000);
    // Let the screen settle so the next step's screenshot shows the result, not the old screen.
    if (['tap', 'back', 'scroll'].includes(step.kind))
      io.sleep?.(Number(step.settle ?? 1.5) * 1000);
    if (offline) io.adb(['shell', 'cmd', 'connectivity', 'airplane-mode', 'disable']);
    const answer = opts.auto
      ? 'pass'
      : (await io.ask(`${label} pass, or fail with a note: `)).trim() || 'pass';
    results.push({
      n: step.n,
      outcome: answer.startsWith('fail') ? 'fail' : 'pass',
      note: answer,
      shot: `${name}.png`,
    });
  }
  return { results };
}

/** Fail the run when a crash log holds a fatal line. */
export function crashFound(logText) {
  return (logText ?? '').split('\n').filter((l) => FATAL_LINE.test(l));
}

async function main(argv) {
  const file = argv.find((a) => !a.startsWith('--'));
  const flag = (k) => {
    const i = argv.indexOf(k);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  if (!file) {
    console.error(
      'usage: node scripts/qa/journey-runner.mjs <journey.yaml> --evidence <ID> [--owner <name>] [--dry-run]',
    );
    process.exit(2);
  }
  const journey = parseYaml(readFileSync(file, 'utf8'));
  const problems = validateJourney(journey);
  if (argv.includes('--dry-run') || problems.length) {
    console.log(
      problems.length
        ? `invalid:\n  ${problems.join('\n  ')}`
        : `valid: ${journey.id}, ${journey.steps.length} steps`,
    );
    process.exit(problems.length ? 1 : 0);
  }
  const evidenceId = flag('--evidence') ?? journey.id;
  const dir = join(EVIDENCE_ROOT, evidenceId);
  mkdirSync(dir, { recursive: true });
  const rl = createInterface({ input: process.stdin });
  // A queue, so answers piped in ahead of time are not lost before the question is asked.
  const lines = [];
  const waiting = [];
  let ended = false;
  rl.on('line', (l) => (waiting.length ? waiting.shift()(l) : lines.push(l)));
  rl.on('close', () => {
    ended = true;
    while (waiting.length) waiting.shift()('');
  });
  const ask = (q) => {
    process.stdout.write(`${q}\n`);
    if (lines.length) return Promise.resolve(lines.shift());
    if (ended) return Promise.resolve('');
    return new Promise((r) => waiting.push(r));
  };
  const sh = (cmd, args) =>
    execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const crashLog = join(dir, `crash-${journey.id}.txt`);
  writeFileSync(crashLog, '');
  execFileSync('adb', ['logcat', '-b', 'crash', '-c']);
  const logcat = spawn('adb', ['logcat', '-b', 'crash'], { stdio: ['ignore', 'pipe', 'ignore'] });
  logcat.stdout.on('data', (d) => appendFileSync(crashLog, d));
  const io = {
    live: (a) => sh('tatva-live', a),
    screen: () => readFileSync(sh('tatva-live', ['ui', '--xml']).trim(), 'utf8'),
    adb: (a) => sh('adb', a),
    ask,
    log: (l) => console.log(l),
    readEnv: () => (existsSync(LIVE_ENV) ? readFileSync(LIVE_ENV, 'utf8') : ''),
    save: (name, src) => src !== join(dir, name) && copyFileSync(src, join(dir, name)),
    saveText: (name, text) => writeFileSync(join(dir, name), text),
    sleep: (ms) => execFileSync('sleep', [String(ms / 1000)]),
  };
  const started = Date.now();
  let out;
  try {
    out = await runJourney(journey, io, {
      owner: flag('--owner') ?? process.env.TATVA_LIVE_OWNER,
      evidenceId,
    });
  } finally {
    logcat.kill();
    rl.close();
  }
  writeFileSync(join(dir, `logs-${journey.id}.txt`), sh('tatva-live', ['logs', '200']));
  writeFileSync(
    join(dir, `flags-${new Date().toISOString().slice(0, 7)}.txt`),
    sh('tatva-live', ['flags']),
  );
  const fatal = crashFound(
    readFileSync(crashLog, 'utf8') + readFileSync(join(dir, `logs-${journey.id}.txt`), 'utf8'),
  );
  const secs = Math.round((Date.now() - started) / 1000);
  const failed = out.results.filter((r) => r.outcome === 'fail').length;
  console.log(
    `\n${journey.id}: ${out.results.length} steps, ${failed} failed, ${fatal.length} fatal log lines, ${secs} s`,
  );
  console.log(`evidence: ${dir} (${basename(file)})`);
  if (fatal.length)
    console.log(`FAIL: fatal exception in the logs:\n  ${fatal.slice(0, 3).join('\n  ')}`);
  process.exit(failed || fatal.length || out.stopped ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main(process.argv.slice(2));
