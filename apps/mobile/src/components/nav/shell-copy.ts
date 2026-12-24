import { localised } from '@/lib/i18n';

/**
 * UX-09: the navigation V3 shell's words (Create sheet, Inbox bell and segments) and the Home
 * next-step card's own words. Hindi is a draft: it shows only after the person picks Hindi on the
 * preview Language row, and `REVIEWED_LOCALES` stays English until a native reviewer is recorded.
 * Product words people say in English (Tatva AI, Verified) stay in Latin script. Read inside
 * render, never copied out at module scope.
 */
export const SHELL = localised({
  en: {
    create: 'Create',
    search: 'Search',
    messages: 'Messages',
    updates: 'Updates',
    inbox: 'Inbox',
    inboxUnread: (n: number) => `Inbox, ${n} unread`,
    inboxMany: 'Inbox, more than 9 unread',
    position: (n: number, of: number) => `${n} of ${of}`,
    messagesUnread: (n: number) => `Messages, ${n} unread`,
    choices: {
      portfolio: { title: 'Add a project', body: 'Show homeowners your finished work.' },
      board: { title: 'New board', body: 'Collect photos, products and colours.' },
      planPro: { title: 'Plan a home', body: 'Rooms, floors and a layout for a plot.' },
      redesign: {
        title: 'Redesign my room with Tatva AI',
        body: 'Start from a photo of your room.',
      },
      inspiration: {
        title: 'Find inspiration',
        body: 'Photos of real Indian homes, saved to boards.',
      },
      moodboard: { title: 'Create a moodboard', body: 'Collect photos, products and colours.' },
      professional: {
        title: 'Find an architect or interior designer',
        body: 'Verified designers and contractors near you.',
      },
      plan: {
        title: 'Plan my home or upload a plan',
        alone: 'Plan my home',
        body: 'Rooms, floors and a layout for your plot.',
      },
      uploadPlan: {
        title: 'Upload a plan',
        body: 'Bring a plan from your builder or architect.',
      },
      continue: { title: 'Continue my project' },
      continueJob: { title: 'Continue a job' },
      startProject: {
        title: 'Start a project',
        body: 'One place for your rooms, ideas and designers.',
      },
    },
    home: {
      reason: 'Suggested by your project',
      draft: {
        enquiry: (name: string) =>
          name ? `Continue your message to ${name}` : 'Continue your message',
        quote: (name: string) => `Continue your quote for ${name}`,
        hide: 'Hide this. Your words stay saved',
      },
      notNow: 'Not now',
      notNowName: 'Not now, hide this step for 24 hours',
      firstTitle: 'Start your first project',
      failed: 'Could not load your next step',
      workSafe: 'Your work is safe.',
      lastUpdated: (when: string) => `Last updated ${when}`,
      // UX w2-home: the photo-led "Redesign my room" lead (approved prototype 1).
      leadTitle: 'See your room in a new style',
      before: 'Before',
      after: 'After',
      showBefore: 'Show before',
      showAfter: 'Show after',
      divider: 'Before and after divider',
      sampleLine: 'Sample room. After made with Tatva AI.',
      sampleAfter: 'Sample room, redesigned with Tatva AI',
      leadMore: 'More with Tatva AI',
      startFrom: 'Or start from',
    },
  },
  hi: {
    create: 'बनाएँ',
    search: 'खोजें',
    messages: 'संदेश',
    updates: 'अपडेट',
    inbox: 'इनबॉक्स',
    inboxUnread: (n: number) => `इनबॉक्स, ${n} बिना पढ़े`,
    inboxMany: 'इनबॉक्स, 9 से ज़्यादा बिना पढ़े',
    position: (n: number, of: number) => `${of} में से ${n}`,
    messagesUnread: (n: number) => `संदेश, ${n} बिना पढ़े`,
    choices: {
      portfolio: {
        title: 'प्रोजेक्ट जोड़ें',
        body: 'घर के मालिकों को अपना पूरा किया हुआ काम दिखाएँ।',
      },
      board: { title: 'नया बोर्ड', body: 'फ़ोटो, प्रोडक्ट और रंग एक जगह रखें।' },
      planPro: { title: 'घर का प्लान बनाएँ', body: 'प्लॉट के लिए कमरे, फ़्लोर और लेआउट।' },
      redesign: {
        title: 'Tatva AI से मेरे कमरे का नया डिज़ाइन',
        body: 'अपने कमरे की एक फ़ोटो से शुरू करें।',
      },
      inspiration: {
        title: 'आइडिया देखें',
        body: 'असली भारतीय घरों की फ़ोटो, बोर्ड में सेव करें।',
      },
      moodboard: { title: 'मूडबोर्ड बनाएँ', body: 'फ़ोटो, प्रोडक्ट और रंग एक जगह रखें।' },
      professional: {
        title: 'आर्किटेक्ट या इंटीरियर डिज़ाइनर खोजें',
        body: 'आपके पास के Verified डिज़ाइनर और कॉन्ट्रैक्टर।',
      },
      plan: {
        title: 'मेरे घर का प्लान बनाएँ या प्लान अपलोड करें',
        body: 'आपके प्लॉट के लिए कमरे, फ़्लोर और लेआउट।',
      },
      uploadPlan: {
        title: 'प्लान अपलोड करें',
        body: 'अपने बिल्डर या आर्किटेक्ट का प्लान लाएँ।',
      },
      continue: { title: 'मेरा प्रोजेक्ट जारी रखें' },
      continueJob: { title: 'काम जारी रखें' },
      startProject: {
        title: 'प्रोजेक्ट शुरू करें',
        body: 'आपके कमरे, आइडिया और डिज़ाइनर, सब एक जगह।',
      },
    },
    home: {
      reason: 'आपके प्रोजेक्ट के हिसाब से सुझाव',
      draft: {
        enquiry: (name: string) =>
          name ? `${name} को अपना संदेश पूरा करें` : 'अपना संदेश पूरा करें',
        quote: (name: string) => `${name} के लिए अपना कोटेशन पूरा करें`,
        hide: 'इसे छिपाएँ। आपके शब्द सुरक्षित रहेंगे',
      },
      notNow: 'अभी नहीं',
      notNowName: 'अभी नहीं, यह कदम 24 घंटे के लिए छिपाएँ',
      firstTitle: 'अपना पहला प्रोजेक्ट शुरू करें',
      failed: 'आपका अगला कदम लोड नहीं हो सका',
      workSafe: 'आपका काम सुरक्षित है।',
      lastUpdated: (when: string) => `आख़िरी अपडेट ${when}`,
      leadTitle: 'अपने कमरे को नए अंदाज़ में देखें',
      before: 'पहले',
      after: 'बाद में',
      showBefore: 'पहले की फ़ोटो दिखाएँ',
      showAfter: 'बाद की फ़ोटो दिखाएँ',
      divider: 'पहले और बाद के बीच की रेखा',
      sampleLine: 'नमूना कमरा। बाद की तस्वीर Tatva AI से बनी है।',
      sampleAfter: 'नमूना कमरा, Tatva AI से नया डिज़ाइन',
      leadMore: 'Tatva AI से और भी',
      startFrom: 'या यहाँ से शुरू करें',
    },
  },
});
