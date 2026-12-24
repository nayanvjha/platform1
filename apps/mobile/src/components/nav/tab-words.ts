import { localised } from '@/lib/i18n';

/** The bar's names. Hindi follows design 114 (TODO(P3.1-hi-review)); read inside render. */
export const TABS = localised({
  en: {
    home: 'Home',
    discover: 'Discover',
    ideas: 'Ideas',
    create: 'Create',
    projects: 'Projects',
    community: 'Community',
    messages: 'Messages',
    portfolio: 'Portfolio',
    account: 'Account',
    signIn: 'Sign in',
  },
  hi: {
    home: 'होम',
    discover: 'खोज',
    ideas: 'आइडिया',
    create: 'बनाएँ',
    projects: 'प्रोजेक्ट',
    community: 'समुदाय',
    messages: 'संदेश',
    portfolio: 'पोर्टफ़ोलियो',
    account: 'खाता',
    signIn: 'साइन इन',
  },
});
