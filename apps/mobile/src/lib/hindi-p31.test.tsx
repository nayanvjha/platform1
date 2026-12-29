import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { CONTACT, FACTS, HOME, PROFILE, REPLIES, repliesIn } from '@/components/discovery/copy';
import { HOME_BLOCKS_COPY } from '@/components/home/HomeBlocks';
import { START_COPY, StartChooser } from '@/components/home/StartChooser';
import { LANGUAGE_COPY, LanguageRow } from '@/components/LanguageRow';
import { H11, INBOX, PILL, ROW } from '@/components/messaging/copy';
import { ToastProvider } from '@/components/Overlays';
import { BRAIN_COPY } from '@/components/projects/ProjectBrainSheet';
import { MODE_COPY } from '@/components/projects/project-modes';
import { START_COPY as PROJECT_START } from '@/components/projects/ProjectStart';
import { TEAM_APP, briefSummary } from '@/components/plans/HomeProjectScreen';
import { REQUIREMENTS_APP } from '@/components/plans/RequirementsList';
import { BRIEF_TABS } from '@/components/projects/BriefTabs';
import { BRIEF } from '@/lib/project-brief';
import { CAPTURE, KIND_LABEL, METHOD_LABEL, STATE_CHIP } from '@/components/capture/capture-copy';
import { requirementSentence, requirementStatusWord, roomWord } from '@/lib/requirement-words';
import { ROOMS } from '@/components/projects/rooms-copy';
import { activeLocale, localeOverride, resetLocale, setLocaleOverride } from '@/lib/i18n';
import { START_CHOICE_WORDS, startChoices } from '@/lib/start-choices';
import type { Features } from '@/lib/features';

/**
 * P3.1 (design parity 114 to 119): the Hindi copy set, its fallbacks, its English regression and
 * the Language row. Screen renders in Hindi live beside each screen's own suite ("Hindi (P3.1...)"
 * blocks in home-h10, inbox-screens, profile-screens, project-modes, ProjectRooms and
 * ProjectBrainSheet tests).
 */

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({}),
}));

const TABLES = {
  HOME,
  HOME_BLOCKS_COPY,
  PROFILE,
  CONTACT,
  REPLIES,
  INBOX,
  ROW,
  H11,
  START_COPY,
  START_CHOICE_WORDS,
  MODE_COPY,
  ROOMS,
  BRAIN_COPY,
  LANGUAGE_COPY,
  PROJECT_START,
  /** `onPlans` takes a list, so it is called here; a getter keeps it in the locale of the read. */
  TEAM_APP: {
    get all() {
      const { onPlans, ...rest } = TEAM_APP;
      return { ...rest, onPlans: onPlans(['Meera', 'Plan']) };
    },
  },
  REQUIREMENTS_APP,
  BRIEF,
  CAPTURE,
  KIND_LABEL,
  METHOD_LABEL,
  STATE_CHIP,
} as const;

/** Every string a table can show: leaves, and each function called with sample arguments. */
function words(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (typeof value === 'function') {
    const fn = value as (...a: unknown[]) => unknown;
    for (const args of [['Meera', 'Plan', 3], [1, true], [2, false, 3, '5 h', 'Tag'], [null]])
      words(fn(...args), out);
  } else if (Array.isArray(value)) value.forEach((v) => words(v, out));
  else if (value && typeof value === 'object')
    for (const k of Object.keys(value)) words((value as Record<string, unknown>)[k], out);
  return out;
}

afterEach(() => {
  resetLocale();
});

