import { defineCopy } from './index';

/** The honest labels (UX-03): a label is never removable, and no model writes or changes it. */
export const LABELS = defineCopy({
  'labels.ai_concept.text': {
    en: 'Tatva AI concept, not measured',
    hi: 'Tatva AI कॉन्सेप्ट, नापा हुआ नहीं',
    notes: 'The one wording on every concept picture, in the app, web, exports and messages.',
    review: 'draft',
  },
  'labels.ai_concept.hint': {
    en: 'Tatva AI drew this as an idea. It is not a building drawing and its sizes are not checked.',
    hi: 'Tatva AI ने इसे एक आइडिया की तरह बनाया है। यह बिल्डिंग ड्रॉइंग नहीं है और इसके साइज़ जाँचे नहीं गए हैं।',
    review: 'draft',
  },
  'labels.estimate.text': {
    en: 'Estimate, not a quote',
    hi: 'अनुमान, कोटेशन नहीं',
    review: 'draft',
  },
  'labels.estimate.hint': {
    en: 'An indicative price to help you plan. The final price depends on the agreed scope and is confirmed by your professional.',
    hi: 'प्लान करने में मदद के लिए एक अंदाज़न कीमत। आख़िरी कीमत तय हुए काम पर निर्भर है और आपके प्रोफ़ेशनल उसे पक्का करते हैं।',
    review: 'draft',
  },
  'labels.measured.text': { en: 'Measured', hi: 'नापा हुआ', review: 'draft' },
  'labels.measured.hint': {
    en: 'These sizes were taken from a measurement, not guessed.',
    hi: 'ये साइज़ नाप कर लिए गए हैं, अंदाज़े से नहीं।',
    review: 'draft',
  },
  'labels.inferred.text': {
    en: 'Inferred, please check',
    hi: 'अंदाज़ा, कृपया जाँच लें',
    review: 'draft',
  },
  'labels.inferred.hint': {
    en: 'Worked out from other information. Check it against the room.',
    hi: 'दूसरी जानकारी से निकाला गया है। कमरे से मिलाकर जाँच लें।',
    review: 'draft',
  },
  'labels.verified.text': { en: 'Verified', hi: 'Verified', review: 'draft' },
  'labels.verified.hint': {
    en: 'Tatva checked the details marked here, such as identity or documents. It is not a guarantee of workmanship, quality or safety.',
    hi: 'Tatva ने यहाँ बताई गई बातें जाँची हैं, जैसे पहचान या दस्तावेज़। यह कारीगरी, क्वालिटी या सुरक्षा की गारंटी नहीं है।',
    review: 'draft',
  },
});
