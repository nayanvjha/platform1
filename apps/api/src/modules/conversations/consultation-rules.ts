import {
  CONSULTATION_DAYS_AHEAD,
  CONSULTATION_MODE_LABELS,
  CONSULTATION_TIMELINE_LABELS,
  type ConsultationCreate,
  type ConsultationWindow,
} from '@tatva/contracts';

/** HZ-09 pure rules: window validation and the plain-text card that rides on the first message. */

const BAND_WORDS: Record<ConsultationCreate['budget_band'], string> = {
  under_5l: 'up to 5 lakh rupees',
  '5_to_15l': '5 to 15 lakh rupees',
  '15_to_40l': '15 to 40 lakh rupees',
  '40l_plus': 'above 40 lakh rupees',
};
const PART_WORDS = { morning: 'morning', afternoon: 'afternoon', evening: 'evening' } as const;
const ROOM_NAMES: Record<string, string> = {
  living: 'living room',
  kids_bedroom: "kids' bedroom",
  pooja: 'pooja room',
  other: 'whole home, or other',
};
const ROOM_WORDS = (r: string) => ROOM_NAMES[r] ?? r.replace(/_/g, ' ');

/**
 * A window is a real calendar day from today (India date) to 90 days ahead, no repeats. Returns the
 * rule that failed, or null.
 */
export function windowsIssue(windows: ConsultationWindow[], today: string): string | null {
  const t = Date.parse(`${today}T00:00:00Z`);
  const seen = new Set<string>();
  for (const w of windows) {
    const d = Date.parse(`${w.date}T00:00:00Z`);
    if (Number.isNaN(d)) return 'window_invalid';
    if (d < t) return 'window_in_the_past';
    if (d - t > CONSULTATION_DAYS_AHEAD * 86_400_000) return 'window_too_far';
    const key = `${w.date}:${w.part}`;
    if (seen.has(key)) return 'window_repeated';
    seen.add(key);
  }
  return null;
}

export const windowWords = (w: ConsultationWindow): string => {
  const day = new Date(`${w.date}T00:00:00Z`).toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
  return `${day}, ${PART_WORDS[w.part]}`;
};

/**
 * The first message of a consultation request, as plain words an older app can show. Facts only,
 * then the member's own message. No phone number, no address (the pincode is an area, not a home).
 */
export function requestText(b: ConsultationCreate, localityName: string | null): string {
  const lines = [
    `Consultation request: ${ROOM_WORDS(b.room_type)}${b.area_sqft ? `, about ${b.area_sqft} sq ft` : ''}.`,
    `Budget ${BAND_WORDS[b.budget_band]}. Timeline: ${CONSULTATION_TIMELINE_LABELS[b.timeline].toLowerCase()}.`,
  ];
  // A pincode is never called an area: it is named as what it is.
  const where = [
    localityName ? `Area: ${localityName}` : null,
    b.pincode ? `Pincode: ${b.pincode}` : null,
  ].filter(Boolean);
  if (where.length > 0) lines.push(`${where.join('. ')}.`);
  lines.push(`Preferred: ${CONSULTATION_MODE_LABELS[b.mode].toLowerCase()}.`);
  if (b.windows.length > 0)
    lines.push(`Times that suit: ${b.windows.map(windowWords).join('; ')}.`);
  if (b.message) lines.push('', b.message);
  return lines.join('\n');
}

/**
 * FR-2: the answers that describe the project, for `home_projects.request_brief`. Only what the
 * member gave, so a field left empty never clears one kept before. Not the message, the times or how
 * to meet: those belong to this request.
 */
export function projectFacts(b: ConsultationCreate): Record<string, string | number> {
  return {
    room_focus: b.room_type,
    budget_band: b.budget_band,
    timeline: b.timeline,
    ...(b.area_sqft !== undefined ? { area_sqft: b.area_sqft } : {}),
    ...(b.locality_id ? { locality_id: b.locality_id } : {}),
    ...(b.pincode ? { pincode: b.pincode } : {}),
  };
}

/** The professional's reply as a plain message. An accepted time is one they asked for: nothing is left to confirm. */
export function responseText(action: 'accept' | 'propose', w: ConsultationWindow): string {
  return action === 'accept'
    ? `I can do ${windowWords(w)}. That time is agreed.`
    : `Could we do ${windowWords(w)} instead?`;
}
