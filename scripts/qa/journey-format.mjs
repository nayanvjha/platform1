// QA-01: the journey script format. A journey is a YAML file in scripts/qa/journeys/. The format
// uses a strict YAML subset so the harness needs no package: maps by indentation, lists of maps
// ("- key: value"), inline lists ([a, b]), plain or quoted scalars, and # comments. Anything else
// (anchors, multi-line strings, flow maps) is refused with the line number.

export const KINDS = ['tap', 'type', 'wait', 'founder', 'observe', 'scroll', 'back'];
export const ROLES = ['homeowner', 'professional', 'staff', 'none'];
const REQUIRED_STEP = ['n', 'do', 'screen', 'expect', 'kind'];

function scalar(raw, line) {
  const v = raw.trim();
  if (v === '') return null;
  if (/^[&*|>!]/.test(v) || /^\{/.test(v)) throw new Error(`line ${line}: unsupported YAML: ${v}`);
  if (v.startsWith('[')) {
    if (!v.endsWith(']')) throw new Error(`line ${line}: unclosed list`);
    const inner = v.slice(1, -1).trim();
    return inner === '' ? [] : inner.split(',').map((x) => scalar(x, line));
  }
  if (/^'.*'$/.test(v)) return v.slice(1, -1).replace(/''/g, "'");
  if (/^".*"$/.test(v)) return JSON.parse(v);
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  if (v === 'true' || v === 'false') return v === 'true';
  if (v === 'null' || v === '~') return null;
  return v;
}

function stripComment(s) {
  let q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === q) q = null;
    } else if (c === "'" || c === '"') q = c;
    else if (c === '#' && (i === 0 || /\s/.test(s[i - 1]))) return s.slice(0, i);
  }
  return s;
}

/** Parse the YAML subset into plain objects. Throws with a line number on anything unsupported. */
export function parseYaml(text) {
  const lines = [];
  text.split('\n').forEach((raw, i) => {
    if (raw.includes('\t')) throw new Error(`line ${i + 1}: tabs are not allowed, use spaces`);
    const s = stripComment(raw).replace(/\s+$/, '');
    if (s.trim() === '' || s.trim() === '---') return;
    lines.push({ indent: s.length - s.trimStart().length, text: s.trim(), line: i + 1 });
  });
  let pos = 0;
  function block(indent) {
    const first = lines[pos];
    if (!first || first.indent < indent) return null;
    if (first.text.startsWith('- ') || first.text === '-') {
      const list = [];
      while (lines[pos] && lines[pos].indent === first.indent && lines[pos].text.startsWith('-')) {
        const cur = lines[pos];
        const rest = cur.text.replace(/^-\s*/, '');
        if (rest === '') {
          pos++;
          list.push(block(first.indent + 1));
        } else if (/^[A-Za-z_][\w-]*:(\s|$)/.test(rest)) {
          // "- key: value" starts a map whose other keys sit at the indent of "key".
          lines[pos] = { indent: cur.indent + 2, text: rest, line: cur.line };
          list.push(block(cur.indent + 2));
        } else {
          pos++;
          list.push(scalar(rest, cur.line));
        }
      }
      return list;
    }
    const map = {};
    while (lines[pos] && lines[pos].indent === first.indent && !lines[pos].text.startsWith('- ')) {
      const cur = lines[pos];
      const m = /^([A-Za-z_][\w-]*):(?:\s+(.*))?$/.exec(cur.text);
      if (!m) throw new Error(`line ${cur.line}: expected "key: value", got: ${cur.text}`);
      if (m[1] in map) throw new Error(`line ${cur.line}: duplicate key ${m[1]}`);
      pos++;
      if (m[2] !== undefined && m[2] !== '') map[m[1]] = scalar(m[2], cur.line);
      else if (lines[pos] && lines[pos].indent > cur.indent) map[m[1]] = block(lines[pos].indent);
      else if (lines[pos] && lines[pos].indent === cur.indent && lines[pos].text.startsWith('- '))
        map[m[1]] = block(cur.indent);
      else map[m[1]] = null;
    }
    return map;
  }
  const out = block(0);
  if (pos < lines.length) throw new Error(`line ${lines[pos].line}: unexpected indentation`);
  return out ?? {};
}

/** Validate a parsed journey. Returns a list of problems in words (empty when valid). */
export function validateJourney(j) {
  const errs = [];
  if (!j || typeof j !== 'object') return ['the file is not a map'];
  for (const k of ['id', 'title', 'role', 'steps']) if (j[k] == null) errs.push(`missing ${k}`);
  if (j.role != null && !ROLES.includes(j.role))
    errs.push(`role must be one of ${ROLES.join(', ')}`);
  if (j.preconditions != null && typeof j.preconditions !== 'object')
    errs.push('preconditions must be a map');
  if (!Array.isArray(j.steps) || j.steps.length === 0) {
    errs.push('steps must be a non-empty list');
    return errs;
  }
  const seen = new Set();
  j.steps.forEach((s, i) => {
    const at = `step ${s?.n ?? i + 1}`;
    if (!s || typeof s !== 'object') return errs.push(`${at}: not a map`);
    for (const k of REQUIRED_STEP)
      if (s[k] == null || s[k] === '') errs.push(`${at}: missing ${k}`);
    if (s.screen != null && !/^SCR-\d{2,3}$/.test(String(s.screen)))
      errs.push(`${at}: screen must look like SCR-05`);
    if (s.kind != null && !KINDS.includes(s.kind))
      errs.push(`${at}: kind must be one of ${KINDS.join(', ')}`);
    if ((s.kind === 'tap' || s.kind === 'type') && !s.target)
      errs.push(`${at}: a ${s.kind} step needs a target`);
    if (
      s.kind === 'type' &&
      /code|otp|password|pin/i.test(String(s.target ?? '') + String(s.do ?? ''))
    )
      errs.push(`${at}: codes and passwords are a founder step, never typed by the runner`);
    if (s.criteria != null && !Array.isArray(s.criteria))
      errs.push(`${at}: criteria must be a list`);
    if (s.n != null) {
      if (seen.has(s.n)) errs.push(`${at}: duplicate step number`);
      seen.add(s.n);
    }
  });
  return errs;
}
