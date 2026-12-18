import type { AdminAiEnvelope } from '@tatva/contracts';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { EnvelopeFacts } from './MetricsTables';

/** AI-10 (FR-6, FR-10, SCR-83): the spend guard section, in words, never colour alone. */
const base: AdminAiEnvelope = {
  computed_at: '2026-12-18T08:00:00.000Z',
  month_start: '2026-12-01',
  spend_paise: 32_400,
  envelope_paise: 1_500_000,
  alert_pct: 80,
  alert: false,
  paused: false,
  run_ceiling_paise: 500,
  last_30_days: {
    runs: 40,
    failed: 2,
    refunds: 3,
    cost_paise: 13_800,
    cost_per_run_paise: 345,
    per_capability: [{ capability: 'room_redesign', runs: 40, cost_paise: 13_800 }],
  },
};
const html = (e: AdminAiEnvelope) =>
  renderToStaticMarkup(<EnvelopeFacts e={e} />)
    .replace(/&#x27;/g, "'")
    .replace(/\s/g, ' ');

describe('AI-10 EnvelopeFacts', () => {
  it('shows spend against the cap, the ceiling, refunds and cost per run', () => {
    const out = html(base);
    for (const s of [
      'Spend guard',
      'Under 80% of the monthly cap',
      'Rs 324.00 of Rs 15000.00',
      'Rs 5.00',
      'Uses given back, last 30 days',
      'Rs 3.45',
    ])
      expect(out).toContain(s);
  });

  it('says alert and paused in words', () => {
    expect(html({ ...base, alert: true })).toContain(
      'Alert: spend has passed 80% of the monthly cap',
    );
    expect(html({ ...base, alert: true, paused: true })).toContain(
      'Paused: the monthly cap is reached',
    );
  });

  it('says when no cap or ceiling is set', () => {
    const out = html({ ...base, envelope_paise: null, run_ceiling_paise: null });
    expect(out).toContain('No monthly cap set');
    expect(out).toContain('No ceiling set');
  });
});
