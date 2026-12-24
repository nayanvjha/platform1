import type { FeatureNeed } from '@tatva/contracts';
import { localised } from '@/lib/i18n';
import { Banner } from './States';

/**
 * Spec 7.5 "Not set up yet" (D-EC-02, EC-003): a feature is ON but something outside the code is
 * missing. It sits where the result would be; the steps before it still work and still save. It
 * never holds an example or a made-up result, and no button in it pretends to fix the problem.
 */
export const NOT_SET_UP = localised({
  en: {
    title: 'Not set up yet',
    body: {
      ai_key:
        "Tatva AI designs aren't switched on for this test version yet. Your photo and choices are saved, and you can continue as soon as it's ready.",
      rate_source:
        "Prices for labour and materials aren't set up yet. Quantities are shown; costs are not.",
      vastu_source: 'Vastu checks use three basic preferences for now.',
    } satisfies Record<FeatureNeed, string>,
  },
  hi: {
    title: 'अभी सेट अप नहीं हुआ है',
    body: {
      ai_key:
        'इस टेस्ट संस्करण में Tatva AI डिज़ाइन अभी चालू नहीं हैं। आपकी फ़ोटो और पसंद सहेज ली गई हैं; तैयार होते ही आप आगे बढ़ सकते हैं।',
      rate_source:
        'मज़दूरी और सामान के दाम अभी सेट अप नहीं हुए हैं। मात्राएँ दिखाई गई हैं, लागत नहीं।',
      vastu_source: 'वास्तु जाँच अभी तीन बुनियादी पसंद के आधार पर होती है।',
    },
  },
});

export function NotSetUp({ need }: { need: FeatureNeed }) {
  return (
    <Banner
      tone="neutral"
      icon="status-not-started"
      title={NOT_SET_UP.title}
      message={NOT_SET_UP.body[need]}
    />
  );
}
