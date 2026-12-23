#!/usr/bin/env node
// QA-04 FR-5 (MK-4): the scripted directory queries against staging, each answer checked against the
// profiles' own records and not against the words the search shows. Read only.
// usage: node scripts/qa/search-relevance.mjs <profiles.json> [--api https://…/api/v1]
// profiles.json is a staff export: [{ id, slug, pc, cs, ls, bb, lg, years, listed }]; `listed` is
// whether the profile may be shown at all. It stays on the SSD with the evidence.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const has = (list, value) => (list ?? []).includes(value);

/** The filters of one query that a profile does not meet, by name. Free text is not a hard filter. */
export function unmet(profile, body) {
  const miss = [];
  if (body.category && profile.pc !== body.category && !has(profile.cs, body.category))
    miss.push('category');
  if (body.locality && !body.locality.some((l) => has(profile.ls, l))) miss.push('locality');
  if (body.budget_band && !has(profile.bb, body.budget_band)) miss.push('budget_band');
  if (body.languages && !body.languages.some((l) => has(profile.lg, l))) miss.push('languages');
  if (body.years_min && !((profile.years ?? 0) >= body.years_min)) miss.push('years_min');
  return miss;
}

/** One query's result: how many of the first ten meet everything, and who was left out. */
export function judge(query, cards, profiles) {
  const byId = new Map(profiles.map((p) => [p.id, p]));
  const top = cards.slice(0, 10);
  const bad = [];
  let hard = 0;
  let place = 0;
  for (const card of top) {
    const p = byId.get(card.id);
    const miss = p ? unmet(p, query.body) : ['unknown profile'];
    if (p && !p.listed) miss.push('not listed');
    if (miss.length === 0) hard += 1;
    else bad.push(`${card.slug}: ${miss.join(', ')}`);
    if (!miss.some((m) => m !== 'budget_band' && m !== 'languages' && m !== 'years_min'))
      place += 1;
  }
  const expected = profiles.filter((p) => p.listed && unmet(p, query.body).length === 0);
  const shown = new Set(cards.map((c) => c.id));
  const left = expected.filter((p) => !shown.has(p.id)).map((p) => p.slug);
  // At least 8 in 10 meet every hard filter; all of them meet trade and place.
  const pass = place === top.length && hard >= Math.ceil(top.length * 0.8) && left.length === 0;
  return {
    say: query.say,
    shown: cards.length,
    expected: expected.length,
    hard,
    place,
    bad,
    left,
    pass,
  };
}

export async function main(argv, { fetchFn = fetch, log = console.log } = {}) {
  const at = argv.indexOf('--api');
  const api = at >= 0 ? argv[at + 1] : 'https://app.tatvaenvironment.com/api/v1';
  if (/production/i.test(api)) throw new Error('staging only');
  const profiles = JSON.parse(readFileSync(argv[0], 'utf8'));
  const queries = JSON.parse(
    readFileSync(new URL('./fixtures/search-queries.json', import.meta.url), 'utf8'),
  );
  const rows = [];
  for (const query of queries) {
    const res = await fetchFn(`${api}/professionals/directory`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...query.body, limit: 20 }),
    });
    if (!res.ok) throw new Error(`"${query.say}" answered ${res.status}`);
    rows.push(judge(query, (await res.json()).data, profiles));
  }
  log('| Query | Shown | Should show | Meets every filter | Trade and place | Result |');
  log('|---|---|---|---|---|---|');
  for (const r of rows)
    log(
      `| ${r.say} | ${r.shown} | ${r.expected} | ${r.hard} | ${r.place} | ${r.pass ? 'pass' : `FAIL ${[...r.bad, ...r.left.map((s) => `left out ${s}`)].join('; ')}`} |`,
    );
  const passed = rows.filter((r) => r.pass).length;
  log(`\n${passed} of ${rows.length} queries pass`);
  return passed === rows.length ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = await main(process.argv.slice(2));