describe('the Hindi set', () => {
  it('has no em dash, and names Tatva AI untranslated, never a bare AI of our own', async () => {
    await setLocaleOverride('hi');
    for (const [name, table] of Object.entries(TABLES)) {
      for (const w of words(table)) {
        expect(`${name}: ${w}`).not.toContain(String.fromCharCode(0x2014));
        // PROFILE.aiShort is a professional's own declaration about any AI tool (third party).
        if (w === PROFILE.aiShort) continue;
        expect(`${name}: ${w.replace(/Tatva AI/g, '')}`).not.toMatch(/\bAI\b/);
      }
    }
    expect(HOME.tiles.ai.title).toBe('Tatva AI से डिज़ाइन करें');
  });

  it('a key with no Hindi words falls back to English', async () => {
    await setLocaleOverride('hi');
    expect(INBOX.errorCode).toBe('TVA-MSG-503');
    expect(BRAIN_COPY.title).toBe('Project Brain');
    expect(ROOMS.unitMm).toBe('mm');
    // Keys other screens share stay English, so only the six screens change.
    expect(PILL.newMessages(3)).toBe('3 new messages');
    expect(INBOX.readMessages).toBe('Read your messages');
    expect(CONTACT.restricted).toBe(
      "Your account is restricted, so you can't send messages right now.",
    );
    // Legal and privacy wording stays English (TODO(P3.1-hi-legal)).
    expect(CONTACT.never('Meera')).toBe(
      'Tatva never shares phone numbers. Message Meera here to start.',
    );
    expect(FACTS.limitLine).toBe('Verification is not a guarantee of work quality.');
  });

  it('interpolated lines follow Hindi word order, not English', async () => {
    await setLocaleOverride('hi');
    expect(HOME.hello('Ananya')).toBe('नमस्ते, Ananya');
    expect(HOME.hello(null)).toBe('नमस्ते');
    expect(HOME.near('Sector 54')).toBe('Sector 54 के पास सत्यापित प्रोफ़ेशनल');
    expect(HOME.empty('Sector 54')).toBe(
      'हम अभी Sector 54 के पास के प्रोफ़ेशनल की जाँच कर रहे हैं।',
    );
    expect(HOME.aiLimit('1 Jan')).toBe(
      'आपने इस महीने के डिज़ाइन इस्तेमाल कर लिए हैं। ये 1 Jan को फिर मिलेंगे।',
    );
    expect(PROFILE.noWork('Meera')).toBe('Meera ने अभी कोई प्रोजेक्ट प्रकाशित नहीं किया है।');
    expect(PROFILE.signInContext('Meera')).toBe('Meera को संदेश भेजने के लिए साइन इन करें');
    expect(PROFILE.showAllProjects(8)).toBe('सभी 8 प्रोजेक्ट देखें');
    expect(`${PROFILE.worksIn('Sector 54, Sector 56')} ${PROFILE.andMore(3)}`).toBe(
      'Sector 54, Sector 56 में काम करते हैं और 3 इलाकों में भी',
    );
    expect(CONTACT.message('Meera')).toBe('Meera को संदेश भेजें');
    expect(repliesIn(60 * 60)).toBe('आम तौर पर 1 घंटे में जवाब देते हैं');
    expect(repliesIn(3 * 3600)).toBe('आम तौर पर 3 घंटों में जवाब देते हैं');
    expect(repliesIn(120)).toBe('आम तौर पर 2 मिनट में जवाब देते हैं');
    expect(INBOX.refreshFailedProBody('4:05 pm')).toBe('4:05 pm पर खुले संदेश दिख रहे हैं।');
    expect(INBOX.newEnquiries(120)).toBe('नई पूछताछ 99+');
    expect(ROW.a11y('Meera Nair', 'verified', 2, '4:05 pm')).toBe(
      'Meera Nair, सत्यापित, 2 अनपढ़े, आख़िरी संदेश 4:05 pm',
    );
    expect(H11.aiSaved('14 Dec')).toBe('14 Dec को सहेजा गया');
    expect(ROOMS.planLine('Ground floor', 7)).toBe('Ground floor से, संस्करण 7');
    expect(ROOMS.sharedBy('Ananya')).toBe('Ananya ने शेयर किया');
    expect(ROOMS.added('Study')).toBe('Study नक्शे में जोड़ा गया।');
    expect(ROOMS.links(1)).toBe('1 लिंक चालू है');
    expect(ROOMS.links(2)).toBe('2 लिंक चालू हैं');
    expect(ROOMS.linkLine('14 Jan')).toBe('14 Jan को बंद होगा');
    expect(BRAIN_COPY.remembered('14 Dec')).toBe('आपने Tatva AI से इसे याद रखने को कहा, 14 Dec');
    expect(MODE_COPY.estimateSub(null)).toBe('आपके प्रोफ़ेशनल से');
  });
});

describe('English is unchanged (regression)', () => {
  it('every interpolated English line reads as before the move', () => {
    expect(activeLocale()).toBe('en');
    expect(HOME.hello('Ananya')).toBe('Hello, Ananya');
    expect(HOME.welcome(null)).toBe('Welcome to Tatva.');
    expect(HOME.near('Sector 54')).toBe('Verified professionals near Sector 54');
    expect(HOME.empty('Sector 54')).toBe("We're still verifying professionals near Sector 54.");
    expect(HOME.aiLimit('1 Jan')).toBe(
      "You've used your Tatva AI designs for now. They renew on 1 Jan.",
    );
    expect(HOME.lastUpdated('4:05 pm')).toBe('Last updated 4:05 pm');
    expect(HOME.how).toEqual([
      'Our team checks every professional before they appear.',
      'See their real work, then message them on Tatva.',
    ]);
    expect(PROFILE.years(1)).toBe('1 year of experience');
    expect(PROFILE.photos(4)).toBe('4 photos');
    expect(PROFILE.lastUpdated('4:05 pm')).toBe('Last updated 4:05 pm');
    expect(CONTACT.offline('Meera')).toBe('Connect to contact Meera.');
    expect(repliesIn(60)).toBe('Usually replies in 1 minute');
    expect(repliesIn(3 * 3600)).toBe('Usually replies in 3 hours');
    expect(repliesIn(2 * 86400)).toBe('Usually replies in 2 days');
    expect(repliesIn(null)).toBeNull();
    expect(INBOX.title).toBe('Inbox');
    expect(INBOX.newEnquiries(null)).toBe('New enquiries');
    expect(ROW.waiting('5 h')).toBe('Waiting 5 h');
    expect(ROW.a11y('Meera Nair', 'verified', 2, '4:05 pm', 'Enquiry')).toBe(
      'Meera Nair, verified, Enquiry, 2 unread, last message 4:05 pm',
    );
    expect(PILL.newMessages(1)).toBe('1 new message');
    expect(H11.title).toBe('Pick up where you left off');
    expect(START_COPY.button).toBe('Start');
    expect(MODE_COPY.labels.execution).toBe('Milestones');
    expect(MODE_COPY.estimateSub('Meera')).toBe('From Meera');
    const all = { catalogue: 'on', room_upload: 'on' } as unknown as Features;
    expect(startChoices(all).find((c) => c.id === 'professional')).toEqual({
      id: 'professional',
      title: 'Find a professional',
      body: 'Verified designers and contractors near you.',
      route: '/',
    });
  });
});

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const show = (ui: React.ReactElement) =>
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ToastProvider>{ui}</ToastProvider>
    </SafeAreaProvider>,
  );

