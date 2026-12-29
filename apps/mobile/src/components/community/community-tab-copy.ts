import { localised } from '@/lib/i18n';

/** SMC-16 Community tab words. Hindi needs a native speaker's review before it is switched on. */
export const COMMUNITY = localised({
  en: {
    title: 'Community',
    /** UX-02 FR-5: says what the tab holds, so it does not promise more. */
    line: 'Professionals and homes they worked on',
    professionals: 'Professionals',
    projects: 'Projects',
    projectsHeading: 'Real homes by verified professionals',
    /** With a sample among them. */
    projectsWithSamples: 'Homes by professionals',
    loading: 'Loading projects',
    emptyTitle: 'No projects published yet',
    emptyBody: 'Projects appear here when a verified professional publishes their work.',
    failedTitle: "Projects didn't load",
    failedBody: 'Check your connection and try again.',
    by: (name: string) => `by ${name}`,
  },
  // UX-09: Hindi draft; shows only after the person picks Hindi on the preview Language row.
  hi: {
    title: 'समुदाय',
    line: 'प्रोफ़ेशनल और उनके बनाए घर',
    professionals: 'प्रोफ़ेशनल',
    projects: 'प्रोजेक्ट',
    projectsHeading: 'Verified प्रोफ़ेशनल के बनाए असली घर',
    projectsWithSamples: 'प्रोफ़ेशनल के बनाए घर',
    loading: 'प्रोजेक्ट लोड हो रहे हैं',
    emptyTitle: 'अभी कोई प्रोजेक्ट पब्लिश नहीं हुआ',
    emptyBody: 'जब कोई Verified प्रोफ़ेशनल अपना काम पब्लिश करेगा, तब प्रोजेक्ट यहाँ दिखेंगे।',
    failedTitle: 'प्रोजेक्ट लोड नहीं हुए',
    failedBody: 'अपना कनेक्शन जाँचें और फिर से कोशिश करें।',
    by: (name: string) => `${name} द्वारा`,
  },
});
