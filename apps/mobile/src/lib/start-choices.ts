import { designerOn } from '@/components/ai-workspace/designer-model';
import type { FeatureFlagId } from '@tatva/contracts';
import { featureOn, type Features } from './features';
import { localised } from './i18n';

/**
 * Spec 3.1 (EC-003): "What would you like to design today?" choices. A choice whose feature is OFF
 * is absent, not greyed; a choice that is ON but not set up shows, and its first screen explains.
 * A choice with no working phone flow yet has no entry point (spec 7.7): "Find products" waits for
 * the catalogue (004 to 006). "Plan a new house" (15 Dec 2026) needs the viewer too, where the
 * new plan opens.
 */
export type StartChoiceId =
  'bedroom' | 'redesign' | 'plan' | 'room' | 'ideas' | 'products' | 'professional';

export interface StartChoice {
  id: StartChoiceId;
  title: string;
  body: string;
  route: string;
}

/**
 * The choices' words (P3.1, 114), read when the list is built so a locale change shows at once.
 * Hindi needs a native speaker's review before it is switched on (TODO(P3.1-hi-review)).
 */
export const START_CHOICE_WORDS = localised({
  en: {
    bedroom: { title: 'Plan my bedroom', body: 'Two sizes give a plan, a 3D view and a price.' },
    redesign: { title: 'Redesign a room I have', body: 'Start from a photo of your room.' },
    plan: { title: 'Plan a new house', body: 'Rooms, floors and a layout for your plot.' },
    room: { title: 'Design a room from scratch', body: 'Lay out furniture in a blank room.' },
    ideas: { title: 'Find ideas', body: 'Photos of real Indian homes, saved to boards.' },
    products: { title: 'Find products', body: 'Furniture and finishes from suppliers.' },
    professional: {
      title: 'Find a professional',
      body: 'Verified designers and contractors near you.',
    },
  } satisfies Record<StartChoiceId, { title: string; body: string }>,
  hi: {
    bedroom: {
      title: 'मेरे बेडरूम का प्लान बनाएँ',
      body: 'दो माप से प्लान, 3D और कीमत देखें।',
    },
    redesign: { title: 'मेरे कमरे को नया रूप दें', body: 'अपने कमरे की फ़ोटो से शुरू करें।' },
    plan: { title: 'नए घर का नक्शा बनाएँ', body: 'आपके प्लॉट के लिए कमरे, मंज़िलें और लेआउट।' },
    room: { title: 'शुरू से एक कमरा डिज़ाइन करें', body: 'खाली कमरे में फ़र्नीचर लगाएँ।' },
    ideas: { title: 'आइडिया खोजें', body: 'असली भारतीय घरों की फ़ोटो, बोर्ड में सहेजी गईं।' },
    products: { title: 'सामान खोजें', body: 'सप्लायरों से फ़र्नीचर और फ़िनिश।' },
    professional: { title: 'प्रोफ़ेशनल खोजें', body: 'आपके पास के सत्यापित डिज़ाइनर और ठेकेदार।' },
  },
});

const CHOICES: readonly (Omit<StartChoice, 'title' | 'body'> & {
  /** Shown when any of these is on; `[]` means always. */
  needs: readonly FeatureFlagId[];
  /** And all of these, when given. */
  also?: readonly FeatureFlagId[];
  /** False while the phone has no working flow for it. */
  onPhone: boolean;
})[] = [
  {
    id: 'bedroom',
    route: '/room',
    needs: ['lab_room_page'],
    onPhone: true,
  },
  {
    id: 'redesign',
    route: '/ai',
    needs: ['room_upload'],
    onPhone: true,
  },
  {
    id: 'plan',
    route: '/plans/new',
    needs: ['plan_generation'],
    also: ['plan_app_viewer'],
    onPhone: true,
  },
  {
    id: 'room',
    route: '/design/new',
    needs: ['design_canvas'],
    onPhone: true,
  },
  {
    id: 'ideas',
    route: '/canvas',
    needs: ['inspiration_feed', 'collections'],
    onPhone: true,
  },
  {
    id: 'products',
    route: '/',
    needs: ['catalogue', 'product_search'],
    onPhone: false,
  },
  {
    id: 'professional',
    route: '/',
    needs: [],
    onPhone: true,
  },
];

export function startChoices(features: Features): StartChoice[] {
  return CHOICES.filter(
    (c) =>
      c.onPhone &&
      (c.needs.length === 0 || c.needs.some((id) => featureOn(features, id))) &&
      (c.also ?? []).every((id) => featureOn(features, id)),
  ).map(({ id, route }) => ({
    id,
    ...START_CHOICE_WORDS[id],
    // SMC-16: with navigation V3, professionals are a segment of Community.
    // AI-01: with the guided room designer on, Redesign opens "Redesign my room".
    route:
      id === 'professional' && featureOn(features, 'smc_nav_v3')
        ? '/community?segment=professionals'
        : id === 'redesign' && designerOn(features)
          ? '/ai/designer'
          : route,
  }));
}