describe('the Start chooser in Hindi (114)', () => {
  it('draws the title and the always-on choice in Hindi', async () => {
    await setLocaleOverride('hi');
    show(<StartChooser visible onClose={() => undefined} />);
    expect(screen.getByText('आज आप क्या डिज़ाइन करना चाहेंगे?')).toBeTruthy();
    expect(screen.getByText('प्रोफ़ेशनल खोजें')).toBeTruthy();
    expect(screen.getByText('आपके पास के सत्यापित डिज़ाइनर और ठेकेदार।')).toBeTruthy();
  });
});

describe('the Language row (P3.1)', () => {
  const g = globalThis as unknown as { __DEV__: boolean };
  const dev = g.__DEV__;
  afterEach(() => {
    g.__DEV__ = dev;
    delete process.env.EXPO_PUBLIC_HINDI_PREVIEW;
  });

  it('is not drawn outside a preview build', () => {
    g.__DEV__ = false;
    show(<LanguageRow />);
    expect(screen.queryByTestId('language-row')).toBeNull();
  });

  it('in a preview build, choosing Hindi keeps it on the phone and the row reads in Hindi', async () => {
    g.__DEV__ = false;
    process.env.EXPO_PUBLIC_HINDI_PREVIEW = '1';
    show(<LanguageRow />);
    expect(screen.getByText('Same as this phone')).toBeTruthy();
    fireEvent.press(screen.getByTestId('language-row'));
    await act(async () => {
      fireEvent.press(screen.getByRole('radio', { name: 'हिन्दी (Hindi)' }));
      await Promise.resolve();
    });
    expect(activeLocale()).toBe('hi');
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith('tatva.locale.override.v1', 'hi');
    expect(screen.getAllByText('भाषा').length).toBeGreaterThan(0);
    // Back to the phone's language: the choice is cleared, and a Hindi phone still opens English.
    fireEvent.press(screen.getByTestId('language-row'));
    await act(async () => {
      fireEvent.press(screen.getByRole('radio', { name: 'फ़ोन जैसी' }));
      await Promise.resolve();
    });
    expect(localeOverride()).toBeNull();
    expect(screen.getAllByText('Language').length).toBeGreaterThan(0);
  });
});

describe('the brief in Hindi (116)', () => {
  const asked = [
    '3 bedrooms',
    '1 bathroom',
    'Parking for 2 cars',
    'An open kitchen',
    'A bedroom on the ground floor for an elder',
    'A pooja room',
    'The plan (version 14) has it',
    'The plan has 2 bedrooms; you asked for 3',
    'The plan has a open kitchen',
    'The plan has no study room',
    'Tatva cannot check this from the plan',
    'Confirmed on version 3; please check again',
  ];

  it('reads what the server wrote about the plan in Hindi, and leaves a wish in its own words', async () => {
    await act(() => setLocaleOverride('hi'));
    for (const line of asked) expect(requirementSentence(line)).toMatch(/[\u0900-\u097f]/);
    expect(requirementSentence('The plan has 2 bedrooms; you asked for 3')).toBe(
      'नक्शे में 2 शयनकक्ष हैं; आपने 3 माँगे थे',
    );
    expect(requirementSentence('A sunny south window seat')).toBe('A sunny south window seat');
    expect(requirementStatusWord('met')).toBe('पूरा हुआ');
    expect(roomWord('Living room')).toBe('बैठक कक्ष');
    expect(roomWord('Bedroom 2')).toBe('शयनकक्ष 2');
    expect(roomWord('Aryan 2')).toBe('Aryan 2');
    expect(
      briefSummary({ home: 'villa', bedrooms: 3, bathrooms: 2, kitchen: 'open' } as Parameters<
        typeof briefSummary
      >[0]),
    ).toBe('विला · 3 शयनकक्ष · 2 बाथरूम · खुली रसोई');
  });

  it('names the five tabs as the design does', async () => {
    await act(() => setLocaleOverride('hi'));
    expect(Object.values(BRIEF_TABS.tabs)).toEqual(['माँगा गया', 'कमरे', 'बजट', 'फ़ैसले', 'बोर्ड']);
  });

  it('English is untouched', () => {
    for (const line of asked) expect(requirementSentence(line)).toBe(line);
    expect(requirementStatusWord('open')).toBe('Open');
  });
});
