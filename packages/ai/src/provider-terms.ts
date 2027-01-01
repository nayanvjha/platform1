/**
 * What each provider's published terms say about the work it is sent, read for the route
 * Tatva would use. A provider with no row, or whose terms allow training on what it is sent, never
 * gets anything of a firm. A row is a reading by Claude and not a legal opinion: a person still
 * approves each provider (`ai.firm_providers`), and nothing is approved in any seed.
 */
export interface ProviderTerms {
  /** The way Tatva reaches it. Other products of the same company have other terms. */
  route: string;
  /** Whether what is sent, or data made from it, may improve the provider's models. */
  trains: 'no' | 'yes';
  /** Days it may keep what is sent; null when the terms give no number. */
  keeps_days: number | null;
  keeps: string;
  location: string;
  /** Data the provider may still use for itself. */
  use: string;
  sources: readonly string[];
  read_on: string;
}

const CLAUDE: ProviderTerms = {
  route: 'Claude API with a company key',
  trains: 'no',
  keeps_days: 30,
  keeps:
    'Deleted within 30 days. Text flagged as breaking the usage policy can be kept for 2 years.',
  location: 'Not stated on the pages read. A separate page covers where data is processed.',
  use: 'Running the service and checking for misuse. No training without express permission.',
  sources: [
    'https://platform.claude.com/docs/en/manage-claude/api-and-data-retention',
    'https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data',
  ],
  read_on: '2026-12-26',
};

export const PROVIDER_TERMS: Readonly<Record<string, ProviderTerms>> = {
  anthropic: CLAUDE,
  // The same API under the terms of the same provider, on another organization's key.
  'anthropic-testers': CLAUDE,
  gemini: {
    route: 'Gemini API with a paid key (a free key has other terms)',
    trains: 'no',
    keeps_days: 55,
    keeps: 'Kept for 55 days to find misuse. Chosen Google staff can read it for that.',
    location: 'Not stated on the pages read.',
    use: 'Finding misuse. Not used to improve products on the paid service.',
    sources: [
      'https://ai.google.dev/gemini-api/docs/usage-policies',
      'https://ai.google.dev/gemini-api/docs/zdr',
    ],
    read_on: '2026-12-26',
  },
  'openai-image': {
    route: 'OpenAI API with a company key',
    trains: 'no',
    keeps_days: 30,
    keeps: 'Kept for up to 30 days to find misuse, longer where the law asks for it.',
    location: 'Not stated on the page read. A separate guide covers where data is stored.',
    use: 'Finding misuse. Not used for training unless the customer opts in.',
    sources: ['https://developers.openai.com/api/docs/guides/your-data'],
    read_on: '2026-12-26',
  },
  fal: {
    route: 'fal API',
    trains: 'yes',
    keeps_days: null,
    keeps: 'No period given in the terms.',
    location: 'Not stated in the terms.',
    use: 'Data made from what is sent, without names, may be used to develop AI models (section 6c).',
    sources: ['https://fal.ai/legal/terms-of-service'],
    read_on: '2026-12-26',
  },
  runway: {
    route: 'Runway, standard terms',
    trains: 'yes',
    keeps_days: null,
    keeps: 'No period given in the terms.',
    location: 'Offered from the United States (section 15).',
    use: 'Inputs and outputs may be used to train and improve its models (section 4.4). No way to refuse is described.',
    sources: ['https://runway.com/terms-of-use'],
    read_on: '2026-12-26',
  },
};

/** Whether a provider's terms would let it have a firm's work at all, before any approval. */
export const termsAllowFirm = (provider: string): boolean =>
  PROVIDER_TERMS[provider]?.trains === 'no';

/** Whether `fallback` keeps to terms at least as strict as `primary`. */
export function noWeakerTerms(primary: string, fallback: string): boolean {
  const a = PROVIDER_TERMS[primary];
  const b = PROVIDER_TERMS[fallback];
  if (!a || !b || b.trains === 'yes') return false;
  if (b.keeps_days === null) return a.keeps_days === null;
  return a.keeps_days === null || b.keeps_days <= a.keeps_days;
}
