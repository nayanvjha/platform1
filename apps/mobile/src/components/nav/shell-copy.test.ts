import { resetLocale, setLocaleOverride } from '@/lib/i18n';
import { createChoices } from '@/lib/nav-v3';
import { inboxLabel, messagesLabel } from './HeaderActions';
import { SHELL } from './shell-copy';

// UX-09: the shell's words (Create sheet, Inbox) in English by default and in the Hindi draft
// after an explicit choice. Every string keeps "Tatva AI" and has no dash.
const on = { state: 'on' as const, missing: [] };
const FEATURES = {
  room_upload: on,
  inspiration_feed: on,
  plan_generation: on,
  plan_app_viewer: on,
  project_spine: on,
};

function strings(v: unknown): string[] {
  if (typeof v === 'string') return [v];
  if (typeof v === 'function') return [String((v as (x: number) => string)(3))];
  if (v && typeof v === 'object') return Object.values(v).flatMap(strings);
  return [];
}

afterEach(async () => {
  await setLocaleOverride(null);
  resetLocale();
});

describe('shell words (UX-09)', () => {
  it('stay English until the person picks Hindi', () => {
    const titles = createChoices(FEATURES, true, 'homeowner', { projectsOn: true }).map(
      (c) => c.title,
    );
    expect(titles[0]).toBe('Redesign my room with Tatva AI');
    expect(inboxLabel(3)).toBe('Inbox, 3 unread');
    expect(inboxLabel(12)).toBe('Inbox, more than 9 unread');
    expect(messagesLabel(0)).toBe('Messages');
  });

  it('read the Hindi draft after the choice, keeping order and "Tatva AI"', async () => {
    await setLocaleOverride('hi');
    const choices = createChoices(FEATURES, true, 'homeowner', { projectsOn: true });
    expect(choices.map((c) => c.id)).toEqual([
      'redesign',
      'inspiration',
      'moodboard',
      'professional',
      'plan',
      'start_project',
    ]);
    expect(choices[0]!.title).toBe('Tatva AI से मेरे कमरे का नया डिज़ाइन');
    expect(choices[3]!.title).toBe('आर्किटेक्ट या इंटीरियर डिज़ाइनर खोजें');
    expect(inboxLabel(3)).toBe('इनबॉक्स, 3 बिना पढ़े');
    expect(inboxLabel(12)).toBe('इनबॉक्स, 9 से ज़्यादा बिना पढ़े');
    expect(SHELL.create).toBe('बनाएँ');
  });

  it('have no bare AI and no dash in either language', async () => {
    const english = strings({ ...SHELL });
    await setLocaleOverride('hi');
    const hindi = strings({ ...SHELL });
    expect(hindi).toHaveLength(english.length);
    for (const s of [...english, ...hindi]) {
      expect(s.replace(/Tatva AI/g, '')).not.toMatch(/\bAI\b/);
      expect(s).not.toMatch(/[—–]/);
    }
  });
});
