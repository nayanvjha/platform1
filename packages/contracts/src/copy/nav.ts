import { defineCopy } from './index';

/** The tab bar, the header and the Inbox. Hindi follows design 114. */
export const NAV = defineCopy({
  'nav.tab.home': { en: 'Home', hi: 'होम', review: 'draft' },
  'nav.tab.discover': { en: 'Discover', hi: 'खोज', review: 'draft' },
  'nav.tab.ideas': { en: 'Ideas', hi: 'आइडिया', review: 'draft' },
  'nav.tab.create': { en: 'Create', hi: 'बनाएँ', review: 'draft' },
  'nav.tab.projects': { en: 'Projects', hi: 'प्रोजेक्ट', review: 'draft' },
  'nav.tab.community': { en: 'Community', hi: 'समुदाय', review: 'draft' },
  'nav.tab.messages': { en: 'Messages', hi: 'संदेश', review: 'draft' },
  'nav.tab.portfolio': { en: 'Portfolio', hi: 'पोर्टफ़ोलियो', review: 'draft' },
  'nav.tab.account': { en: 'Account', hi: 'खाता', review: 'draft' },
  'nav.tab.sign_in': { en: 'Sign in', hi: 'साइन इन', review: 'draft' },
  'nav.search': { en: 'Search', hi: 'खोजें', review: 'draft' },
  'nav.messages': { en: 'Messages', hi: 'संदेश', review: 'draft' },
  'nav.messages.unread': {
    en: 'Messages, {n} unread',
    hi: 'संदेश, {n} बिना पढ़े',
    review: 'draft',
  },
  'nav.updates': { en: 'Updates', hi: 'अपडेट', review: 'draft' },
  'nav.inbox': { en: 'Inbox', hi: 'इनबॉक्स', review: 'draft' },
  'nav.inbox.unread': { en: 'Inbox, {n} unread', hi: 'इनबॉक्स, {n} बिना पढ़े', review: 'draft' },
  'nav.inbox.many': {
    en: 'Inbox, more than 9 unread',
    hi: 'इनबॉक्स, 9 से ज़्यादा बिना पढ़े',
    review: 'draft',
  },
  'nav.position': {
    en: '{n} of {of}',
    hi: '{of} में से {n}',
    notes: 'Read aloud for a row or tab: which one of how many.',
    review: 'draft',
  },
});
